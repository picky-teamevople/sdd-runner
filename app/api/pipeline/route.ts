import { STAGE_ORDER, MODEL_ID, buildStagePrompt, buildSystemPrompt } from "@/lib/prompts";
import { runClaudeStage } from "@/lib/claude-cli";
import { encodeSSE } from "@/lib/sse-server";
import type { StageName } from "@/types/pipeline";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  let idea = "";

  try {
    const body = (await request.json()) as { idea?: unknown };
    if (typeof body.idea === "string") {
      idea = body.idea;
    }
  } catch {
    idea = "";
  }

  if (idea.trim() === "") {
    return Response.json({ error: "idea is required" }, { status: 400 });
  }

  return new Response(buildStageStream(idea), {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

function buildStageStream(idea: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const previousOutputs: Partial<Record<StageName, string>> = {};

      for (const stage of STAGE_ORDER) {
        controller.enqueue(
          encoder.encode(encodeSSE({ type: "stage-start", stage }))
        );

        let fullText = "";

        try {
          const prompt = buildStagePrompt(stage, idea, previousOutputs);
          const { fullText: stageText } = await runClaudeStage({
            prompt,
            systemPrompt: buildSystemPrompt(stage),
            model: MODEL_ID,
            cwd: process.cwd(),
            onTextDelta: (textDelta) => {
              fullText += textDelta;
              controller.enqueue(
                encoder.encode(
                  encodeSSE({ type: "stage-chunk", stage, textDelta })
                )
              );
            },
          });
          fullText = stageText;
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "알 수 없는 오류가 발생했습니다.";
          controller.enqueue(
            encoder.encode(encodeSSE({ type: "stage-error", stage, message }))
          );
          controller.close();
          return;
        }

        previousOutputs[stage] = fullText;
        controller.enqueue(
          encoder.encode(encodeSSE({ type: "stage-done", stage, fullText }))
        );
      }

      controller.close();
    },
  });
}
