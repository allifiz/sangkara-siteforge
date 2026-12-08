import "server-only";
import { localDemoEnabled } from "../../server/env-schema";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSiteAnalyzer } from "../crawler";
import { createWorker } from "./worker";
import { disposableDatabase } from "./database";

export const demoEnabled = () => localDemoEnabled(process.env);
export const demoStaff = "0c7e8ec9-9eaa-41b0-a906-778ea0d82c01";
export const demoClient = "0c7e8ec9-9eaa-41b0-a906-778ea0d82c02";
export const demoOrigin = "https://preview.example.invalid";
const runtime = globalThis as typeof globalThis & {
  siteforgeDemo?: {
    sessionTokens: { staff: string; client: string };
    artifacts: Map<string, Uint8Array>;
    database?: ReturnType<typeof initialize>;
  };
};
const state: NonNullable<typeof runtime.siteforgeDemo> =
  (runtime.siteforgeDemo ??= {
    sessionTokens: { staff: randomUUID(), client: randomUUID() },
    artifacts: new Map(),
  });
const { sessionTokens, artifacts } = state;
export const demoCookie = "siteforge-local-demo";
export function demoSessionToken(role: keyof typeof sessionTokens) {
  return sessionTokens[role];
}
export async function demoActor() {
  if (!demoEnabled()) return null;
  const token = (await cookies()).get(demoCookie)?.value;
  return token === sessionTokens.staff
    ? demoStaff
    : token === sessionTokens.client
      ? demoClient
      : null;
}

async function initialize() {
  const db = await disposableDatabase();
  await db.query("insert into auth.users values ($1), ($2)", [
    demoStaff,
    demoClient,
  ]);
  await db.query("insert into public.staff_accounts values ($1)", [demoStaff]);
  return db;
}

export function demoDatabase() {
  if (!demoEnabled()) throw new Error("Local demo disabled");
  return (state.database ??= initialize());
}

export function demoRpc(actor: string | null = null) {
  async function run(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    if (![name, ...Object.keys(args)].every((part) => /^[a-z_]+$/.test(part)))
      throw new Error("Invalid demo RPC");
    const entries = Object.entries(args);
    const sql = `select public.${name}(${entries.map(([key], index) => `${key} => $${index + 1}`).join(", ")}) as value`;
    try {
      const db = await demoDatabase();
      const data = await db.transaction(async (tx) => {
        signal?.throwIfAborted();
        await tx.exec(
          actor
            ? "set local role authenticated"
            : "set local role service_role",
        );
        if (actor)
          await tx.query(
            "select set_config('request.jwt.claim.sub', $1, true)",
            [actor],
          );
        const { rows, fields } = await tx.query<{ value: unknown }>(
          sql,
          entries.map(([, value]) => value),
        );
        // PostgREST projects void RPCs as null. PGlite returns an empty string for the PostgreSQL void type.
        return fields[0]?.dataTypeID === 2278 ? null : (rows[0]?.value ?? null);
      });
      return { data, error: null };
    } catch (error) {
      const code = (error as { code?: string }).code ?? "XX000";
      return { data: null, error: { code } };
    }
  }
  return ((name: string, args: Record<string, unknown> = {}) => ({
    then: (
      resolve: (value: Awaited<ReturnType<typeof run>>) => unknown,
      reject: (error: unknown) => unknown,
    ) => run(name, args).then(resolve, reject),
    abortSignal: (signal: AbortSignal) => run(name, args, signal),
  })) as unknown as SupabaseClient["rpc"];
}

export const demoArtifact = (key: string) => artifacts.get(key);
const analyzer = createSiteAnalyzer({
  async resolve(hostname) {
    return hostname === "www.example.com" ? ["93.184.216.34"] : [];
  },
  async request(url) {
    if (url.hostname !== "www.example.com")
      throw new Error("No demo fixture for this host");
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      body: (async function* () {
        yield await readFile("src/modules/crawler/fixtures/studio.html");
      })(),
      close() {},
    };
  },
});
export const demoImage = () =>
  readFile("src/modules/design/fixtures/hospitality.png");
export async function demoAsset(projectId: string) {
  const bytes = await demoImage();
  return {
    provenance: {
      id: "0c7e8ec9-9eaa-41b0-a906-778ea0d82c03",
      origin: { kind: "studio", reference: "SiteForge hospitality fixture" },
      rightsStatus: "permission_documented",
      rightsHolder: "SiteForge fixture contributors",
      license: "CC0-1.0",
    },
    storageKey: `assets/${projectId}/hospitality.png`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mediaType: "image/png",
    alt: "Illustration of a hospitality retreat",
    permissionReference: "CC0 dedication in the design module README",
  };
}

const nextJob = createWorker(
  { rpc: demoRpc() },
  {
    async readAsset(projectId, key) {
      return key === `assets/${projectId}/hospitality.png` ? demoImage() : null;
    },
    async writeArtifact(key, bytes) {
      artifacts.set(key, bytes);
    },
    async readArtifact(key) {
      const bytes = demoArtifact(key);
      if (!bytes) throw new Error("Demo artifact unavailable");
      return bytes;
    },
  },
  { analyzer },
);

export async function drainDemoJobs() {
  if (!demoEnabled()) return;
  const deadline = AbortSignal.timeout(20_000);
  for (let count = 0; count < 12; count += 1) {
    if (!(await nextJob(deadline))) break;
  }
}

export async function openDemoArtifact(projectId: string, url: string) {
  const db = await demoDatabase();
  const { rows } = await db.query<{ artifact_key: string }>(
    "select artifact_key from public.previews where project_id = $1 and url = $2",
    [projectId, url],
  );
  const bytes = rows[0] && demoArtifact(rows[0].artifact_key);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
