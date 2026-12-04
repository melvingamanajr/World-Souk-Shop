import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { asDataStore } from './data-store.mjs';
import { HttpError } from './http-error.mjs';
import { createOperatorMfa } from './operator-mfa.mjs';

const derive = promisify(scrypt);
const tokenLifetime = 60 * 60 * 12;
const cookieName = 'wss_session';
const currentHash = 'scrypt-v2';
const minPasswordLength = 15;
const maxPasswordLength = 128;
const loginWindowMs = 5 * 60 * 1000;
const loginAttempts = 5;
const fallbackSalt = Buffer.from('65ae9e57529069ca7736c93249610c59', 'hex');
const absentDigest = Buffer.alloc(64);
const hashToken = token => createHash('sha256').update(token).digest('hex');

async function deriveKey(password, salt, legacy = false) {
  return derive(password, salt, 64, { N: 2 ** 15, r: 8, p: legacy ? 1 : 3, maxmem: 64 * 1024 * 1024 });
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${currentHash}:${salt.toString('hex')}:${(await deriveKey(password, salt)).toString('hex')}`;
}

export const demoAccounts = new Map([
  ['CONSUMER', 'demo-consumer'],
  ['MANUFACTURER', 'demo-manufacturer'],
  ['FREIGHT_PARTNER', 'demo-freight'],
  ['ADMIN', 'demo-admin']
]);
const builtInDemoIds = new Set(demoAccounts.values());
const localTestAccountIds = new Set([
  'local-test-shopper', 'local-test-seller', 'local-test-freight', 'local-test-admin'
]);
const isDemoAccount = id => builtInDemoIds.has(id) || localTestAccountIds.has(id);
const isBuiltInDemoAccount = id => builtInDemoIds.has(id);
const isLocalTestAccount = id => localTestAccountIds.has(id);

const publicUser = ({ id, name, email, role, manufacturer_id, freight_partner_id }) => ({
  id, name, email, role, manufacturerId: manufacturer_id, freightPartnerId: freight_partner_id
});

function emailAddress(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(422, 'Enter a valid email address.');
  }
  return email;
}

function label(value, min, max, message) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min || text.length > max) throw new HttpError(422, message);
  return text;
}

function passwordInput(password) {
  if (typeof password !== 'string' || password.length < minPasswordLength || password.length > maxPasswordLength) {
    throw new HttpError(422, `Use a password between ${minPasswordLength} and ${maxPasswordLength} characters.`);
  }
  return password;
}

async function passwordMatches(password, storedHash) {
  const parts = /^(?:(scrypt-v2):)?([0-9a-f]{32}):([0-9a-f]{128})$/.exec(storedHash ?? '');
  const legacy = Boolean(parts && !parts[1]);
  const salt = parts ? Buffer.from(parts[2], 'hex') : fallbackSalt;
  const actual = await deriveKey(password, salt, legacy);
  const same = timingSafeEqual(actual, parts ? Buffer.from(parts[3], 'hex') : absentDigest);
  return { valid: Boolean(parts && same), legacy };
}

function audit(db, userId, action) {
  return db.prepare('INSERT INTO auth_audit(id,user_id,action) VALUES (?,?,?)').run(randomUUID(), userId, action);
}

export async function bootstrapAdministrator(database, body) {
  const db = asDataStore(database);
  const email = emailAddress(body.email);
  const name = label(body.name, 2, 100, 'Enter an operator name using 2 to 100 characters.');
  const hash = await hashPassword(passwordInput(body.password));
  return db.transaction(async () => {
    if (db.dialect === 'sqlite' && await db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'demo_seed'").get()) {
      throw new HttpError(409, 'Choose the non-demo database.', 'DEMO_DATABASE');
    }
    if (await db.prepare("SELECT 1 FROM users WHERE role = 'ADMIN'").get()) {
      throw new HttpError(409, 'The initial administrator already exists.', 'ADMIN_EXISTS');
    }
    const id = randomUUID();
    const inserted = await db.prepare(`INSERT INTO users(id,email,name,password_hash,role) VALUES (?,?,?,?,'ADMIN')
      ON CONFLICT DO NOTHING`).run(id, email, name, hash);
    if (!inserted.changes) throw new HttpError(409, 'Choose an email address without an existing account.', 'EMAIL_IN_USE');
    await audit(db, id, 'ADMIN_BOOTSTRAPPED');
    return { id, role: 'ADMIN' };
  });
}

export function createIdentity(database, { secureCookies, demo, clock = Date.now, operatorMfaKey, requireAdminMfa = false }) {
  const db = asDataStore(database);
  const postgres = db.dialect === 'postgres';
  const sessionTime = milliseconds => postgres ? new Date(milliseconds) : milliseconds;
  const operatorMfa = createOperatorMfa(db, { key: operatorMfaKey, clock });
  const userById = db.prepare('SELECT * FROM users WHERE id = ?');
  const userByEmail = db.prepare(`SELECT * FROM users WHERE ${postgres ? 'lower(email)' : 'email'} = ?`);
  const findSession = db.prepare(`SELECT u.*,s.operator_mfa_verified FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteUserSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const clearLoginWindow = db.prepare('DELETE FROM auth_login_windows WHERE subject_hash = ?');
  const removeExpiredWindows = db.prepare('DELETE FROM auth_login_windows WHERE expires_at_ms <= ?');
  const reserveLoginAttempt = db.prepare(`INSERT INTO auth_login_windows(subject_hash,attempts,expires_at_ms)
    VALUES (?,1,?) ON CONFLICT(subject_hash) DO UPDATE SET attempts = auth_login_windows.attempts + 1
    WHERE auth_login_windows.attempts < ? RETURNING attempts`);
  const getLoginWindow = db.prepare('SELECT expires_at_ms FROM auth_login_windows WHERE subject_hash = ?');
  const cookie = (value, seconds) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secureCookies ? '; Secure' : ''}`;
  function sessionToken(req) {
    const match = (req.headers.cookie ?? '').match(/(?:^|;\s*)wss_session=([a-f\d]{64})(?:;|$)/);
    return match?.[1];
  }

  async function newSession(req, id, operatorMfaVerified = false) {
    const token = randomBytes(32).toString('hex');
    const now = clock();
    const previous = sessionToken(req);
    if (previous) await deleteSession.run(hashToken(previous));
    await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(sessionTime(now));
    await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, operator_mfa_verified) VALUES (?, ?, ?, ?)')
      .run(hashToken(token), id, sessionTime(now + 1000 * tokenLifetime), postgres ? operatorMfaVerified : Number(operatorMfaVerified));
    return { user: publicUser(await userById.get(id)), cookie: cookie(token, tokenLifetime) };
  }

  function claimAttempt(email) {
    const key = hashToken(email);
    return db.transaction(async () => {
      const now = clock();
      await removeExpiredWindows.run(now);
      if (!await reserveLoginAttempt.get(key, now + loginWindowMs, loginAttempts)) {
        const error = new HttpError(429, 'Too many sign-in attempts. Try again shortly.', 'LOGIN_THROTTLED');
        const window = await getLoginWindow.get(key);
        error.retryAfter = Math.max(1, Math.ceil((Number(window.expires_at_ms) - now) / 1000));
        throw error;
      }
      return key;
    });
  }

  function invalidCredentials() { return new HttpError(401, 'Email or password is incorrect.', 'INVALID_CREDENTIALS'); }

  async function validSession(row) {
    if (!row) return false;
    if (isDemoAccount(row.id)) return demo;
    if (row.role !== 'ADMIN') return true;
    const enrolled = await operatorMfa.isEnrolled(row.id);
    return enrolled ? Boolean(operatorMfaKey && row.operator_mfa_verified) : !requireAdminMfa;
  }

  return {
    async user(req) {
      const token = sessionToken(req);
      const row = token ? await findSession.get(hashToken(token), sessionTime(clock())) : undefined;
      return await validSession(row) ? publicUser(row) : null;
    },
    async register(req, body) {
      const email = emailAddress(body.email);
      const name = label(body.name, 2, 100, 'Enter your name using 2 to 100 characters.');
      const password = passwordInput(body.password);
      if (body.acceptPrivacy !== true) throw new HttpError(422, 'Review the privacy notice before creating your account.');
      const id = randomUUID();
      const hash = await hashPassword(password);
      return db.transaction(async () => {
        const inserted = await db.prepare(`INSERT INTO users(id,email,name,password_hash) VALUES (?,?,?,?)
          ON CONFLICT DO NOTHING`).run(id, email, name, hash);
        if (!inserted.changes) throw new HttpError(409, 'An account already uses this email address.');
        await audit(db, id, 'REGISTERED');
        return newSession(req, id);
      });
    },
    async login(req, body) {
      const email = emailAddress(body.email);
      if (typeof body.password !== 'string' || body.password.length > maxPasswordLength) throw invalidCredentials();
      const key = await claimAttempt(email);
      const row = await userByEmail.get(email);
      const account = row && (!isDemoAccount(row.id) || (demo && isLocalTestAccount(row.id))) ? row : null;
      const checked = await passwordMatches(body.password, account?.password_hash);
      if (!checked.valid || !account) {
        if (account) await audit(db, account.id, 'SIGN_IN_FAILED');
        throw invalidCredentials();
      }
      const upgradedHash = checked.legacy ? await hashPassword(body.password) : null;
      const outcome = await db.transaction(async () => {
        const current = await userById.get(account.id);
        if (current?.password_hash !== account.password_hash) throw invalidCredentials();
        let operatorMfaVerified = false;
        if (current.role === 'ADMIN') {
          const enrolled = await operatorMfa.isEnrolled(current.id);
          if (!enrolled && requireAdminMfa) {
            throw new HttpError(403, 'This operator must enroll an authenticator before signing in.', 'MFA_ENROLLMENT_REQUIRED');
          }
          if (enrolled) {
            if (!operatorMfaKey) throw new HttpError(503, 'Operator authentication is temporarily unavailable.', 'MFA_UNAVAILABLE');
            if (body.otp === undefined || body.otp === '') {
              throw new HttpError(401, 'Enter an authenticator code or a recovery code.', 'MFA_REQUIRED');
            }
            operatorMfaVerified = Boolean(await operatorMfa.consume(current.id, body.otp));
            if (!operatorMfaVerified) {
              await audit(db, current.id, 'SIGN_IN_FAILED');
              return null;
            }
          }
        }
        if (upgradedHash) await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(upgradedHash, account.id);
        await clearLoginWindow.run(key);
        await audit(db, account.id, 'SIGNED_IN');
        return newSession(req, account.id, operatorMfaVerified);
      });
      if (!outcome) throw new HttpError(401, 'The authenticator or recovery code is invalid or has already been used.', 'INVALID_MFA_CODE');
      return outcome;
    },
    async demoLogin(req, role) {
      if (!demo || postgres) throw new HttpError(404, 'Demo access is disabled.');
      const id = demoAccounts.get(role);
      if (!id) throw new HttpError(422, 'Choose a demo role.');
      return db.transaction(() => newSession(req, id));
    },
    async logout(req) {
      const token = sessionToken(req);
      if (token) await deleteSession.run(hashToken(token));
      return cookie('', 0);
    },
    logoutAll(user) {
      return db.transaction(async () => {
        await deleteUserSessions.run(user.id);
        await audit(db, user.id, 'SESSIONS_REVOKED');
        return cookie('', 0);
      });
    },
    async changePassword(req, user, body) {
      if (isBuiltInDemoAccount(user.id)) throw new HttpError(403, 'Create your own account to change a password.');
      const next = passwordInput(body.newPassword);
      if (typeof body.currentPassword !== 'string' || body.currentPassword.length > maxPasswordLength) throw invalidCredentials();
      if (next === body.currentPassword) throw new HttpError(422, 'Choose a different password.');
      const row = await userById.get(user.id);
      if (!row) throw invalidCredentials();
      const key = await claimAttempt(row.email);
      const verified = await passwordMatches(body.currentPassword, row.password_hash);
      if (!verified.valid) {
        await audit(db, user.id, 'SIGN_IN_FAILED');
        throw invalidCredentials();
      }
      const hash = await hashPassword(next);
      return db.transaction(async () => {
        const token = sessionToken(req);
        const live = token ? await findSession.get(hashToken(token), sessionTime(clock())) : null;
        if (live?.id !== user.id || live.password_hash !== row.password_hash || !await validSession(live)) throw invalidCredentials();
        await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
        await deleteUserSessions.run(user.id);
        await clearLoginWindow.run(key);
        await audit(db, user.id, 'PASSWORD_CHANGED');
        return newSession(req, user.id, Boolean(live.operator_mfa_verified));
      });
    },
    async createPrivacyRequest(user, body) {
      if (!['ERASURE', 'CORRECTION'].includes(body.kind)) throw new HttpError(422, 'Choose a request type.');
      const detail = label(body.detail, 0, 1000, 'Use at most 1,000 characters.');
      const id = randomUUID();
      const row = await db.prepare(`INSERT INTO privacy_requests(id,user_id,kind,detail) VALUES (?,?,?,?)
        ON CONFLICT DO NOTHING RETURNING id,kind,status`).get(id, user.id, body.kind, detail);
      if (!row) throw new HttpError(409, 'A request of this type is already open.');
      return row;
    },
    privacyRequests(user) {
      return db.prepare(`SELECT id,kind,detail,status,created_at AS "createdAt" FROM privacy_requests
        WHERE user_id = ? ORDER BY created_at DESC`).all(user.id);
    }
  };
}
