import { mkdir, writeFile, cp } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { StageName } from "@/types/pipeline";

const PROJECTS_DIR = path.join(process.cwd(), "projects");
const CLAUDE_CONFIG_SOURCE = path.join(process.cwd(), ".claude");

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function timestampForPath(isoTimestamp: string): string {
  return isoTimestamp.replace(/:/g, "-");
}

export interface ScaffoldProjectParams {
  idea: string;
  stages: Record<StageName, string>;
}

// Plan/Design 산출물을 이 프로젝트와 동일한 SDD 폴더 구조(claudedocs/PRD.md,
// claudedocs/TECH_SPEC.md, src/)로 내보내고 .claude/(agents/commands/skills)를
// 그대로 복사해, 사용자가 그 폴더에서 바로 Claude Code를 열고 /sdd-build를
// 직접 승인하며 실행할 수 있게 한다. 코드 자체는 여기서 생성하지 않는다
// (실제 구현/실행은 항상 사람이 그 폴더에서 별도로 승인).
export async function scaffoldProjectFromRun(
  params: ScaffoldProjectParams
): Promise<string> {
  const { idea, stages } = params;
  const timestamp = new Date().toISOString();
  const dirName = `${timestampForPath(timestamp)}-${
    slugify(idea).slice(0, 40) || "project"
  }-${randomUUID().slice(0, 8)}`;
  const projectDir = path.join(PROJECTS_DIR, dirName);
  const claudedocsDir = path.join(projectDir, "claudedocs");

  await mkdir(claudedocsDir, { recursive: true });
  await mkdir(path.join(projectDir, "src"), { recursive: true });

  await writeFile(path.join(claudedocsDir, "PRD.md"), stages.plan || "", "utf8");
  await writeFile(
    path.join(claudedocsDir, "TECH_SPEC.md"),
    stages.design || "",
    "utf8"
  );
  if (stages.build) {
    await writeFile(
      path.join(claudedocsDir, "BUILD_NOTES.md"),
      stages.build,
      "utf8"
    );
  }
  if (stages.review) {
    await writeFile(
      path.join(claudedocsDir, "REVIEW_NOTES.md"),
      stages.review,
      "utf8"
    );
  }

  await cp(CLAUDE_CONFIG_SOURCE, path.join(projectDir, ".claude"), {
    recursive: true,
  });

  return projectDir;
}
