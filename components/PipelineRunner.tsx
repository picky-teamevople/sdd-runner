"use client";

import { useEffect, useState } from "react";
import IdeaInputForm from "@/components/IdeaInputForm";
import StageCard from "@/components/StageCard";
import HistoryList from "@/components/HistoryList";
import ScaffoldButton from "@/components/ScaffoldButton";
import { STAGE_ORDER, STAGE_LABELS } from "@/lib/prompts";
import { parseSSEStream } from "@/lib/sse-client";
import {
  getHistory,
  saveRun,
  deleteRun,
  updateRunScaffoldPath,
} from "@/lib/history";
import type {
  PipelineState,
  RunRecord,
  SSEEvent,
  StageName,
} from "@/types/pipeline";

const EMPTY_INPUT_MESSAGE = "내용을 입력해주세요";
const DUPLICATE_RUN_MESSAGE =
  "이전 실행이 진행 중입니다. 완료 후 다시 시도해주세요.";
const GENERIC_ERROR_MESSAGE = "알 수 없는 오류가 발생했습니다.";

interface PipelineRunnerState {
  idea: string;
  isRunning: boolean;
  validationMessage: string | null;
  pipelineState: PipelineState;
  history: RunRecord[];
  viewingRunId: string | null;
}

function createIdlePipelineState(): PipelineState {
  return STAGE_ORDER.reduce((state, stage) => {
    state[stage] = { status: "idle", text: "" };
    return state;
  }, {} as PipelineState);
}

function createEmptyStageTexts(): Record<StageName, string> {
  return STAGE_ORDER.reduce((texts, stage) => {
    texts[stage] = "";
    return texts;
  }, {} as Record<StageName, string>);
}

export default function PipelineRunner() {
  const [idea, setIdea] = useState<PipelineRunnerState["idea"]>("");
  const [isRunning, setIsRunning] = useState<PipelineRunnerState["isRunning"]>(
    false
  );
  const [validationMessage, setValidationMessage] = useState<
    PipelineRunnerState["validationMessage"]
  >(null);
  const [pipelineState, setPipelineState] = useState<
    PipelineRunnerState["pipelineState"]
  >(createIdlePipelineState());
  const [history, setHistory] = useState<PipelineRunnerState["history"]>([]);
  const [viewingRunId, setViewingRunId] = useState<
    PipelineRunnerState["viewingRunId"]
  >(null);
  const [lastRunId, setLastRunId] = useState<string | null>(null);

  useEffect(() => {
    setHistory(getHistory());
  }, []);

  async function startRun(nextIdea: string): Promise<void> {
    const trimmedIdea = nextIdea.trim();

    if (trimmedIdea === "") {
      setValidationMessage(EMPTY_INPUT_MESSAGE);
      return;
    }

    if (isRunning) {
      setValidationMessage(DUPLICATE_RUN_MESSAGE);
      return;
    }

    setValidationMessage(null);
    setIsRunning(true);
    setIdea(trimmedIdea);
    setViewingRunId(null);
    setPipelineState(createIdlePipelineState());

    const stageTexts = createEmptyStageTexts();
    let failedStage: StageName | undefined;
    let activeStage: StageName = STAGE_ORDER[0];

    function handleSSEEvent(event: SSEEvent): void {
      switch (event.type) {
        case "stage-start": {
          activeStage = event.stage;
          setPipelineState((prev) => ({
            ...prev,
            [event.stage]: { status: "running", text: "" },
          }));
          break;
        }
        case "stage-chunk": {
          setPipelineState((prev) => ({
            ...prev,
            [event.stage]: {
              status: "running",
              text: prev[event.stage].text + (event.textDelta ?? ""),
            },
          }));
          break;
        }
        case "stage-done": {
          const fullText = event.fullText ?? "";
          stageTexts[event.stage] = fullText;
          setPipelineState((prev) => ({
            ...prev,
            [event.stage]: { status: "done", text: fullText },
          }));
          break;
        }
        case "stage-error": {
          failedStage = event.stage;
          const message = event.message ?? GENERIC_ERROR_MESSAGE;
          setPipelineState((prev) => ({
            ...prev,
            [event.stage]: {
              status: "error",
              text: prev[event.stage].text,
              errorMessage: message,
            },
          }));
          break;
        }
        default:
          break;
      }
    }

    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea: trimmedIdea }),
      });

      if (!response.ok || !response.body) {
        throw new Error("파이프라인 요청에 실패했습니다.");
      }

      await parseSSEStream<SSEEvent>(response.body, handleSSEEvent);
    } catch (error) {
      if (!failedStage) {
        failedStage = activeStage;
        const message =
          error instanceof Error ? error.message : GENERIC_ERROR_MESSAGE;
        setPipelineState((prev) => ({
          ...prev,
          [activeStage]: {
            status: "error",
            text: prev[activeStage].text,
            errorMessage: message,
          },
        }));
      }
    } finally {
      const record: RunRecord = {
        id: crypto.randomUUID(),
        idea: trimmedIdea,
        timestamp: new Date().toISOString(),
        stages: stageTexts,
        ...(failedStage ? { failedStage } : {}),
      };
      setHistory(saveRun(record));
      setLastRunId(record.id);
      setIsRunning(false);
    }
  }

  function handleScaffolded(path: string): void {
    if (!activeRunId) {
      return;
    }
    setHistory(updateRunScaffoldPath(activeRunId, path));
  }

  function handleHistorySelect(id: string): void {
    setViewingRunId(id);
  }

  function handleHistoryDelete(id: string): void {
    const updated = deleteRun(id);
    setHistory(updated);
    if (viewingRunId === id) {
      setViewingRunId(null);
    }
  }

  function handleReturnToLive(): void {
    setViewingRunId(null);
  }

  const viewingRun = viewingRunId
    ? history.find((run) => run.id === viewingRunId) ?? null
    : null;

  const activeIdea = viewingRun ? viewingRun.idea : idea;
  const activeStages: Record<StageName, string> = viewingRun
    ? viewingRun.stages
    : {
        plan: pipelineState.plan.text,
        design: pipelineState.design.text,
        build: pipelineState.build.text,
        review: pipelineState.review.text,
      };
  const canScaffold = Boolean(
    activeStages.plan.trim() && activeStages.design.trim()
  );

  // 방금 만든 라이브 실행이든, 히스토리에서 다시 연 과거 실행이든 관계없이 그 실행 기록에
  // 저장된 scaffoldPath를 찾는다 — 새로고침해도 이 값(localStorage 히스토리)은 남아있으므로
  // "구현용 폴더 생성"/"빌드 시작"이 사라지지 않는다.
  const activeRunId = viewingRun ? viewingRun.id : lastRunId;
  const activeScaffoldPath = activeRunId
    ? history.find((run) => run.id === activeRunId)?.scaffoldPath
    : undefined;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
      <div className="flex flex-col gap-4">
        <IdeaInputForm
          disabled={isRunning}
          validationMessage={validationMessage}
          onSubmit={startRun}
        />

        {viewingRun ? (
          <div className="flex items-center justify-between rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700">
            <span className="truncate">기록 보기: {viewingRun.idea}</span>
            <button
              type="button"
              onClick={handleReturnToLive}
              className="shrink-0 font-medium underline"
            >
              새 실행으로 돌아가기
            </button>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {STAGE_ORDER.map((stage) => {
            if (viewingRun) {
              const text = viewingRun.stages[stage] ?? "";
              return (
                <StageCard
                  key={stage}
                  stage={stage}
                  label={STAGE_LABELS[stage]}
                  status="done"
                  text={text}
                  readOnly
                  idea={viewingRun.idea}
                />
              );
            }

            const stageState = pipelineState[stage];
            return (
              <StageCard
                key={stage}
                stage={stage}
                label={STAGE_LABELS[stage]}
                status={stageState.status}
                text={stageState.text}
                errorMessage={stageState.errorMessage}
                idea={idea}
              />
            );
          })}
        </div>

        <ScaffoldButton
          idea={activeIdea}
          stages={activeStages}
          disabled={!canScaffold}
          initialScaffoldPath={activeScaffoldPath}
          onScaffolded={handleScaffolded}
        />
      </div>

      <aside className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-gray-800">
          실행 히스토리
        </h2>
        <HistoryList
          runs={history}
          selectedRunId={viewingRunId}
          onSelect={handleHistorySelect}
          onDelete={handleHistoryDelete}
        />
      </aside>
    </div>
  );
}
