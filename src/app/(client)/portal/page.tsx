import Link from "next/link";
import { getEnv } from "@/server/env";

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const { invite } = await searchParams;
  return (
    <main className="portal-entry">
      <p className="portal-kicker">Sangkara Karya</p>
      <h1>Client portal</h1>
      <p>
        {invite === "invalid"
          ? "This invitation is invalid or has expired. Ask the studio for a new invitation."
          : "Open the project link from your studio invitation to review your website concepts and proposal."}
      </p>
      {getEnv().mode === "mock" && (
        <Link className="portal-button primary" href="/portal/demo">
          Open sample project <span aria-hidden="true">↗</span>
        </Link>
      )}
    </main>
  );
}
