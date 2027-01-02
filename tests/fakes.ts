/** Stand-ins for the Worker's D1 and R2 bindings, shared with the browser tests. */
import { DatabaseSync } from "node:sqlite";
import type { Bucket } from "@/lib/homeStore";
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

export function r2(): Bucket & { keys: () => string[] } {
  const objects = new Map<string, { value: ArrayBuffer; contentType?: string }>();
  return {
    keys: () => [...objects.keys()],
    put: async (key, value, options) => {
      objects.set(key, { value, contentType: options?.httpMetadata?.contentType });
    },
    get: async (key) => {
      const found = objects.get(key);
      return found
        ? { arrayBuffer: async () => found.value, httpMetadata: { contentType: found.contentType } }
        : null;
    },
    delete: async (keys) => {
      for (const key of [keys].flat()) objects.delete(key);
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
