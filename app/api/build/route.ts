import { access, realpath } from "node:fs/promises";
import path from "node:path";
import {
  MODEL_ID,
  buildImplementationPrompt,
  buildImplementationSystemPrompt,
} from "@/lib/prompts";
import { runClaudeBuild } from "@/lib/claude-cli";
import { encodeSSE } from "@/lib/sse-server";
import type { BuildEvent } from "@/types/pipeline";

export const runtime = "nodejs";

const PROJECTS_ROOT = path.resolve(process.cwd(), "projects");

async function isScaffoldedProject(projectDir: string): Promise<boolean> {
  try {
    await access(path.join(projectDir, "claudedocs", "PRD.md"));
    await access(path.join(projectDir, "claudedocs", "TECH_SPEC.md"));
    return true;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  let body: { projectPath?: unknown };

  try {
    body = (await request.json()) as { projectPath?: unknown };
  } catch {
    return Response.json({ error: "요청 본문이 올바르지 않습니다." }, { status: 400 });
  }

  const projectPath = typeof body.projectPath === "string" ? body.projectPath : "";
  if (projectPath.trim() === "") {
    return Response.json({ error: "projectPath가 필요합니다." }, { status: 400 });
  }

  const resolvedPath = path.resolve(projectPath);

  // 안전장치: 이 도구가 직접 생성한 projects/ 하위 폴더에서만, 그것도 claudedocs/PRD.md +
  // TECH_SPEC.md가 실제로 존재할 때만 도구(Bash 포함) 자동 실행을 허용한다. 임의 경로에서
  // 사람 승인 없이 명령이 실행되는 것을 막기 위함이다. path.resolve만으로는 순수 문자열
  // 비교라서 projects/ 아래에 심볼릭 링크가 심어져 밖으로 빠져나가는 경우를 못 잡으므로,
  // realpath로 실제 물리 경로까지 확인한다.
  let realProjectPath: string;
  let realProjectsRoot: string;
  try {
    [realProjectPath, realProjectsRoot] = await Promise.all([
      realpath(resolvedPath),
      realpath(PROJECTS_ROOT),
    ]);
  } catch {
    return Response.json({ error: "존재하지 않는 경로입니다." }, { status: 400 });
  }

  if (
    realProjectPath !== realProjectsRoot &&
    !realProjectPath.startsWith(realProjectsRoot + path.sep)
  ) {
    return Response.json(
      { error: "projects/ 하위 폴더만 허용됩니다." },
      { status: 400 }
    );
  }

  if (!(await isScaffoldedProject(realProjectPath))) {
    return Response.json(
      { error: "claudedocs/PRD.md, TECH_SPEC.md가 없는 폴더입니다." },
      { status: 400 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(
        encoder.encode(encodeSSE<BuildEvent>({ type: "build-start" }))
      );

      try {
        const { summary } = await runClaudeBuild({
          prompt: buildImplementationPrompt(),
          systemPrompt: buildImplementationSystemPrompt(),
          model: MODEL_ID,
          cwd: realProjectPath,
          onLog: (message) => {
            controller.enqueue(
              encoder.encode(encodeSSE<BuildEvent>({ type: "build-log", message }))
            );
          },
        });
        controller.enqueue(
          encoder.encode(encodeSSE<BuildEvent>({ type: "build-done", summary }))
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "빌드 중 오류가 발생했습니다.";
        controller.enqueue(
          encoder.encode(encodeSSE<BuildEvent>({ type: "build-error", message }))
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
