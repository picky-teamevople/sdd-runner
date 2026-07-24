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
  scaffoldPath?: string; // "구현용 폴더 생성"으로 만들어진 프로젝트 경로(있으면)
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

// --- 빌드(구현) 실행 이벤트 프로토콜 (서버 -> 클라이언트) ---
// 도구(Write/Edit/Bash 등) 사용을 사람이 읽을 수 있는 로그 줄로 변환해 전달한다.
export type BuildEventType = "build-start" | "build-log" | "build-done" | "build-error";

export interface BuildEvent {
  type: BuildEventType;
  message?: string; // type === "build-log" | "build-error"
  summary?: string; // type === "build-done"
}
