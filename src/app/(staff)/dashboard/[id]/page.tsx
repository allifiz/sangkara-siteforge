import { ProjectDetail } from "@/modules/dashboard/workspace";

export default async function Page({
  params,
  searchParams,
}: PageProps<"/dashboard/[id]">) {
  const { id } = await params;
  const { created } = await searchParams;
  return <ProjectDetail key={id} id={id} created={created === "1"} />;
}
