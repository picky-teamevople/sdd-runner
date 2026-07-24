"use client";

import { useState } from "react";
import { parseSSEStream } from "@/lib/sse-client";
import type { BuildEvent } from "@/types/pipeline";

export interface BuildRunnerProps {
  projectPath: string;
}

type BuildStatus = "idle" | "running" | "done" | "error";

const CONFIRM_MESSAGE =
  "이 작업은 사람의 승인 없이 이 컴퓨터에서 파일 생성/수정과 명령 실행(Bash 포함, 예: npm install)을 자동으로 진행합니다.\n계속하시겠습니까?";

export default function BuildRunner(props: BuildRunnerProps) {
  const { projectPath } = props;
  const [status, setStatus] = useState<BuildStatus>("idle");
  const [logs, setLogs] = useState<string[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleStart(): Promise<void> {
    if (status === "running") {
      return;
    }
    if (!window.confirm(CONFIRM_MESSAGE)) {
      return;
    }

    setStatus("running");
    setLogs([]);
    setSummary(null);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectPath }),
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(data?.error ?? "빌드 요청에 실패했습니다.");
      }

      let sawError: string | null = null;

      await parseSSEStream<BuildEvent>(response.body, (event) => {
        if (event.type === "build-log" && event.message) {
          setLogs((prev) => [...prev, event.message as string]);
        } else if (event.type === "build-done") {
          setSummary(event.summary ?? "");
        } else if (event.type === "build-error") {
          sawError = event.message ?? "빌드 중 오류가 발생했습니다.";
        }
      });

      if (sawError) {
        setErrorMessage(sawError);
        setStatus("error");
      } else {
        setStatus("done");
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "빌드 중 오류가 발생했습니다."
      );
      setStatus("error");
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-red-300 bg-red-50/40 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">
            빌드 시작 (자동 · 명령 실행 포함)
          </h3>
          <p className="text-xs text-gray-500">
            버튼 클릭 한 번으로 파일 생성/수정과 명령 실행이 사람의 추가 승인 없이 자동으로
            진행됩니다. 신뢰할 수 있는 내용에서만 사용하세요.
          </p>
        </div>
        <button
          type="button"
          onClick={handleStart}
          disabled={status === "running"}
          className="shrink-0 whitespace-nowrap rounded-md bg-red-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {status === "running" ? "빌드 중..." : "빌드 시작"}
        </button>
      </div>

      {logs.length > 0 ? (
        <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-gray-900 p-3 font-mono text-xs text-gray-100">
          {logs.map((log, index) => (
            <div key={index}>{log}</div>
          ))}
        </div>
      ) : null}

      {status === "done" && summary ? (
        <p className="whitespace-pre-wrap rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
          {summary}
        </p>
      ) : null}

      {status === "error" && errorMessage ? (
        <p className="text-xs text-red-600">오류: {errorMessage}</p>
      ) : null}
    </div>
  );
}
