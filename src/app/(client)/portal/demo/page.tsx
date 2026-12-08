import { notFound } from "next/navigation";
import { getEnv } from "@/server/env";
import { demoProject } from "@/modules/portal/fixtures";
import { PortalWorkspace } from "@/modules/portal/workspace";

export const dynamic = "force-dynamic";

export default function DemoPortal() {
  if (getEnv().mode !== "mock") notFound();
  return <PortalWorkspace projectId={demoProject.id} fixture={demoProject} />;
}
