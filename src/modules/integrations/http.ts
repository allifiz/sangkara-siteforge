import { z } from "zod";

export class ProviderError extends Error {
  constructor(
    readonly code:
      | "PROVIDER_TIMEOUT"
      | "PROVIDER_UNAVAILABLE"
      | "PROVIDER_REJECTED"
      | "INVALID_PROVIDER_RESPONSE"
      | "OPERATION_CONFLICT"
      | "DEPLOYMENT_PENDING"
      | "INVALID_ARTIFACT",
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(code);
  }
}

export function validated<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
  return result.data;
}

export function httpsBase(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Expected an HTTPS provider base URL");
  }
  return url.href.replace(/\/$/, "");
}

export class ProviderHttp {
  constructor(
    private readonly token: string,
    private readonly transport: typeof fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  async json(
    url: string,
    signal: AbortSignal,
    init: RequestInit = {},
  ): Promise<unknown> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const combined = AbortSignal.any([signal, deadline]);
    try {
      const response = await this.transport(url, {
        ...init,
        redirect: "error",
        cache: "no-store",
        signal: combined,
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: "application/json",
          "content-type": "application/json",
        },
      });
      if (!response.ok) {
        await response.body?.cancel();
        const retryable =
          response.status === 408 ||
          response.status === 429 ||
          response.status >= 500;
        throw new ProviderError(
          retryable ? "PROVIDER_UNAVAILABLE" : "PROVIDER_REJECTED",
          retryable,
          response.status,
        );
      }
      const reader = response.body?.getReader();
      if (!reader) throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 2_000_000) {
          await reader.cancel();
          throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
        }
        chunks.push(chunk.value);
      }
      try {
        return JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
      }
    } catch (error) {
      if (combined.aborted) throw new ProviderError("PROVIDER_TIMEOUT", true);
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("PROVIDER_UNAVAILABLE", true);
    }
  }
}
