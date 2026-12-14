/** The subset of Cloudflare D1 the relay uses. A D1 binding satisfies it as is. */
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface Db {
  prepare(sql: string): Stmt;
  /** Runs every statement in one transaction. */
  batch(statements: Stmt[]): Promise<unknown[]>;
}
