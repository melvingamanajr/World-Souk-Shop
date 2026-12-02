import { AsyncLocalStorage } from 'node:async_hooks';
import { resolve } from 'node:path';
import { openDatabase } from './database.mjs';

const storageBrand = Symbol('marketplace data store');
const sqliteStores = new WeakMap();
const writerLock = [192101, 22];

function sqliteStorage(db) {
  const context = new AsyncLocalStorage();
  let queue = Promise.resolve();

  function exclusive(work) {
    const ready = queue.then(work);
    queue = ready.then(() => undefined, () => undefined);
    return ready;
  }

  const inTransaction = () => context.getStore()?.active === true;
  const use = work => inTransaction() ? Promise.resolve().then(work) : exclusive(work);

  return {
    [storageBrand]: true,
    dialect: 'sqlite',
    get inTransaction() { return inTransaction(); },
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        get: (...args) => use(() => statement.get(...args)),
        all: (...args) => use(() => statement.all(...args)),
        run: (...args) => use(() => statement.run(...args)),
        setReadBigInts(value) { statement.setReadBigInts(value); }
      };
    },
    async transaction(work) {
      if (inTransaction()) throw new Error('Use the current marketplace transaction.');
      return exclusive(async () => {
        db.exec('BEGIN IMMEDIATE');
        const scope = { active: true };
        try {
          const result = await context.run(scope, work);
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        } finally { scope.active = false; }
      });
    },
    async ready() {
      return use(() => Boolean(db.prepare('SELECT name FROM schema_migrations LIMIT 1').get()));
    },
    close: () => exclusive(() => db.close())
  };
}

function positionalSql(sql) {
  let position = 0;
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\?/g, token => token === '?' ? `$${++position}` : token);
}

function normalizeValue(value, { dataTypeID, name }, bigints) {
  if (value === null || value === undefined) return value;
  if (dataTypeID === 1082 && value instanceof Date) {
    // PostgreSQL DATE is a civil date. node-postgres parses it at local midnight.
    return `${String(value.getFullYear()).padStart(4, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  if (value instanceof Date) return value.toISOString();
  if (bigints && [20, 21, 23].includes(dataTypeID)) return BigInt(value);
  if (bigints && dataTypeID === 1700 && /^-?\d+(?:\.0+)?$/.test(value)) return BigInt(String(value).split('.')[0]);
  if (dataTypeID === 20 || dataTypeID === 1700) {
    const number = Number(value);
    if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) {
      throw new RangeError(`The database value for ${name} exceeds the API numeric range.`);
    }
    return number;
  }
  return value;
}

function normalizeRow(row, fields, bigints) {
  if (!row) return undefined;
  return Object.fromEntries(fields.map(field => [field.name, normalizeValue(row[field.name], field, bigints)]));
}

export function createPostgresDataStore(pool) {
  const context = new AsyncLocalStorage();
  const activeSession = () => {
    const scope = context.getStore();
    return scope?.active ? scope.client : undefined;
  };
  const query = (sql, values) => (activeSession() ?? pool).query(sql, values);

  return {
    [storageBrand]: true,
    dialect: 'postgres',
    get inTransaction() { return Boolean(activeSession()); },
    prepare(sql) {
      const statement = positionalSql(sql);
      let bigints = false;
      return {
        async get(...args) {
          const { rows, fields } = await query(statement, args);
          return normalizeRow(rows[0], fields, bigints);
        },
        async all(...args) {
          const { rows, fields } = await query(statement, args);
          return rows.map(row => normalizeRow(row, fields, bigints));
        },
        async run(...args) { return { changes: (await query(statement, args)).rowCount }; },
        setReadBigInts(value) { bigints = value; }
      };
    },
    async transaction(work) {
      if (activeSession()) throw new Error('Use the current marketplace transaction.');
      const client = await pool.connect();
      const scope = { active: true, client };
      let discard = false;
      try {
        await client.query('BEGIN');
        // Match the SQLite write boundary across all API replicas. No network
        // requests or password derivation run inside these transactions.
        await client.query('SELECT pg_advisory_xact_lock($1,$2)', writerLock);
        const result = await context.run(scope, work);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); }
        catch { discard = true; }
        throw error;
      } finally {
        scope.active = false;
        client.release(discard);
      }
    },
    async ready() {
      const { rows } = await query("SELECT to_regclass('wss.marketplace_runtime') IS NOT NULL AS ready");
      return rows[0]?.ready === true;
    },
    close: () => pool.end()
  };
}

export function asDataStore(db) {
  if (db?.[storageBrand]) return db;
  if (!sqliteStores.has(db)) sqliteStores.set(db, sqliteStorage(db));
  return sqliteStores.get(db);
}

export async function openConfiguredStore(env = process.env) {
  let store;
  if (env.WSS_POSTGRES_URL) {
    const { openPostgresPool } = await import('../infra/postgres/connection.mjs');
    store = createPostgresDataStore(await openPostgresPool(env, 'world-souk-api'));
    try {
      if (!await store.ready()) throw new Error('Apply the marketplace PostgreSQL migrations before starting the application.');
    } catch (error) {
      await store.close();
      throw error;
    }
  } else {
    store = asDataStore(openDatabase(resolve(env.WSS_DB ?? 'data/world-souk.sqlite')));
  }
  return { store, close: () => store.close() };
}
