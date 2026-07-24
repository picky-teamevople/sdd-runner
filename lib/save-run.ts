import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { STAGE_ORDER, STAGE_LABELS } from "@/lib/prompts";
import type { StageName } from "@/types/pipeline";

const RUNS_DIR = path.join(process.cwd(), "runs");

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// 파일/디렉터리명에 콜론을 쓸 수 없는 파일시스템(Windows 등)을 고려해 치환한다.
function timestampForPath(isoTimestamp: string): string {
  return isoTimestamp.replace(/:/g, "-");
}

export interface SaveRunParams {
  idea: string;
  timestamp: string; // ISO 8601
  stages: Record<StageName, string>;
  failedStage?: StageName;
}

// 파이프라인 실행이 끝날 때마다(성공/실패 무관) 각 단계 산출물을 서버 디스크에 파일로 남긴다.
// runs/<타임스탬프>-<아이디어 슬러그>/{plan,design,build,review}.md + run.json(메타데이터).
export async function saveRunToDisk(params: SaveRunParams): Promise<string> {
  const { idea, timestamp, stages, failedStage } = params;

  // 같은 밀리초에 시작되거나 같은 아이디어로 두 번 실행되는 경우(더블클릭, 다중 탭 등)
  // 디렉터리명이 겹쳐 서로 다른 실행 결과가 뒤섞이지 않도록 짧은 랜덤 suffix를 붙인다.
  const dirName = `${timestampForPath(timestamp)}-${
    slugify(idea).slice(0, 40) || "run"
  }-${randomUUID().slice(0, 8)}`;
  const runDir = path.join(RUNS_DIR, dirName);

  await mkdir(runDir, { recursive: true });

  await Promise.all(
    STAGE_ORDER.map((stage) =>
      writeFile(path.join(runDir, `${stage}.md`), stages[stage] ?? "", "utf8")
    )
  );

  const meta = {
    idea,
    timestamp,
    failedStage: failedStage ?? null,
    stages: STAGE_ORDER.reduce<Record<string, { label: string; length: number }>>(
      (acc, stage) => {
        acc[stage] = {
          label: STAGE_LABELS[stage],
          length: (stages[stage] ?? "").length,
        };
        return acc;
      },
      {}
    ),
  };
  await writeFile(
    path.join(runDir, "run.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );

  return runDir;
}
