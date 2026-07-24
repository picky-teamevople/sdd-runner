import type { RunRecord } from "@/types/pipeline";

export const HISTORY_STORAGE_KEY = "sdd-runner:history";

export function getHistory(): RunRecord[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RunRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveRun(record: RunRecord): RunRecord[] {
  const updated = [record, ...getHistory()];
  window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function deleteRun(id: string): RunRecord[] {
  const updated = getHistory().filter((run) => run.id !== id);
  window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

// "구현용 폴더 생성"으로 만든 프로젝트 경로를 해당 실행 기록에 기록해둔다. 이렇게 해야
// 새로고침하거나 다른 실행을 봤다가 돌아와도, 그 기록을 다시 열었을 때 "빌드 시작" 버튼이
// 이미 만들어진 폴더를 그대로 가리킬 수 있다(브라우저 메모리에만 있으면 새로고침 시 사라짐).
export function updateRunScaffoldPath(
  id: string,
  scaffoldPath: string
): RunRecord[] {
  const updated = getHistory().map((run) =>
    run.id === id ? { ...run, scaffoldPath } : run
  );
  window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}
