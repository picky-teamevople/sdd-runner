"use client";

import { useEffect, useState } from "react";
import BuildRunner from "@/components/BuildRunner";
import type { StageName } from "@/types/pipeline";

export interface ScaffoldButtonProps {
  idea: string;
  stages: Record<StageName, string>;
  disabled: boolean;
  initialScaffoldPath?: string;
  onScaffolded?: (path: string) => void;
}

type ScaffoldStatus = "idle" | "loading" | "done" | "error";

export default function ScaffoldButton(props: ScaffoldButtonProps) {
  const { idea, stages, disabled, initialScaffoldPath, onScaffolded } = props;
  const [status, setStatus] = useState<ScaffoldStatus>("idle");
  const [resultPath, setResultPath] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 지금 보고 있는 실행(라이브든 히스토리든)이 바뀌거나, 페이지가 새로고침되어 히스토리에서
  // 다시 읽어온 경우에도, 이미 만들어둔 프로젝트 폴더 경로가 있으면 그대로 복원한다.
  useEffect(() => {
    if (initialScaffoldPath) {
      setResultPath(initialScaffoldPath);
      setStatus("done");
    } else {
      setResultPath(null);
      setStatus("idle");
    }
  }, [initialScaffoldPath]);

  async function handleClick(): Promise<void> {
    setStatus("loading");
    setErrorMessage(null);

    try {
      const response = await fetch("/api/scaffold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, stages }),
      });
      const data = (await response.json()) as { path?: string; error?: string };

      if (!response.ok || !data.path) {
        throw new Error(data.error ?? "폴더 생성에 실패했습니다.");
      }

      setResultPath(data.path);
      setStatus("done");
      onScaffolded?.(data.path);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "폴더 생성에 실패했습니다."
      );
      setStatus("error");
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-gray-300 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">
            실제 구현으로 이어가기
          </h3>
          <p className="text-xs text-gray-500">
            Plan/Design 산출물로 claudedocs/PRD.md + TECH_SPEC.md를 갖춘 프로젝트
            폴더를 만듭니다. 폴더가 만들어지면 아래에서 자동 빌드를 시작하거나,
            그 폴더를 직접 열고 Claude Code에서 /sdd-build를 실행해 승인하며
            진행할 수도 있습니다.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClick}
          disabled={disabled || status === "loading"}
          className="shrink-0 whitespace-nowrap rounded-md bg-gray-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-gray-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {status === "loading" ? "생성 중..." : "구현용 폴더 생성"}
        </button>
      </div>
      {status === "done" && resultPath ? (
        <p className="break-all rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
          생성됨: {resultPath}
          <br />이 폴더를 열고 터미널에서 <code>claude</code> 실행 후{" "}
          <code>/sdd-build</code>를 입력하세요.
        </p>
      ) : null}
      {status === "error" && errorMessage ? (
        <p className="text-xs text-red-600">오류: {errorMessage}</p>
      ) : null}

      {status === "done" && resultPath ? (
        <BuildRunner projectPath={resultPath} />
      ) : null}
    </div>
  );
}
