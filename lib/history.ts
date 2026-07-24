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
