import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { z } from 'zod';
import type { Db, Stmt } from './db.ts';

const sqlValue = z.union([z.string(), z.number(), z.bigint(), z.null(), z.instanceof(Uint8Array)]);
type Bound = SQLInputValue;

class SqliteStmt implements Stmt {
  readonly db: DatabaseSync;
  readonly sql: string;
  readonly values: Bound[];

  constructor(db: DatabaseSync, sql: string, values: Bound[] = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]) {
    return new SqliteStmt(this.db, this.sql, values.map(value =>
      sqlValue.parse(value === undefined ? null : value === true ? 1 : value === false ? 0 : value)));
  }

  async first<T>() {
    const row = this.db.prepare(this.sql).get(...this.values);
    // SAFETY: as with D1, T names the selected columns; the store parses rows it relies on with zod.
    return row ? { ...row } as T : null;
  }

  async all<T>() {
    // SAFETY: as with D1, T names the selected columns; the store parses rows it relies on with zod.
    return { results: this.db.prepare(this.sql).all(...this.values).map(row => ({ ...row }) as T) };
  }

  async run() {
    return { meta: { changes: Number(this.db.prepare(this.sql).run(...this.values).changes) } };
  }

  execute() {
    const statement = this.db.prepare(this.sql);
    return statement.columns().length ? statement.all(...this.values) : statement.run(...this.values);
  }
}

const defaultMigrations = fileURLToPath(new URL('../migrations/', import.meta.url).href);

/** Opens a SQLite file with the D1 interface and applies pending migrations, like `wrangler d1 migrations apply`. */
export async function openSqlite(file: string, migrations?: string): Promise<Db> {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT NOT NULL)');
  const applied = new Set(db.prepare('SELECT name FROM d1_migrations').all().map(row => String(row.name)));
  const folder = migrations ?? defaultMigrations;
  for (const name of readdirSync(folder).filter(entry => entry.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(readFileSync(join(folder, name), 'utf8'));
      db.prepare('INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    prepare: sql => new SqliteStmt(db, sql),
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        // SAFETY: every statement comes from this database's own prepare().
        const results = statements.map(statement => (statement as SqliteStmt).execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
