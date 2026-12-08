import Link from "next/link";
import { notFound } from "next/navigation";
import { getEnv } from "@/server/env";
import { demoProject } from "@/modules/portal/fixtures";
import { ConceptArt } from "@/modules/portal/visuals";

export default async function DemoPreview({
  params,
}: {
  params: Promise<{ concept: string }>;
}) {
  if (getEnv().mode !== "mock") notFound();
  const { concept } = await params;
  const index = demoProject.concepts.findIndex(({ previewUrl }) =>
    previewUrl.endsWith("/" + concept),
  );
  if (index < 0) notFound();
  const item = demoProject.concepts[index];
  return (
    <main className="portal-preview">
      <Link href="/portal/demo">← Back to project</Link>
      <h1>{item.name}</h1>
      <p>{item.direction}</p>
      <ConceptArt index={index} />
    </main>
  );
}
