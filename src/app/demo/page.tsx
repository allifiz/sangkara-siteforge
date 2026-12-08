import { notFound } from "next/navigation";
import { connection } from "next/server";
import { demoEnabled } from "@/modules/mvp/demo";

export default async function Demo() {
  await connection();
  if (!demoEnabled()) notFound();
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-3xl font-semibold">SiteForge local demo</h1>
      <p className="my-4">
        Use a manual brief or https://www.example.com for an offline website
        fixture. Proposal decisions here are test-only.
      </p>
      <form action="/api/demo/session" method="post">
        <button
          className="rounded bg-green-900 px-4 py-2 text-white"
          name="role"
          value="staff"
        >
          Open staff workspace
        </button>
      </form>
    </main>
  );
}
