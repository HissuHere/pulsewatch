import { describe, it, expect, afterAll } from "vitest";

process.env.DB_PATH = ":memory:";

import { db, closeDb } from "@/lib/db";
import { getNotice } from "@/lib/insights";

afterAll(() => closeDb());

describe("database schema", () => {
  it("adds missing tables to a connection that was opened before the schema changed", () => {
    // Open normally, then recreate the situation from a long-running dev server:
    // an open connection that has no `settings` table and no record of what it applied.
    db().exec("DROP TABLE settings");
    (globalThis as unknown as { __pwSchema?: string }).__pwSchema = undefined;

    expect(() => getNotice()).not.toThrow();
    expect(getNotice()).toBeNull();
  });
});
