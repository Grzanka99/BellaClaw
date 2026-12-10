import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIGRATIONS_FOLDER, userConfigsTable } from "@bellaclaw/database";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

const ADDRESS_STYLE_MIGRATION = "0036_address_style_into_persona";

describe("address style into persona migration", () => {
  let directory: string;
  let db: ReturnType<typeof drizzle>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "bellaclaw-address-style-"));
    db = drizzle({ connection: { url: `file:${join(directory, "test.db")}` } });
  });

  afterEach(async () => {
    db.$client.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function migrateBeforeAddressStyle() {
    const folder = join(directory, "migrations");
    await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalPath = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
      entries: { tag: string }[];
    };
    journal.entries = journal.entries.slice(
      0,
      journal.entries.findIndex((entry) => entry.tag === ADDRESS_STYLE_MIGRATION),
    );
    await writeFile(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: folder });
  }

  test("moves each owner's address style into the persona and drops the setting", async () => {
    await migrateBeforeAddressStyle();
    await db.run(sql`
      INSERT INTO user_configs (ownerKey, key, value, createdAt, updatedAt) VALUES
        ('both', 'ai.instructions.persona', 'Be calm.', 1, 1),
        ('both', 'ai.instructions.addressStyle', 'formal address', 1, 1),
        ('persona-only', 'ai.instructions.persona', 'Be calm.', 1, 1),
        ('style-only', 'ai.instructions.addressStyle', 'You are a pirate.', 2, 3),
        ('neither', 'ai.instructions.language', 'English', 1, 1)
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const rows = await db
      .select({
        ownerKey: userConfigsTable.ownerKey,
        key: userConfigsTable.key,
        value: userConfigsTable.value,
      })
      .from(userConfigsTable)
      .orderBy(userConfigsTable.ownerKey, userConfigsTable.key);
    expect(rows).toEqual([
      { ownerKey: "both", key: "ai.instructions.persona", value: "Be calm. Use formal address." },
      { ownerKey: "neither", key: "ai.instructions.language", value: "English" },
      {
        ownerKey: "persona-only",
        key: "ai.instructions.persona",
        value: 'Be calm. Use informal but respectful address (per "ty", not "pan/pani").',
      },
      { ownerKey: "style-only", key: "ai.instructions.persona", value: "You are a pirate." },
    ]);
  });
});
