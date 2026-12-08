"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode } from "react";

export const DashboardAuth = createContext(false);

export function DashboardShell({
  children,
  fixture,
  canSignIn,
}: {
  children: ReactNode;
  fixture: boolean;
  canSignIn: boolean;
}) {
  const path = usePathname();
  return (
    <DashboardAuth.Provider value={canSignIn}>
      <div className="sf">
        <a className="sf-skip" href="#staff-main">
          Skip to content
        </a>
        <aside className="sf-sidebar">
          <Link href="/dashboard" className="sf-brand">
            <span className="sf-mark" aria-hidden="true">
              S
            </span>
            <span>
              <strong>SiteForge</strong>
              <small>Sangkara Karya</small>
            </span>
          </Link>
          <nav aria-label="Workspace navigation">
            <Link
              href="/dashboard"
              aria-current={path === "/dashboard" ? "page" : undefined}
              data-active={path !== "/dashboard/new"}
            >
              <span aria-hidden="true">▤</span> Projects
            </Link>
            <Link
              href="/dashboard/new"
              aria-current={path === "/dashboard/new" ? "page" : undefined}
              data-active={path === "/dashboard/new"}
            >
              <span aria-hidden="true">＋</span> New project
            </Link>
          </nav>
          {fixture && <span className="sf-fixture">Fixture workspace</span>}
        </aside>
        <main className="sf-main" id="staff-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </DashboardAuth.Provider>
  );
}
