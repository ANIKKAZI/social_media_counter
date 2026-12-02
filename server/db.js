const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  display_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  pin_hash TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  instagram_token_enc TEXT,
  instagram_token_expires_at INTEGER,
  instagram_last_error TEXT,
  google_api_key_enc TEXT,
  google_place_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);`;

const WRITABLE = new Set([
  'display_key', 'name', 'status', 'pin_hash', 'session_version', 'instagram_token_enc',
  'instagram_token_expires_at', 'instagram_last_error', 'google_api_key_enc', 'google_place_id', 'settings_json',
]);

function openDb(dataDir, fileName = 'counters.db') {
  const file = dataDir === ':memory:' ? ':memory:' : path.join(dataDir, fileName);
  if (dataDir !== ':memory:') fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

function createTenantStore(db) {
  const byKey = db.prepare('SELECT * FROM tenants WHERE display_key = ?');
  const byId = db.prepare('SELECT * FROM tenants WHERE id = ?');
  const all = db.prepare('SELECT * FROM tenants ORDER BY id');

  function create(fields) {
    const now = Date.now();
    const row = { status: 'active', settings_json: '{}', session_version: 1, ...fields };
    const columns = Object.keys(row).filter(column => WRITABLE.has(column));
    const result = db.prepare(`INSERT INTO tenants (${columns.join(', ')}, created_at, updated_at) VALUES (${columns.map(() => '?').join(', ')}, ?, ?)`)
      .run(...columns.map(column => row[column]), now, now);
    return byId.get(Number(result.lastInsertRowid));
  }

  function update(id, fields) {
    const columns = Object.keys(fields).filter(column => WRITABLE.has(column));
    if (!columns.length) return byId.get(id);
    db.prepare(`UPDATE tenants SET ${columns.map(column => `${column} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...columns.map(column => fields[column]), Date.now(), id);
    return byId.get(id);
  }

  return {
    create,
    update,
    getByKey: key => byKey.get(key),
    getById: id => byId.get(id),
    list: () => all.all(),
    // Accepts a numeric id or a display key.
    find: ref => (/^\d+$/.test(String(ref)) ? byId.get(Number(ref)) : byKey.get(String(ref))),
  };
}

module.exports = { openDb, createTenantStore };
