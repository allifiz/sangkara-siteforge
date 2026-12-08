import { demoEnabled } from "@/modules/mvp/demo";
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
  return (
    <>
      {demoEnabled() && (
        <form
          action="/api/demo/session"
          method="post"
          className="p-3 flex gap-3"
        >
          <input type="hidden" name="project" value={projectId} />
          <button name="role" value="staff">
            Switch to demo staff
          </button>
          <button name="role" value="client">
            Switch to invited demo client
          </button>
        </form>
      )}
      <PortalWorkspace projectId={projectId} />
    </>
  );
}
