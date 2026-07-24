import { scaffoldProjectFromRun } from "@/lib/scaffold-project";
import type { StageName } from "@/types/pipeline";

export const runtime = "nodejs";

interface ScaffoldRequestBody {
  idea?: unknown;
  stages?: Partial<Record<StageName, unknown>>;
}

export async function POST(request: Request): Promise<Response> {
  let body: ScaffoldRequestBody;

  try {
    body = (await request.json()) as ScaffoldRequestBody;
  } catch {
    return Response.json({ error: "요청 본문이 올바르지 않습니다." }, { status: 400 });
  }

  const idea = typeof body.idea === "string" ? body.idea : "";
  const plan = typeof body.stages?.plan === "string" ? body.stages.plan : "";
  const design = typeof body.stages?.design === "string" ? body.stages.design : "";
  const build = typeof body.stages?.build === "string" ? body.stages.build : "";
  const review = typeof body.stages?.review === "string" ? body.stages.review : "";

  if (idea.trim() === "" || plan.trim() === "" || design.trim() === "") {
    return Response.json(
      { error: "idea, Plan 산출물, Design 산출물이 모두 필요합니다." },
      { status: 400 }
    );
  }

  try {
    const projectDir = await scaffoldProjectFromRun({
      idea,
      stages: { plan, design, build, review },
    });
    return Response.json({ path: projectDir });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "폴더 생성에 실패했습니다.";
    return Response.json({ error: message }, { status: 500 });
  }
}
