// Types for the JS module thebooleanjulian-bot-core/db (the package ships no .d.ts).
declare module "thebooleanjulian-bot-core/db" {
  import type postgres from "postgres";

  interface WaitUntil {
    waitUntil(promise: Promise<unknown>): void;
  }

  export function connect(env: object, binding?: string): postgres.Sql;
  export function withDb<T>(
    env: object,
    ctx: WaitUntil | null | undefined,
    fn: (sql: postgres.Sql) => Promise<T>,
    binding?: string,
  ): Promise<T>;
  /** "ok" or "FAIL: <reason>", never the connection string. */
  export function dbCheck(env: object, ctx?: WaitUntil | null, binding?: string): Promise<string>;
}
