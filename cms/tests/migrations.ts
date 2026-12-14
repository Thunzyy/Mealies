import { readFileSync, readdirSync } from 'node:fs';

/** Splits a migration on `;` while keeping each `CREATE TRIGGER … BEGIN …; END` body in a single statement. */
export function migrationStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  for (const part of sql.split(';')) {
    current = current === '' ? part : `${current};${part}`;
    const code = current.replace(/--[^\n]*/g, '');
    if (/\bCREATE\s+TRIGGER\b/i.test(code) && !/\bEND\s*$/i.test(code)) continue;
    if (code.trim() !== '') statements.push(current);
    current = '';
  }
  if (current.replace(/--[^\n]*/g, '').trim() !== '') throw new Error('Unterminated trigger in migration');
  return statements;
}

export function migrationFiles(): string[] {
  return readdirSync('migrations').filter(file => file.endsWith('.sql')).sort();
}

/** Applies each file as one batch, like Wrangler's migration runner applies a file in one transaction. */
export async function applyMigrations(db: D1Database, files: readonly string[] = migrationFiles()): Promise<void> {
  for (const file of files) await db.batch(migrationStatements(readFileSync(`migrations/${file}`, 'utf8')).map(sql => db.prepare(sql)));
}
