import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { z } from "zod";
import { assetAuthorization } from "../../../contracts/preview-access";
import type { GenerationAssetAccess } from "./context";

export async function boundedFile(
  path: string,
  limit: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new Error("Invalid sandbox input file");
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size)
      throw new Error("Sandbox input changed during read");
    return buffer.subarray(0, offset);
  } finally {
    await file.close();
  }
}

export function sandboxAssets(
  registry: string,
  directory: string,
): GenerationAssetAccess {
  return {
    async authorization(projectId, assetId, signal) {
      const records = z
        .array(assetAuthorization)
        .max(500)
        .parse(
          JSON.parse(
            (await boundedFile(registry, 256_000, signal)).toString("utf8"),
          ),
        );
      const matches = records.filter(
        (asset) => asset.projectId === projectId && asset.assetId === assetId,
      );
      return matches.length === 1 ? matches[0] : null;
    },
    async read(projectId, key, signal) {
      if (!key.startsWith(`assets/${projectId}/`)) return null;
      const root = await realpath(directory);
      const target = resolve(root, key);
      const actual = await realpath(target);
      if (
        !actual.startsWith(root + sep + `assets/${projectId}/`) ||
        actual !== target
      )
        return null;
      return boundedFile(actual, 5_000_000, signal);
    },
  };
}
