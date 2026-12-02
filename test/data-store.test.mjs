import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/database.mjs';
import { asDataStore } from '../src/data-store.mjs';

test('SQLite requests outside an async transaction cannot see uncommitted rows', async context => {
  const database = openDatabase(':memory:');
  const db = asDataStore(database);
  context.after(() => db.close());
  database.exec('CREATE TABLE fixture(id INTEGER PRIMARY KEY) STRICT');
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const transaction = db.transaction(async () => {
    await db.prepare('INSERT INTO fixture(id) VALUES (?)').run(1);
    started.resolve();
    await finish.promise;
    throw new Error('Rollback fixture');
  });
  const rollback = assert.rejects(transaction, /Rollback fixture/);
  await started.promise;
  let readFinished = false;
  const read = db.prepare('SELECT id FROM fixture').get().then(row => { readFinished = true; return row; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(readFinished, false);
  } finally { finish.resolve(); }
  await rollback;
  assert.equal(await read, undefined);
  assert.equal(asDataStore(database), db);
});
