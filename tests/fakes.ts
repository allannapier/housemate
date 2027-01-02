/** A stand-in for the Worker's D1 binding. */
import { DatabaseSync } from "node:sqlite";
import type { Database } from "@/lib/limits";

/** D1 is SQLite, so this runs the real statements, a batch being one transaction. */
export function d1(db = new DatabaseSync(":memory:")): Database {
  type Bound = { sql: string; values: any[]; bind: (...values: any[]) => Bound }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const statement = (sql: string, values: any[] = []): Bound => ({ sql, values, bind: (...v) => statement(sql, v) }); // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      db.exec("BEGIN");
      try {
        const results = (statements as Bound[]).map((s) => ({ results: db.prepare(s.sql).all(...s.values) }));
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

/** Where OpenNext puts the Worker's bindings. */
export const bind = (env: object) => {
  (globalThis as any)[Symbol.for("__cloudflare-context__")] = { env }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
export const unbind = () => {
  delete (globalThis as any)[Symbol.for("__cloudflare-context__")]; // eslint-disable-line @typescript-eslint/no-explicit-any
};
