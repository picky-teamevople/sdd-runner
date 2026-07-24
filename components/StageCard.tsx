"use client";

import { useState } from "react";
import { copyToClipboard } from "@/lib/clipboard";
import { downloadMarkdown } from "@/lib/download";
import type { StageName, StageStatus } from "@/types/pipeline";

export interface StageCardProps {
  stage: StageName;
  label: string;
  status: StageStatus;
  text: string;
  errorMessage?: string;
  readOnly?: boolean;
  idea: string;
}

const STATUS_BADGE: Record<StageStatus, { label: string; className: string }> = {
  idle: { label: "대기", className: "bg-gray-100 text-gray-500" },
  running: { label: "진행 중", className: "bg-blue-100 text-blue-700" },
  done: { label: "완료", className: "bg-green-100 text-green-700" },
  error: { label: "오류", className: "bg-red-100 text-red-700" },
};

const COPIED_LABEL_DURATION_MS = 2000;

export default function StageCard(props: StageCardProps) {
  const { stage, label, status, text, errorMessage, readOnly, idea } = props;
  const [copied, setCopied] = useState(false);

  const isEmptyOutput = status === "done" && text.trim() === "";
  const buttonsDisabled = status !== "done" || text.trim() === "";

  async function handleCopyClick(): Promise<void> {
    const success = await copyToClipboard(text);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_LABEL_DURATION_MS);
    }
  }

  function handleDownloadClick(): void {
    downloadMarkdown(stage, idea, text);
  }

  return (
    <section
      className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
      aria-label={`${label} 단계`}
    >
      <header className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-800">
          {label}
          {readOnly ? (
            <span className="ml-2 text-xs font-normal text-gray-400">(기록)</span>
          ) : null}
        </h3>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[status].className}`}
        >
          {STATUS_BADGE[status].label}
        </span>
      </header>

      <div className="max-h-64 min-h-24 overflow-y-auto whitespace-pre-wrap rounded-md bg-gray-50 p-3 text-sm text-gray-700">
        {status === "error" ? (
          <p className="text-sm text-red-600">
            오류: {errorMessage ?? "알 수 없는 오류가 발생했습니다."}
          </p>
        ) : isEmptyOutput ? (
          <p className="text-gray-400">산출물 없음</p>
        ) : text ? (
          text
        ) : (
          <span className="text-gray-400">대기 중...</span>
        )}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleCopyClick}
          disabled={buttonsDisabled}
          aria-label={`${label} 산출물 복사`}
          className="rounded-md border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        >
          {copied ? "복사됨" : "복사"}
        </button>
        <button
          type="button"
          onClick={handleDownloadClick}
          disabled={buttonsDisabled}
          aria-label={`${label} 산출물 다운로드`}
          className="rounded-md border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        >
          다운로드
        </button>
      </div>
    </section>
  );
}
