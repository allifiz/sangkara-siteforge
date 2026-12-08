import "server-only";
import { demoEnabled, openDemoArtifact } from "../mvp/demo";
import { z } from "zod";
import { id } from "@/contracts/domain";
import { actions } from "./contracts";
import { portalCommand, sameOrigin, type PortalError } from "./server";

const errors = {
  INVALID_INPUT: [400, "Check the submitted information and try again."],
  UNAUTHENTICATED: [401, "Sign in with your studio invitation to continue."],
  FORBIDDEN: [403, "This action is unavailable for your account."],
  NOT_FOUND: [404, "This item is unavailable."],
  CONFLICT: [
    409,
    "This item changed or is unavailable for this action. Refresh and try again.",
  ],
  INTERNAL: [500, "The portal could not complete your request."],
} as const;

const headers = { "Cache-Control": "private, no-store" };
const idempotencyKey = z.string().trim().min(1).max(200);
const maxBodyBytes = 256 * 1024;

function error(code: PortalError) {
  const [status, message] = errors[code];
  return Response.json(
    { error: { code, message, requestId: crypto.randomUUID() } },
    { status, headers },
  );
}

async function readJson(request: Request): Promise<unknown> {
  if (
    !request.headers.get("content-type")?.match(/^application\/json(?:;|$)/i) ||
    !request.body
  )
    return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let content = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return JSON.parse(content + decoder.decode());
      bytes += chunk.value.byteLength;
      if (bytes > maxBodyBytes) return;
      content += decoder.decode(chunk.value, { stream: true });
    }
  } catch {
    return;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

type Action = keyof typeof actions;

function match(
  method: string,
  path: string[],
): { command: Action; proposalId?: string } | undefined {
  const [group, item, operation] = path;
  if (path.length === 1) {
    if (method === "PUT" && group === "selection")
      return { command: "selection" };
    if (method === "POST" && group === "revisions")
      return { command: "revisions" };
    if (method === "POST" && group === "proposals") return { command: "draft" };
    if (method === "POST" && group === "approved-content")
      return { command: "approveContent" };
  }
  if (path.length === 2 && group === "proposals" && method === "PUT")
    return { command: "edit", proposalId: item };
  if (path.length === 3 && group === "proposals" && method === "PUT") {
    if (operation === "decision" || operation === "send")
      return { command: operation, proposalId: item };
  }
  if (path.length === 2 && group === "previews" && method === "PUT") {
    if (item === "release" || item === "revoke") return { command: item };
  }
  if (
    path.length === 2 &&
    group === "revisions" &&
    item === "resolve" &&
    method === "PUT"
  )
    return { command: "resolve" };
}

export async function handlePortal(
  request: Request,
  { projectId, action = [] }: { projectId: string; action?: string[] },
) {
  if (!id.safeParse(projectId).success) return error("INVALID_INPUT");

  try {
    if (request.method === "GET" && action.length === 0) {
      const result = await portalCommand(projectId, "read");
      return "error" in result
        ? error(result.error)
        : Response.json(result, { headers });
    }
    if (
      request.method === "GET" &&
      action.length === 2 &&
      action[0] === "previews"
    ) {
      const conceptId = id.safeParse(action[1]);
      if (!conceptId.success) return error("INVALID_INPUT");
      const result = await portalCommand(projectId, "openPreview", {
        conceptId: conceptId.data,
      });
      if ("error" in result) return error(result.error);
      const target = z
        .object({ url: z.url({ protocol: /^https$/ }) })
        .safeParse(result.data);
      if (!target.success) return error("INTERNAL");
      if (demoEnabled()) return openDemoArtifact(projectId, target.data.url);
      return new Response(null, {
        status: 307,
        headers: {
          ...headers,
          Location: target.data.url,
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    const target = match(request.method, action);
    if (!target) return error("NOT_FOUND");
    if (!sameOrigin(request)) return error("FORBIDDEN");
    const body = await readJson(request);
    const parsed = actions[target.command].safeParse(
      target.proposalId && body && typeof body === "object"
        ? { ...body, proposalId: target.proposalId }
        : body,
    );
    if (!parsed.success) return error("INVALID_INPUT");

    const isCreation = request.method === "POST";
    const supplied = request.headers.get("idempotency-key");
    const key = idempotencyKey.safeParse(supplied);
    if ((isCreation || supplied !== null) && !key.success)
      return error("INVALID_INPUT");
    const result = await portalCommand(
      projectId,
      target.command,
      parsed.data,
      target.command === "decision" ? null : (key.data ?? null),
    );
    return "error" in result
      ? error(result.error)
      : Response.json(result, { status: isCreation ? 201 : 200, headers });
  } catch {
    return error("INTERNAL");
  }
}
