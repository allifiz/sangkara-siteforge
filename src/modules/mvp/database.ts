import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

export async function disposableDatabase() {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
    `);
    const directory = "supabase/migrations";
    for (const name of (await readdir(directory))
      .filter((file) => file.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(`${directory}/${name}`, "utf8"));
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
