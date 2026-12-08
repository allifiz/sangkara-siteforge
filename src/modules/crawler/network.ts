import { lookup } from "node:dns/promises";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [base, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(base, bits, "ipv4");

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [base, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(base, bits, "ipv6");

type ErrorCode =
  | "DESTINATION_DENIED"
  | "CRAWL_LIMIT"
  | "UNSUPPORTED_RESPONSE"
  | "FETCH_FAILED"
  | "CRAWL_ABORTED";
export class CrawlError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

export function webDestination(input: string, base?: URL): URL {
  const url = URL.parse(input, base);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid|example|onion)\.?$/i.test(
      url.hostname,
    )
  )
    throw new CrawlError("DESTINATION_DENIED");
  url.hash = "";
  if (url.href.length > 2048) throw new CrawlError("DESTINATION_DENIED");
  return url;
}

type TransportResponse = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  close(): void;
};
export type CrawlNetwork = {
  resolve(hostname: string): Promise<readonly string[]>;
  request(
    url: URL,
    address: string,
    signal: AbortSignal,
  ): Promise<TransportResponse>;
};

export const nodeNetwork: CrawlNetwork = {
  async resolve(hostname) {
    return (await lookup(hostname, { all: true })).map(
      ({ address }) => address,
    );
  },
  request(url, address, signal) {
    return new Promise((resolve, reject) => {
      const request = (url.protocol === "https:" ? https : http)(
        url,
        {
          agent: false,
          rejectUnauthorized: true,
          family: isIP(address),
          lookup: (_hostname, _options, callback) =>
            callback(null, address, isIP(address)),
          signal,
          headers: {
            accept: "text/html, application/xhtml+xml",
            "accept-encoding": "identity",
            "user-agent": "Sangkara-SiteForge/1.0",
          },
        },
        (response) =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: response,
            close: () => response.destroy(),
          }),
      );
      request.on("error", reject);
      request.end();
    });
  },
};

export const crawlLimits = {
  pages: 4,
  redirects: 3,
  bytes: 512 * 1024,
  milliseconds: 12000,
} as const;

// DNS lookup is not cancellable, but its result must never start a request after abort.
export async function withSignal<T>(
  signal: AbortSignal,
  operation: () => Promise<T>,
): Promise<T> {
  if (signal.aborted) throw new CrawlError("CRAWL_ABORTED");
  let onAbort: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    onAbort = () => reject(new CrawlError("CRAWL_ABORTED"));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([stopped, operation()]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export async function fetchHtml(
  start: URL,
  network: CrawlNetwork,
  signal: AbortSignal,
  origin?: string,
): Promise<{ url: URL; html: string }> {
  try {
    let url = start;
    for (let hop = 0; ; hop++) {
      if (origin && url.origin !== origin)
        throw new CrawlError("DESTINATION_DENIED");
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const addresses = isIP(host)
        ? [host]
        : await withSignal(signal, () => network.resolve(host));
      if (
        !addresses.length ||
        addresses.some((address) => {
          const version = isIP(address);
          if (version === 4) return blocked.check(address, "ipv4");
          return (
            version !== 6 ||
            address.includes("%") ||
            !globalV6.check(address, "ipv6") ||
            blocked.check(address, "ipv6")
          );
        })
      )
        throw new CrawlError("DESTINATION_DENIED");

      const response = await withSignal(signal, async () => {
        const result = await network.request(url, addresses[0], signal);
        if (signal.aborted) result.close();
        return result;
      });
      try {
        const { status, headers } = response;
        if ([301, 302, 303, 307, 308].includes(status)) {
          if (hop >= crawlLimits.redirects) throw new CrawlError("CRAWL_LIMIT");
          if (typeof headers.location !== "string")
            throw new CrawlError("UNSUPPORTED_RESPONSE");
          url = webDestination(headers.location, url);
          continue;
        }
        if (status < 200 || status >= 300) throw new CrawlError("FETCH_FAILED");
        if (
          typeof headers["content-type"] !== "string" ||
          !/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(
            headers["content-type"],
          ) ||
          (headers["content-encoding"] &&
            headers["content-encoding"] !== "identity")
        ) {
          throw new CrawlError("UNSUPPORTED_RESPONSE");
        }
        if (Number(headers["content-length"]) > crawlLimits.bytes)
          throw new CrawlError("CRAWL_LIMIT");

        return await withSignal(signal, async () => {
          const charset =
            /charset\s*=\s*["']?([\w-]+)/i.exec(
              String(headers["content-type"]),
            )?.[1] ?? "utf-8";
          let decoder: TextDecoder;
          try {
            decoder = new TextDecoder(charset);
          } catch {
            throw new CrawlError("UNSUPPORTED_RESPONSE");
          }
          let bytes = 0;
          let html = "";
          for await (const chunk of response.body) {
            bytes += chunk.byteLength;
            if (bytes > crawlLimits.bytes) throw new CrawlError("CRAWL_LIMIT");
            html += decoder.decode(chunk, { stream: true });
          }
          return { url, html: html + decoder.decode() };
        });
      } finally {
        response.close();
      }
    }
  } catch (error) {
    if (signal.aborted) throw new CrawlError("CRAWL_ABORTED");
    if (error instanceof CrawlError) throw error;
    throw new CrawlError("FETCH_FAILED");
  }
}
