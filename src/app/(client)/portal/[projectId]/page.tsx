import { notFound } from "next/navigation";
import { id } from "@/contracts/domain";
import { PortalWorkspace } from "@/modules/portal/workspace";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  if (!id.safeParse(projectId).success) notFound();
  return <PortalWorkspace projectId={projectId} />;
}
