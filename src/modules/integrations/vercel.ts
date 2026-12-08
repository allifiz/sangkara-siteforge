import { z } from "zod";
import { publishedPreview } from "../../contracts/preview";
import { ProviderError, ProviderHttp, validated } from "./http";
import type { StaticFile } from "./static-artifact";

const deployment = z.object({
  id: z.string().min(1).optional(),
  uid: z.string().min(1).optional(),
  url: z.string().regex(/^[a-z0-9-]+\.vercel\.app$/i),
  readyState: z.enum([
    "QUEUED",
    "INITIALIZING",
    "BUILDING",
    "READY",
    "ERROR",
    "CANCELED",
    "BLOCKED",
  ]),
  meta: z.object({ siteforgeOperation: z.string() }),
  projectId: z.string(),
  target: z.null().optional(),
});

export interface DeploymentReservation {
  reserveDeployment(operation: string): Promise<boolean>;
}

const headers = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export class VercelPreviewDeployment {
  constructor(
    private readonly config: {
      projectId: string;
      projectName: string;
      teamId?: string;
    },
    private readonly http: ProviderHttp,
    private readonly reservations: DeploymentReservation,
  ) {}

  async deploy(operation: string, files: StaticFile[], signal: AbortSignal) {
    const { projectId, projectName, teamId } = this.config;
    const base = "https://api.vercel.com";
    const scope = new URLSearchParams(teamId ? { teamId } : {});
    const parse = (data: unknown) => {
      const value = validated(deployment, data);
      if (
        value.projectId !== projectId ||
        value.meta.siteforgeOperation !== operation
      ) {
        throw new ProviderError("OPERATION_CONFLICT", false);
      }
      return value;
    };
    const finish = (value: z.infer<typeof deployment>) => {
      if (
        value.readyState === "ERROR" ||
        value.readyState === "CANCELED" ||
        value.readyState === "BLOCKED"
      ) {
        throw new ProviderError("PROVIDER_REJECTED", false);
      }
      if (value.readyState !== "READY")
        throw new ProviderError("DEPLOYMENT_PENDING", true);
      return validated(publishedPreview, {
        deploymentId: value.id ?? value.uid,
        url: `https://${value.url}`,
      });
    };
    const reconcile = async () => {
      const query = new URLSearchParams(scope);
      query.set("projectId", projectId);
      query.set("meta-siteforgeOperation", operation);
      query.set("limit", "2");
      const result = validated(
        z.object({ deployments: z.array(z.unknown()).max(2) }),
        await this.http.json(`${base}/v6/deployments?${query}`, signal),
      );
      if (result.deployments.length > 1)
        throw new ProviderError("OPERATION_CONFLICT", false);
      return result.deployments.length ? parse(result.deployments[0]) : null;
    };

    const existing = await reconcile();
    if (existing) return finish(existing);

    const project = validated(
      z.object({ id: z.string(), name: z.string() }),
      await this.http.json(
        `${base}/v9/projects/${encodeURIComponent(projectId)}?${scope}`,
        signal,
      ),
    );
    if (project.id !== projectId || project.name !== projectName) {
      throw new ProviderError("OPERATION_CONFLICT", false);
    }
    signal.throwIfAborted();
    if (!(await this.reservations.reserveDeployment(operation))) {
      throw new ProviderError("DEPLOYMENT_PENDING", true);
    }

    signal.throwIfAborted();
    let created;
    try {
      created = parse(
        await this.http.json(`${base}/v13/deployments?${scope}`, signal, {
          method: "POST",
          body: JSON.stringify({
            name: projectName,
            project: projectId,
            meta: { siteforgeOperation: operation },
            projectSettings: {
              framework: null,
              buildCommand: null,
              installCommand: null,
            },
            files: [
              ...files.map(({ path, base64 }) => ({
                file: path,
                data: base64,
                encoding: "base64",
              })),
              {
                file: "vercel.json",
                data: JSON.stringify({
                  routes: [
                    { src: "/.*", headers, continue: true },
                    { handle: "filesystem" },
                  ],
                }),
                encoding: "utf-8",
              },
            ],
          }),
        }),
      );
    } catch (error) {
      if (signal.aborted) throw error;
      const recovered = await reconcile();
      if (recovered) return finish(recovered);
      if (error instanceof ProviderError && error.code === "PROVIDER_REJECTED")
        throw error;
      throw new ProviderError("DEPLOYMENT_PENDING", true);
    }
    return finish(created);
  }
}
