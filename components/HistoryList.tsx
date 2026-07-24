"use client";

import type { RunRecord } from "@/types/pipeline";

export interface HistoryListProps {
  runs: RunRecord[];
  selectedRunId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

export default function HistoryList(props: HistoryListProps) {
  const { runs, selectedRunId, onSelect, onDelete } = props;

  if (runs.length === 0) {
    return (
      <p className="text-sm text-gray-500">아직 실행 기록이 없습니다.</p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {runs.map((run) => {
        const isSelected = run.id === selectedRunId;

        return (
          <li key={run.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => onSelect(run.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(run.id);
                }
              }}
              className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                isSelected
                  ? "border-blue-500 bg-blue-50"
                  : "border-gray-200 bg-white hover:bg-gray-50"
              }`}
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-gray-800">
                  {run.idea}
                </span>
                <span className="text-xs text-gray-500">
                  {new Date(run.timestamp).toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(run.id);
                }}
                aria-label={`${run.idea} 기록 삭제`}
                className="shrink-0 rounded px-2 py-1 text-xs text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                삭제
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
