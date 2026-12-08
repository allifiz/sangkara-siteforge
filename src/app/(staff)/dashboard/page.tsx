import { Projects } from "@/modules/dashboard/workspace";

export default async function Page({ searchParams }: PageProps<"/dashboard">) {
  const { signIn } = await searchParams;
  return <Projects signInFailed={signIn === "failed"} />;
}
