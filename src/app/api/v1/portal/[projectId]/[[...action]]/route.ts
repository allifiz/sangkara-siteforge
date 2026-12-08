import { handlePortal } from "@/modules/portal/http";

async function dispatch(
  request: Request,
  context: RouteContext<"/api/v1/portal/[projectId]/[[...action]]">,
) {
  return handlePortal(request, await context.params);
}

export { dispatch as GET, dispatch as POST, dispatch as PUT };
