
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createClient } from '@libsql/client';
import { createLibSqlUmzug, createLibSqlResolver, LibSqlStorage } from './umzug-libsql.js';

const { umzug, client } = createLibSqlUmzug();

await umzug.up();

await client.execute(`insert into users (id, email) values ('user1', 'user1@example.com');`)
const { rows } = await client.execute('select * from users;')

assert.equal(rows.length, 1)
assert.equal(rows[0].id, 'user1')

await umzug.down({ to: 0});

try {
  await client.execute(`insert into users (id, email) values ('user2', 'user2@example.com');`)
  throw new Error('should throw error')
} catch (e) {
  if (!e.message.endsWith('no such table: users')) {
    throw e
  }
}

// Down path must not depend on the folder being named "migrations", and a
// migration file with more than one statement must run all of them.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umzug-libsql-test-'));
fs.mkdirSync(path.join(tmp, 'sql', 'down'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'sql', '0001.sql'),
  'CREATE TABLE a (id INTEGER);\nCREATE TABLE b (id INTEGER);\n');
fs.writeFileSync(path.join(tmp, 'sql', 'down', '0001.sql'),
  'DROP TABLE b;\nDROP TABLE a;\n');
process.chdir(tmp);
const custom = createLibSqlUmzug({ glob: 'sql/*.sql' });
await custom.umzug.up();
let tables = (await custom.client.execute(
  "SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => r.name);
assert.ok(tables.includes('a') && tables.includes('b'), `both statements ran, got ${tables}`);
await custom.umzug.down({ to: 0 });
tables = (await custom.client.execute(
  "SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => r.name);
assert.ok(!tables.includes('a') && !tables.includes('b'), `down file ran, got ${tables}`);

// Storage must work when log/unlog is called before executed() on a fresh db.
const storage = new LibSqlStorage(createClient({ url: ':memory:' }));
await storage.logMigration({ name: '0001' });
assert.deepEqual(await storage.executed(), ['0001']);
await storage.unlogMigration({ name: '0001' });
assert.deepEqual(await storage.executed(), []);
const fresh = new LibSqlStorage(createClient({ url: ':memory:' }));
await fresh.unlogMigration({ name: '0001' });

// Extensionless and dotfile names must not collapse to an empty name.
const resolver = createLibSqlResolver(createClient({ url: ':memory:' }));
assert.equal(resolver({ name: '0001', path: 'x' }).name, '0001');
assert.equal(resolver({ name: '.sql', path: 'x' }).name, '.sql');
assert.equal(resolver({ name: '0001.add-users.sql', path: 'x' }).name, '0001.add-users');

console.log('tests passed');
