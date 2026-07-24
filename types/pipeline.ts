export type StageName = "plan" | "design" | "build" | "review";

export type StageStatus = "idle" | "running" | "done" | "error";

export interface StageState {
  status: StageStatus;
  text: string; // 누적된(현재까지 스트리밍된) 산출물 텍스트
  errorMessage?: string; // status === "error"일 때만 설정
}

export type PipelineState = Record<StageName, StageState>;

export interface RunRecord {
  id: string; // crypto.randomUUID()
  idea: string;
  timestamp: string; // ISO 8601
  stages: Record<StageName, string>; // 각 단계 완료 텍스트 (미완료/오류 시 "")
  failedStage?: StageName; // 오류로 중단된 경우에만 설정
}

// --- SSE 프로토콜 (서버 -> 클라이언트) ---
export type SSEEventType =
  | "stage-start"
  | "stage-chunk"
  | "stage-done"
  | "stage-error";

export interface SSEEvent {
  type: SSEEventType;
  stage: StageName;
  textDelta?: string; // type === "stage-chunk"
  fullText?: string; // type === "stage-done"
  message?: string; // type === "stage-error"
}
