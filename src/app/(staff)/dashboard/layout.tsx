import { connection } from "next/server";
import type { ReactNode } from "react";
import { DashboardShell } from "@/modules/dashboard/shell";
import { dashboardFixturesEnabled } from "@/modules/dashboard/server";
import { getEnv } from "@/server/env";
import "./workspace.css";

export default async function Layout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <DashboardShell
      fixture={dashboardFixturesEnabled()}
      canSignIn={getEnv().mode === "supabase"}
    >
      {children}
    </DashboardShell>
  );
}
