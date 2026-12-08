import { projectSummary } from "../../contracts/domain";
import {
  enqueueJob,
  jobResult,
  type JobLease,
  type JobQueue,
} from "../../contracts/jobs";
import type { SiteAnalyzer } from "../../contracts/providers";
import { CrawlError, crawlLimits, withSignal } from "./network";

export type AnalysisWorkerDependencies = {
  loadProject(projectId: string, signal: AbortSignal): Promise<unknown>;
  analyzer: SiteAnalyzer;
  queue: Pick<JobQueue, "complete" | "fail">;
};

export async function runAnalysisJob(
  lease: JobLease,
  dependencies: AnalysisWorkerDependencies,
  signal: AbortSignal,
): Promise<"committed" | "lease_lost" | "failed"> {
  const input = enqueueJob.safeParse(lease.request);
  if (!input.success || input.data.payload.kind !== "analyze") {
    await dependencies.queue.fail(lease, {
      code: "INVALID_ANALYSIS_JOB",
      retryable: false,
    });
    return "failed";
  }

  const { projectId, payload } = input.data;
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(crawlLimits.milliseconds),
  ]);
  let result;
  try {
    const project = projectSummary.safeParse(
      await withSignal(deadline, () =>
        dependencies.loadProject(projectId, deadline),
      ),
    );
    if (
      project.success &&
      project.data.id === projectId &&
      project.data.sourceVersion === payload.sourceVersion
    ) {
      const source = project.data;
      const analysis = await withSignal(deadline, () =>
        dependencies.analyzer.analyze(source, { signal: deadline }),
      );
      result = jobResult.safeParse({ kind: "analyze", analysis });
    }
  } catch (error) {
    const code = error instanceof CrawlError ? error.code : "ANALYSIS_FAILED";
    await dependencies.queue.fail(lease, {
      code,
      retryable: ["ANALYSIS_FAILED", "FETCH_FAILED", "CRAWL_ABORTED"].includes(
        code,
      ),
    });
    return "failed";
  }

  if (!result) {
    await dependencies.queue.fail(lease, {
      code: "SOURCE_UNAVAILABLE",
      retryable: false,
    });
    return "failed";
  }
  if (!result.success || deadline.aborted) {
    await dependencies.queue.fail(lease, {
      code: deadline.aborted ? "CRAWL_ABORTED" : "INVALID_ANALYSIS_RESULT",
      retryable: deadline.aborted,
    });
    return "failed";
  }
  // Leave an uncertain completion to the queue owner for durable reconciliation.
  return dependencies.queue.complete(lease, result.data);
}
