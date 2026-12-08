import "server-only";
import { GitHubPreviewArchive } from "./github";
import { ProviderHttp } from "./http";
import { MockPreviewPublisher, StaticPreviewPublisher } from "./publisher";
import {
  LeadFlow,
  MockLeadSource,
  MockModelProvider,
  NineRouter,
} from "./read-providers";
import type { ArtifactReader } from "./static-artifact";
import { VercelPreviewDeployment, type DeploymentReservation } from "./vercel";

export function createReadProviders(modelFixture?: unknown) {
  const {
    SITEFORGE_9ROUTER_BASE: modelBase,
    SITEFORGE_9ROUTER_KEY: modelKey,
    SITEFORGE_9ROUTER_MODEL: model,
    SITEFORGE_LEADFLOW_BASE: leadBase,
    SITEFORGE_LEADFLOW_KEY: leadKey,
  } = process.env;

  return {
    model:
      modelBase && modelKey && model
        ? new NineRouter(modelBase, model, new ProviderHttp(modelKey))
        : new MockModelProvider(modelFixture),
    leads:
      leadBase && leadKey
        ? new LeadFlow(leadBase, new ProviderHttp(leadKey))
        : new MockLeadSource(),
  };
}

export function createPreviewPublisher(
  read: ArtifactReader,
  reservations: DeploymentReservation,
  options: { allowExternalPublication?: boolean } = {},
) {
  const {
    SITEFORGE_PREVIEW_GITHUB_REPOSITORY: repo,
    SITEFORGE_PREVIEW_GITHUB_TOKEN: githubKey,
    SITEFORGE_PREVIEW_VERCEL_PROJECT_ID: projectId,
    SITEFORGE_PREVIEW_VERCEL_PROJECT_NAME: projectName,
    SITEFORGE_PREVIEW_VERCEL_TOKEN: vercelKey,
    SITEFORGE_PREVIEW_VERCEL_TEAM_ID: teamId,
  } = process.env;
  if (
    !options.allowExternalPublication ||
    !repo ||
    !githubKey ||
    !projectId ||
    !projectName ||
    !vercelKey
  ) {
    return new MockPreviewPublisher();
  }
  return new StaticPreviewPublisher(
    read,
    new GitHubPreviewArchive(repo, new ProviderHttp(githubKey)),
    new VercelPreviewDeployment(
      { projectId, projectName, teamId },
      new ProviderHttp(vercelKey),
      reservations,
    ),
  );
}
