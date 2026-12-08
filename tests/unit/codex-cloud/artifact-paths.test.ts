import {
  lstat,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let fixture: string;
let artifact: string;

beforeEach(async () => {
  fixture = await mkdtemp(join(tmpdir(), "siteforge-artifact-qa-"));
  artifact = join(fixture, "artifact");
  await mkdir(join(artifact, "assets"), { recursive: true });
  await writeFile(join(fixture, "outside.txt"), "fixture outside the artifact");
  await writeFile(
    join(artifact, "index.html"),
    "<!doctype html><title>Fixture</title>",
  );
  await writeFile(
    join(artifact, "assets", "site.css"),
    "body { color: navy; }",
  );
  await writeFile(
    join(artifact, "assets", "site.js"),
    "console.info('fixture');",
  );
});

afterEach(async () => {
  await rm(fixture, { recursive: true, force: true });
});

// QA oracle for this immutable fixture. An eventual production validator needs
// an independent tree walk and protection against filesystem races.
async function admittedFixtureFile(path: string) {
  const segments = path.split("/");
  if (!segments.every((part) => /^[a-z0-9][a-z0-9_.-]*$/i.test(part)))
    return false;
  if (!/\.(html|css)$/.test(path)) return false;

  let current = artifact;
  try {
    for (const [index, segment] of segments.entries()) {
      current = join(current, segment);
      const stat = await lstat(current);
      if (index === segments.length - 1) return stat.isFile();
      if (!stat.isDirectory()) return false;
    }
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

it("admits script-free fixture files and withholds JavaScript and missing files", async () => {
  await expect(admittedFixtureFile("index.html")).resolves.toBe(true);
  await expect(admittedFixtureFile("assets/site.css")).resolves.toBe(true);
  await expect(admittedFixtureFile("assets/site.js")).resolves.toBe(false);
  await expect(admittedFixtureFile("missing.html")).resolves.toBe(false);
});

it.each([
  "../outside.txt",
  "assets/../index.html",
  "/index.html",
  "assets//site.css",
  "assets\\site.css",
])("withholds ambiguous or non-relative artifact paths %j", async (path) => {
  await expect(admittedFixtureFile(path)).resolves.toBe(false);
});

it("withholds symbolic links as either a file or a directory", async () => {
  await symlink(join(fixture, "outside.txt"), join(artifact, "linked.html"));
  await writeFile(join(fixture, "index.html"), "<!doctype html>");
  await symlink(fixture, join(artifact, "linked-directory"));
  await expect(admittedFixtureFile("linked.html")).resolves.toBe(false);
  await expect(
    admittedFixtureFile("linked-directory/index.html"),
  ).resolves.toBe(false);
});
