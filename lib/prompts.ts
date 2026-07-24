import type { StageName } from "@/types/pipeline";

export const STAGE_ORDER: StageName[] = ["plan", "design", "build", "review"];

export const STAGE_LABELS: Record<StageName, string> = {
  plan: "Plan",
  design: "Design",
  build: "Build",
  review: "Review",
};

// Claude Code CLI의 --model 옵션 값. "sonnet"/"opus"/"haiku" 같은 별칭이나
// 전체 모델명을 그대로 받는다 (Vercel AI Gateway 모델 슬러그가 아님에 주의).
export const MODEL_ID = process.env.SDD_RUNNER_MODEL ?? "sonnet";

const STAGE_SYSTEM_PROMPTS: Record<StageName, string> = {
  plan:
    "당신은 10년 경력의 프로덕트 매니저입니다. SDD(Spec-Driven Development) 파이프라인의 " +
    "'Plan' 단계를 수행합니다. 사용자의 아이디어를 바탕으로 목표, 핵심 기능 요구사항, 사용자 " +
    "스토리, 성공 지표를 포함한 기획 문서를 마크다운 형식으로 작성하세요. 되묻는 질문 없이 " +
    "바로 문서 내용만 출력하세요.",
  design:
    "당신은 10년 경력의 시스템 아키텍트입니다. SDD 파이프라인의 'Design' 단계를 수행합니다. " +
    "주어진 Plan 산출물을 바탕으로 기술 스택 선정, 아키텍처 개요, 주요 컴포넌트/모듈 구조, " +
    "데이터 모델을 포함한 기술 설계 문서를 마크다운 형식으로 작성하세요. 되묻는 질문 없이 " +
    "바로 문서 내용만 출력하세요.",
  build:
    "당신은 8년 경력의 시니어 풀스택 개발자입니다. SDD 파이프라인의 'Build' 단계를 수행합니다. " +
    "주어진 Plan/Design 산출물을 바탕으로 실제 구현 순서, 핵심 로직 설명, 구현 시 고려사항을 " +
    "정리한 구현 설명 문서를 마크다운 형식으로 작성하세요. 되묻는 질문 없이 바로 문서 내용만 " +
    "출력하세요.",
  review:
    "당신은 7년 경력의 QA 엔지니어입니다. SDD 파이프라인의 'Review' 단계를 수행합니다. 주어진 " +
    "Plan/Design/Build 산출물을 바탕으로 요구사항 충족 여부 점검, 잠재적 리스크, 개선 제안을 " +
    "정리한 리뷰 문서를 마크다운 형식으로 작성하세요. 되묻는 질문 없이 바로 문서 내용만 " +
    "출력하세요.",
};

export function buildSystemPrompt(stage: StageName): string {
  return STAGE_SYSTEM_PROMPTS[stage];
}

export function buildStagePrompt(
  stage: StageName,
  idea: string,
  previousOutputs: Partial<Record<StageName, string>>
): string {
  const contextSections = STAGE_ORDER.filter(
    (previousStage) => previousStage !== stage && previousOutputs[previousStage]
  )
    .map(
      (previousStage) =>
        `## ${STAGE_LABELS[previousStage]} 산출물\n${previousOutputs[previousStage]}`
    )
    .join("\n\n");

  return [
    `사용자 아이디어: "${idea}"`,
    contextSections
      ? `다음은 이전 단계까지의 산출물이다:\n\n${contextSections}`
      : "",
    `이제 "${STAGE_LABELS[stage]}" 단계의 산출물을 작성하라.`,
  ]
    .filter((section) => section.length > 0)
    .join("\n\n");
}
