import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/application.mjs';
import { openDatabase } from '../src/database.mjs';
import { seedDemo } from '../src/seed.mjs';
import { seedOperations } from '../src/operations.mjs';

const logger = { info() {}, error(event) { console.error(event.error); } };
const localTestAccount = {
  localTestEmail: 'upgrade-shopper@example.invalid',
  localTestPassword: 'upgrade-test-shopper-password-2026'
};

function oldCatalogCount(db) {
  return db.prepare("SELECT COUNT(*) AS count FROM products WHERE id IN ('linen-throw','orbit-speaker','ceramic-cups','canvas-pack')").get().count;
}

test('demo seed upgrades an existing version-1 database with the larger catalog and local accounts', () => {
  const db = openDatabase(':memory:');
  try {
    seedDemo(db, { localTestAccount });
    seedOperations(db);

    // Re-create the version-1 shape: original catalog only, no local test users or later seed markers.
    db.prepare('DELETE FROM freight_partners WHERE id = ?').run('local-test-carrier');
    db.prepare("DELETE FROM users WHERE id LIKE 'local-test-%'").run();
    db.prepare("DELETE FROM products WHERE id NOT IN ('linen-throw','orbit-speaker','ceramic-cups','canvas-pack')").run();
    db.prepare('DELETE FROM demo_seed WHERE version = 2').run();
    db.prepare('DELETE FROM demo_seed WHERE version = 3').run();
    assert.equal(oldCatalogCount(db), 4);

    seedDemo(db, { localTestAccount });
    seedOperations(db);

    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM products').get().count, 30);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM demo_seed').get().count, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM users WHERE id LIKE ?').get('local-test-%').count, 4);
    assert.equal(db.prepare('SELECT id FROM freight_partners WHERE id = ?').get('local-test-carrier').id,
      'local-test-carrier');
    const hashes = db.prepare("SELECT id,password_hash FROM users WHERE id LIKE 'local-test-%' ORDER BY id").all();

    seedDemo(db, { localTestAccount });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM products').get().count, 30);
    assert.deepEqual(db.prepare("SELECT id,password_hash FROM users WHERE id LIKE 'local-test-%' ORDER BY id").all(), hashes);
  } finally {
    db.close();
  }
});

test('local test accounts can access their own role workspace but not administrator routes', async context => {
  const app = createApplication({ demo: true, localTestAccount, logger });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  context.after(() => new Promise(resolve => app.server.close(resolve)));
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const login = async (email, password) => {
    const response = await fetch(`${origin}/api/session/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WSS-Request': '1', Origin: origin },
      body: JSON.stringify({ email, password })
    });
    return { response, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const request = async (path, cookie) => fetch(`${origin}${path}`, { headers: { Cookie: cookie } });
  const accounts = [
    { email: localTestAccount.localTestEmail, password: localTestAccount.localTestPassword, role: 'CONSUMER' },
    { email: 'seller@local.test', password: 'local-demo-seller-password-2026', role: 'MANUFACTURER' },
    { email: 'freight@local.test', password: 'local-demo-freight-password-2026', role: 'FREIGHT_PARTNER' },
    { email: 'admin@local.test', password: 'local-demo-admin-password-2026', role: 'ADMIN' }
  ];
  const sessions = new Map();
  for (const account of accounts) {
    const session = await login(account.email, account.password);
    assert.equal(session.response.status, 200, `${account.role} login`);
    assert.equal(session.body.user.role, account.role);
    sessions.set(account.role, session.cookie);
  }

  assert.equal((await request('/api/manufacturer', sessions.get('MANUFACTURER'))).status, 200);
  assert.equal((await request('/api/freight', sessions.get('FREIGHT_PARTNER'))).status, 200);
  assert.equal((await request('/api/admin/overview', sessions.get('ADMIN'))).status, 200);
  for (const role of ['CONSUMER', 'MANUFACTURER', 'FREIGHT_PARTNER']) {
    assert.equal((await request('/api/admin/overview', sessions.get(role))).status, 403, `${role} cannot use admin routes`);
  }
});

test('demo-only test accounts cannot sign in when the same database runs outside demo mode', async context => {
  const db = openDatabase(':memory:');
  seedDemo(db, { localTestAccount });
  seedOperations(db);
  const app = createApplication({ database: db, demo: false, logger });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  context.after(() => new Promise(resolve => app.server.close(() => {
    db.close();
    resolve();
  })));

  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const localAccounts = [
    [localTestAccount.localTestEmail, localTestAccount.localTestPassword],
    ['seller@local.test', 'local-demo-seller-password-2026'],
    ['freight@local.test', 'local-demo-freight-password-2026'],
    ['admin@local.test', 'local-demo-admin-password-2026']
  ];
  for (const [email, password] of localAccounts) {
    const response = await fetch(`${origin}/api/session/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WSS-Request': '1', Origin: origin },
      body: JSON.stringify({ email, password })
    });
    assert.equal(response.status, 401, `${email} must remain demo-only`);
  }
});
