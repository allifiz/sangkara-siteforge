import type { LeadSource, ModelProvider } from "../../contracts/providers";
import { label, webUrl } from "../../contracts/primitives";
import { z } from "zod";
import { httpsBase, ProviderError, ProviderHttp, validated } from "./http";

const completion = z.object({
  choices: z.tuple([
    z.object({
      finish_reason: z.literal("stop"),
      message: z.object({ content: z.string().min(1) }),
    }),
  ]),
});

export class NineRouter implements ModelProvider {
  private readonly url: string;
  constructor(
    base: string,
    private readonly model: string,
    private readonly http: ProviderHttp,
  ) {
    this.url = `${httpsBase(base)}/chat/completions`;
  }

  async complete(input: Parameters<ModelProvider["complete"]>[0]) {
    const response = validated(
      completion,
      await this.http.json(this.url, input.signal, {
        method: "POST",
        body: JSON.stringify({
          model: this.model,
          n: 1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.untrustedContext },
          ],
        }),
      }),
    );
    try {
      return validated(
        z.record(z.string(), z.unknown()),
        JSON.parse(response.choices[0].message.content),
      );
    } catch {
      throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
    }
  }
}

const lead = z.object({
  name: label,
  website: webUrl
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password;
    })
    .optional(),
});

export class LeadFlow implements LeadSource {
  private readonly url: string;
  constructor(
    base: string,
    private readonly http: ProviderHttp,
  ) {
    this.url = `${httpsBase(base)}/leads`;
  }

  async get(reference: string, signal: AbortSignal) {
    const key = z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,200}$/)
      .parse(reference);
    try {
      return validated(
        lead,
        await this.http.json(`${this.url}/${key}`, signal),
      );
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404) return null;
      throw error;
    }
  }
}

export class MockModelProvider implements ModelProvider {
  constructor(private readonly fixture: unknown = {}) {}

  async complete({ signal }: Parameters<ModelProvider["complete"]>[0]) {
    signal.throwIfAborted();
    return structuredClone(this.fixture);
  }
}

export class MockLeadSource implements LeadSource {
  constructor(
    private readonly fixtures: ReadonlyMap<
      string,
      z.infer<typeof lead>
    > = new Map(),
  ) {}

  async get(reference: string, signal: AbortSignal) {
    signal.throwIfAborted();
    return structuredClone(this.fixtures.get(reference) ?? null);
  }
}
