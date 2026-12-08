import { enqueueAnalysis } from "@/modules/crawler";
import { connectAnalysisEnqueue } from "@/modules/crawler/supabase";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return enqueueAnalysis(
    request,
    (await context.params).id,
    connectAnalysisEnqueue,
  );
}
