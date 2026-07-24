# TECH_SPEC: SDD Runner

> PRD 참조: claudedocs/PRD.md

## 0. 설계 개요

PRD의 핵심 요구사항은 "자연어 한 줄 입력 → Plan/Design/Build/Review 4단계가 실시간 스트리밍으로 순차 진행 → 완료된 산출물 복사/다운로드 → 세션 히스토리 조회"이다.

서버는 사용자 데이터베이스(DB)를 두지 않는다는 PRD 제약(4장)에 따라, 서버 측은 LLM 호출을 실시간 스트림으로 클라이언트에 중계하면서 각 실행 결과를 `runs/` 디렉터리에 파일로도 자동 백업하는 **경량 stateless 서버**로 동작한다(DB/세션 상태는 없음). 브라우저 쪽 히스토리는 `localStorage`에만 존재하며, 서버 쪽 파일 백업(`lib/save-run.ts`)과는 독립적인 별개의 저장소다.

> **아키텍처 변경 (v2)**: 최초 설계는 Vercel AI Gateway API 키로 LLM을 직접 호출했으나, PRD 4장의 결정에 따라 **로컬에 로그인된 Claude Code CLI(OAuth/구독 세션)를 서버가 subprocess로 실행**하는 방식으로 전환했다. API 키/카드 등록 없이 이 컴퓨터의 Claude 구독 인증을 그대로 재사용하는 대신, 이 방식은 로컬 실행 전용이며 클라우드(Vercel 등)에 배포하면 그 서버에는 CLI 로그인 정보가 없어 동작하지 않는다.

---

## 1. 기술 스택

| 구분 | 기술 | 버전 | 선정 근거 |
|------|------|------|----------|
| Framework | Next.js (App Router) | 15.x | Route Handler로 서버 스트리밍 엔드포인트와 프론트를 한 프로젝트에서 처리 가능. App Router의 `app/api/*/route.ts`가 SSE 스트리밍에 적합 |
| Language | TypeScript | 5.x | 4단계 파이프라인 상태(status/text/error)를 명확한 타입으로 관리해 PRD 수용 기준(오류 표시, 상태 분기)을 컴파일 타임에 검증 |
| UI Library | React | 19 | Next.js 15 기본 요구 버전, Server/Client Component 분리로 `PipelineRunner`만 클라이언트 상태를 가짐 |
| Styling | Tailwind CSS | 3.4+ | 4개 스테이지 카드 + 히스토리 패널의 반응형/상태별(진행중/완료/오류) 스타일을 별도 컴포넌트 라이브러리 없이 유틸리티 클래스만으로 빠르게 구현. MVP 규모에 컴포넌트 라이브러리는 과도함 |
| LLM 호출 | Claude Code CLI (`claude -p`) subprocess, `node:child_process.spawn` | 로컬 설치 버전 | 별도 API 키/카드 등록 없이 이 컴퓨터에 로그인된 Claude 구독(OAuth) 세션을 그대로 재사용. `--output-format stream-json --include-partial-messages`로 토큰 단위 스트림을 얻어 SSE로 그대로 릴레이 |
| 모델 지정 | Claude Code `--model` 별칭 (`"sonnet"` 등) | - | Vercel AI Gateway 모델 슬러그가 아닌 Claude Code 자체 모델 별칭/모델명을 사용. `SDD_RUNNER_MODEL` 환경변수로 오버라이드 가능 |
| 클라이언트 상태 | React hooks (`useState`, `useRef`) | - | 4단계 상태 + 히스토리 목록 정도의 로컬 상태만 필요, 전역 상태 라이브러리는 오버엔지니어링 |
| 서버-클라이언트 통신 | Server-Sent Events (수동 구현, `fetch` + `ReadableStream` reader) | - | POST 바디로 아이디어를 전달해야 하므로 네이티브 `EventSource`(GET 전용) 대신 `fetch` 스트림을 직접 파싱. 별도 SSE 라이브러리 불필요 |
| 클라이언트 저장소 | `localStorage` | - | PRD 4장 "서버 DB 없음" 제약 + 세션 내 히스토리 누적 요구사항을 서버 없이 충족, 새로고침에도 유지되어 PRD 요구(세션 내 누적)를 상회 만족 |

---

## 2. 프로젝트 구조

```
app/
├── layout.tsx                  # 루트 레이아웃, 전역 폰트/메타데이터
├── page.tsx                    # 메인 페이지 (PipelineRunner 렌더링)
├── globals.css                 # Tailwind 지시문 + 전역 스타일
└── api/
    ├── pipeline/
    │   └── route.ts            # POST 핸들러 - 4단계 SSE 스트리밍
    ├── scaffold/
    │   └── route.ts            # POST 핸들러 - Plan/Design 산출물로 구현용 프로젝트 폴더 생성
    └── build/
        └── route.ts            # POST 핸들러 - 구현용 폴더에서 자동 빌드(도구+Bash) 실행, SSE 로그

components/
├── PipelineRunner.tsx           # 최상위 클라이언트 컴포넌트 (오케스트레이션)
├── IdeaInputForm.tsx            # 아이디어 입력 + 유효성 검사 + 제출
├── StageCard.tsx                # 단계별 상태/텍스트/복사/다운로드 UI
├── HistoryList.tsx              # 히스토리 목록 + 선택 + 삭제
├── ScaffoldButton.tsx           # "구현용 폴더 생성" 버튼 + 결과 경로/안내 표시
└── BuildRunner.tsx              # "빌드 시작" 버튼(확인창) + 실시간 로그 + 완료 요약

lib/
├── prompts.ts                   # 단계별 시스템/유저 프롬프트 생성 + 단계 순서/라벨 상수 + 구현용 프롬프트
├── claude-cli.ts                # Claude Code CLI subprocess 실행 + stream-json 파싱 (텍스트 전용/도구 전체 두 모드)
├── save-run.ts                  # 서버 디스크(runs/) 자동 백업 (성공/실패 무관)
├── scaffold-project.ts          # Plan/Design → claudedocs/ 갖춘 구현용 프로젝트 폴더 생성
├── run-naming.ts                 # runs/, projects/ 공용 폴더명 생성 ([YYYYMMDD 요약]-랜덤8자)
├── sse-server.ts                # 서버측 SSE 이벤트 인코딩 유틸(제네릭)
├── sse-client.ts                # 클라이언트측 SSE 스트림 파서(제네릭, SSEEvent/BuildEvent 공용)
├── history.ts                   # localStorage 기반 히스토리 CRUD
├── clipboard.ts                 # 클립보드 복사 유틸
└── download.ts                  # .md 파일 다운로드 유틸

types/
└── pipeline.ts                  # StageName/StageStatus/PipelineState/RunRecord/SSEEvent 타입
```

설정 파일(`package.json`, `tsconfig.json`, `tailwind.config.ts`, `next.config.ts`, `.env.local`)은 표준 Next.js 15 스캐폴딩을 그대로 사용하며 본 명세의 매핑 대상에서 제외한다. `.env.local`에는 `SDD_RUNNER_MODEL`(선택, 기본값 `"sonnet"`) 외에 별도 API 키가 필요 없다 — 인증은 로컬 `claude` CLI의 OAuth 세션을 그대로 사용한다.

---

## 3. 핵심 타입 정의 (`types/pipeline.ts`)

```typescript
export type StageName = "plan" | "design" | "build" | "review";

export type StageStatus = "idle" | "running" | "done" | "error";

export interface StageState {
  status: StageStatus;
  text: string;           // 누적된(현재까지 스트리밍된) 산출물 텍스트
  errorMessage?: string;  // status === "error"일 때만 설정
}

export type PipelineState = Record<StageName, StageState>;

export interface RunRecord {
  id: string;              // crypto.randomUUID()
  idea: string;
  timestamp: string;       // ISO 8601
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
  textDelta?: string;  // type === "stage-chunk"
  fullText?: string;   // type === "stage-done"
  message?: string;    // type === "stage-error"
}

// --- 빌드(구현) 실행 이벤트 프로토콜 (서버 -> 클라이언트) ---
export type BuildEventType = "build-start" | "build-log" | "build-done" | "build-error";

export interface BuildEvent {
  type: BuildEventType;
  message?: string; // type === "build-log" | "build-error"
  summary?: string; // type === "build-done"
}
```

---

## 4. 구현 명세

### 기능 1: 자연어 입력 기반 실시간 파이프라인 실행 → 구현 명세

> PRD 매핑: 기능 1 - "자연어로 아이디어를 한 줄 입력하고, Plan-Design-Build-Review 4단계가 순서대로 실시간으로 진행되는 과정을 본다"

**서버 파일**: `app/api/pipeline/route.ts`

```typescript
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  // 1. request.json()에서 { idea: string } 파싱, 빈 문자열이면 400 반환
  // 2. STAGE_ORDER를 순회하며 각 단계를 "직전 단계까지의 전체 출력"을 컨텍스트로 포함한
  //    프롬프트로 runClaudeStage() 호출 (Claude Code CLI subprocess)
  // 3. ReadableStream 컨트롤러에 stage-start / stage-chunk / stage-done을 순서대로 enqueue
  // 4. 특정 단계에서 예외 발생 시 stage-error를 enqueue하고 스트림을 즉시 종료(이후 단계 실행 안 함)
}

function buildStageStream(idea: string): ReadableStream<Uint8Array>;
```

**보조 함수** (`lib/prompts.ts`):
```typescript
export const STAGE_ORDER: StageName[] = ["plan", "design", "build", "review"];
export const STAGE_LABELS: Record<StageName, string> = {
  plan: "Plan", design: "Design", build: "Build", review: "Review",
};

// Claude Code CLI의 --model 값 (별칭 또는 모델명). Vercel AI Gateway 슬러그가 아님.
export const MODEL_ID = process.env.SDD_RUNNER_MODEL ?? "sonnet";

export function buildSystemPrompt(stage: StageName): string;
// 단계별 페르소나(PM/아키텍트/개발자/QA) + 산출물 형식 지시를 담은 시스템 프롬프트 반환

export function buildStagePrompt(
  stage: StageName,
  idea: string,
  previousOutputs: Partial<Record<StageName, string>>
): string;
// 이전 단계 산출물 + 이번 단계 지시를 담은 유저 프롬프트(stdin으로 전달) 반환
```

**보조 함수** (`lib/claude-cli.ts`):
```typescript
export interface RunClaudeStageOptions {
  prompt: string;            // stdin으로 전달할 유저 프롬프트
  systemPrompt: string;      // --system-prompt 값
  model: string;             // --model 값
  cwd: string;
  onTextDelta: (delta: string) => void; // 텍스트 델타 수신마다 즉시 호출(스트리밍 릴레이용)
}

export interface RunClaudeStageResult {
  fullText: string;          // CLI의 최종 result.result 값(진짜 최종 텍스트)
}

export function runClaudeStage(options: RunClaudeStageOptions): Promise<RunClaudeStageResult>;
// node:child_process.spawn으로 `claude -p --safe-mode --output-format stream-json
// --include-partial-messages --verbose --tools "" --no-session-persistence
// --model <model> --system-prompt <systemPrompt>` 실행, prompt는 stdin으로 write.
// stdout을 줄 단위(NDJSON)로 파싱해 content_block_start(type:"text")로 텍스트 블록 index를
// 추적하고, 해당 index의 content_block_delta(text_delta)만 onTextDelta로 전달(thinking 블록은
// 무시). type:"result" 이벤트의 is_error가 false면 result 필드를 fullText로 resolve, true거나
// 프로세스가 비정상 종료되면 stderr/에러 메시지로 reject.
//
// Windows에서는 `claude`가 .cmd 셸 스크립트라 spawn에 shell:true가 필요한데, Node가 shell:true
// 시 배열 인자를 이스케이프 없이 공백으로만 이어붙이는 문제(스페이스/빈 문자열 인자가 깨짐,
// 특히 "--tools" ""가 사라져 뒤 플래그를 밀리게 함)가 있어, win32에서만 각 인자를 자체
// 이스케이프(quoteShellArg)한 뒤 전달한다.
```

**보조 함수** (`lib/sse-server.ts`):
```typescript
export function encodeSSE(event: SSEEvent): string; // "data: {json}\n\n" 형태로 직렬화
```

**보조 함수** (`lib/save-run.ts`):
```typescript
export interface SaveRunParams {
  idea: string;
  timestamp: string;                     // ISO 8601
  stages: Record<StageName, string>;      // 중단된 경우 미완료 단계는 ""
  failedStage?: StageName;
}

export function saveRunToDisk(params: SaveRunParams): Promise<string>; // 생성된 runDir 절대경로 반환
```
`route.ts`의 `buildStageStream`은 `try { ...4단계 순회... } finally { await saveRunToDisk(...); controller.close(); }` 구조로, 정상 완료든 특정 단계에서 `stage-error`로 중단됐든 **그 시점까지의 산출물을 항상 디스크에 남긴다**. 저장 경로: `runs/[YYYYMMDD 아이디어 요약(최대 30자)]-<랜덤8자>/{plan,design,build,review}.md` + 메타데이터 `run.json`(`idea`, `timestamp`, `failedStage`, 단계별 글자 수). 폴더명은 `lib/run-naming.ts`의 `buildRunFolderName()`으로 생성하며(`lib/scaffold-project.ts`와 공유), 대괄호 안(날짜+요약)은 사람이 목록에서 바로 알아보기 위함이고 뒤의 랜덤 8자는 같은 날 같은 아이디어로 여러 번 실행해도 디렉터리가 겹치지 않게 하는 구분자다. 디스크 쓰기 실패는 자체 try/catch로 흡수하여 SSE 응답 자체에는 영향을 주지 않는다(부가 기능이므로 베스트 에포트). `runs/`는 소스가 아닌 생성 데이터이므로 `.gitignore`에 포함되어 커밋되지 않는다.

**클라이언트 파일**: `components/PipelineRunner.tsx`

```typescript
export default function PipelineRunner(): JSX.Element;

// 내부 상태
interface PipelineRunnerState {
  idea: string;
  isRunning: boolean;
  validationMessage: string | null;
  pipelineState: PipelineState;      // 4개 스테이지의 실시간 상태
  history: RunRecord[];
  viewingRunId: string | null;       // null이면 "현재 실행" 화면, 값 있으면 히스토리 읽기 전용 뷰
}

async function startRun(idea: string): Promise<void>;
// - idea가 빈 문자열(trim 후)이면 validationMessage = "내용을 입력해주세요" 설정 후 즉시 return, fetch 호출 안 함
// - isRunning === true이면 즉시 return (중복 실행 방지, 버튼도 disabled 처리)
// - isRunning = true, pipelineState 초기화(idle) 후 fetch("/api/pipeline", { method: "POST", body: JSON.stringify({ idea }) })
// - lib/sse-client.ts의 parseSSEStream()으로 response.body를 순회하며 이벤트별로 setPipelineState 갱신
// - stage-error 수신 시: 해당 스테이지 status="error", errorMessage 저장, 이후 단계는 idle 유지, isRunning=false
// - 모든 스테이지 정상 완료 또는 오류 종료 시: lib/history.ts의 saveRun()으로 RunRecord 저장 후 history 갱신, isRunning=false
```

**클라이언트 파일**: `components/IdeaInputForm.tsx`

```typescript
export interface IdeaInputFormProps {
  disabled: boolean;                  // isRunning일 때 true -> 입력/버튼 비활성화
  validationMessage: string | null;
  onSubmit: (idea: string) => void;
}

export default function IdeaInputForm(props: IdeaInputFormProps): JSX.Element;
```

**보조 함수** (`lib/sse-client.ts`):
```typescript
export async function parseSSEStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: SSEEvent) => void
): Promise<void>;
// reader.read()로 청크를 받아 "\n\n" 단위로 분리, "data: " 접두어 제거 후 JSON.parse -> onEvent 콜백 호출
```

**수용 기준 매핑**:
| PRD 수용 기준 | 구현 방법 |
|--------------|----------|
| Plan→Design→Build→Review 순서로 시작/완료 시점이 구분 표시 | `route.ts`가 STAGE_ORDER를 순차 for-loop로 처리(병렬 아님), 각 진입 시 `stage-start`, 각 스트림 종료 시 `stage-done` emit → `PipelineRunner`가 stage별 `status`를 idle→running→done으로 갱신, `StageCard`가 status 배지로 표시 |
| 단계 진행 중 텍스트가 완료를 기다리지 않고 실시간으로 채워짐 | `streamText().textStream`을 for-await로 순회하며 델타마다 `stage-chunk` emit → 클라이언트가 `pipelineState[stage].text`에 델타를 append하여 즉시 리렌더 |
| 입력이 비어있으면 "내용을 입력해주세요" 표시, 파이프라인 미시작 | `startRun()`에서 idea.trim() === "" 이면 fetch 호출 전 조기 반환 + `validationMessage` 상태를 `IdeaInputForm`에 표시 |
| 오류 발생 시 실패 단계 명시 + 같은 입력으로 재실행 가능 | `stage-error` 이벤트에 `stage`, `message` 포함 → 해당 `StageCard`에 오류 배지+메시지 표시. `idea` 상태는 초기화하지 않으므로 입력값 유지된 채로 `startRun` 재호출 가능 |
| 실행 중 중복 실행 방지 | `isRunning` 상태로 `IdeaInputForm`의 제출 버튼 `disabled` 처리 + `startRun()` 최상단에서 `isRunning` 재확인 |

---

### 기능 2: 단계별 산출물 확인 및 복사/다운로드 → 구현 명세

> PRD 매핑: 기능 2 - "완료된 각 단계 산출물을 확인하고 복사하거나 파일로 저장한다"

**파일**: `components/StageCard.tsx`

```typescript
export interface StageCardProps {
  stage: StageName;
  label: string;           // STAGE_LABELS[stage]
  status: StageStatus;
  text: string;
  errorMessage?: string;
  readOnly?: boolean;      // 히스토리 조회 모드일 때 true (동작은 동일, 시각적 구분만)
}

export default function StageCard(props: StageCardProps): JSX.Element;

// 내부 핸들러
function handleCopyClick(): Promise<void>;   // lib/clipboard.ts의 copyToClipboard 호출 후 "복사됨" 토스트/텍스트 2초 노출
function handleDownloadClick(): void;        // lib/download.ts의 downloadMarkdown 호출
```

**보조 함수** (`lib/clipboard.ts`):
```typescript
export async function copyToClipboard(text: string): Promise<boolean>;
// navigator.clipboard.writeText 사용, 실패 시 false 반환하여 호출부에서 실패 메시지 표시 가능
```

**보조 함수** (`lib/download.ts`):
```typescript
export function downloadMarkdown(stage: StageName, idea: string, text: string): void;
// 파일명 규칙: `${stage}-${slugify(idea).slice(0,30)}-${Date.now()}.md`
// Blob(type: "text/markdown") + <a download> 트리거 방식, DOM에 붙였다 즉시 제거
```

**수용 기준 매핑**:
| PRD 수용 기준 | 구현 방법 |
|--------------|----------|
| 완료된 각 단계 산출물이 단계별 구분 영역에 전체 텍스트로 표시 | `PipelineRunner`가 4개 `StageCard`를 고정 순서로 렌더링, 각 카드는 `pipelineState[stage].text` 전체를 `<pre>`/`<div>` 영역에 표시 |
| 복사 버튼 클릭 시 클립보드 복사 + 복사 완료 표시 | `handleCopyClick`이 `copyToClipboard` 성공 시 로컬 `copied` 상태를 true로 잠깐 설정, 버튼 라벨을 "복사됨"으로 전환 |
| .md 파일로 다운로드, 파일명에 단계 식별 가능 | `downloadMarkdown(stage, idea, text)`가 파일명에 `stage` 접두어 포함 |
| 미완료(진행중/대기) 단계는 복사/다운로드 버튼 비활성화 | `StageCard`에서 `disabled={status !== "done"}`을 두 버튼에 동일 적용 |
| 산출물이 비어있거나 실패한 단계는 "산출물 없음" 표시 + 버튼 비활성화 | `status === "error"` 이거나 (`status === "done" && text.trim() === ""`)일 때 "산출물 없음" 텍스트 렌더링, 두 버튼 모두 `disabled` |

---

### 기능 3: 세션 내 실행 히스토리 조회 → 구현 명세

> PRD 매핑: 기능 3 - "같은 세션 안에서 이전 실행 결과 목록을 다시 확인하고 개별 삭제한다"

**파일**: `lib/history.ts`

```typescript
export const HISTORY_STORAGE_KEY = "sdd-runner:history";

export function getHistory(): RunRecord[];
// localStorage.getItem(HISTORY_STORAGE_KEY) -> JSON.parse, 파싱 실패/미존재 시 []

export function saveRun(record: RunRecord): RunRecord[];
// 기존 목록 앞에 새 record를 추가(최신순) 후 localStorage에 저장, 갱신된 배열 반환

export function deleteRun(id: string): RunRecord[];
// 해당 id를 제외한 배열을 localStorage에 저장 후 반환
```

**파일**: `components/HistoryList.tsx`

```typescript
export interface HistoryListProps {
  runs: RunRecord[];
  selectedRunId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

export default function HistoryList(props: HistoryListProps): JSX.Element;
// runs.length === 0 이면 "아직 실행 기록이 없습니다" 안내 렌더링
// 각 항목: idea 요약 + timestamp(로컬 포맷) + 삭제 버튼(클릭 이벤트 전파 중단 후 onDelete 호출)
```

**`PipelineRunner.tsx`와의 연동**:
```typescript
function handleHistorySelect(id: string): void;
// viewingRunId = id로 설정 -> 4개 StageCard를 해당 RunRecord.stages 값으로 읽기 전용 렌더링(status는 항상 "done"으로 매핑, text가 ""인 단계는 "산출물 없음")

function handleHistoryDelete(id: string): void;
// lib/history.ts의 deleteRun(id) 호출 후 history 상태 갱신, viewingRunId === id였다면 null로 되돌려 현재 실행 화면 복귀

function handleReturnToLive(): void;
// viewingRunId = null 로 되돌려 "새 실행" 화면으로 복귀 (진행 중인 실행에는 영향 없음, pipelineState는 별도 상태이므로 보존됨)
```

**수용 기준 매핑**:
| PRD 수용 기준 | 구현 방법 |
|--------------|----------|
| 실행 완료 시 입력 문장+완료 시각이 히스토리에 새 항목으로 추가 | `startRun()` 종료 시(정상/오류 무관) `RunRecord{id, idea, timestamp: new Date().toISOString(), stages, failedStage?}` 구성 후 `saveRun()` 호출 |
| 과거 항목 선택 시 4단계 산출물 전체 재조회 | `handleHistorySelect`가 `viewingRunId` 설정 → `StageCard`들이 `RunRecord.stages[stage]` 텍스트를 그대로 렌더링 |
| 새로고침 없이 여러 번 실행해도 히스토리 누적 | `saveRun()`이 기존 배열에 append(prepend)만 하고 삭제하지 않음, `history` 리액트 상태를 매 실행마다 최신 배열로 교체 |
| 히스토리 없을 때 "아직 실행 기록이 없습니다" 안내 | `HistoryList`에서 `runs.length === 0` 분기 렌더링 |
| 특정 항목 삭제 시 해당 항목만 제거, 나머지/진행중 실행 영향 없음 | `deleteRun(id)`가 id로 필터링한 새 배열만 반환, 삭제는 `history`/`localStorage`에만 작용하고 `pipelineState`(진행 중 실행 상태)와는 독립적 |

---

### 기능 4: 실제 구현으로 이어가기 (구현용 프로젝트 폴더 생성) → 구현 명세

> 사용자 요청: "Plan/Design 산출물을 다운로드해서 직접 폴더 만들고 SDD 플로우를 또 돌려야 하는" 수동 핸드오프를 줄여달라는 요청에 따라 추가. 단, 실제 코드 작성/실행은 이 도구가 자동으로 하지 않고(PRD 4장 비즈니스 제약), 사람이 생성된 폴더에서 직접 Claude Code로 각 단계를 승인하며 진행한다(반자동).

**파일**: `lib/scaffold-project.ts`

```typescript
export interface ScaffoldProjectParams {
  idea: string;
  stages: Record<StageName, string>; // build/review는 없어도 되지만 plan/design은 필수(호출부에서 검증)
}

export function scaffoldProjectFromRun(params: ScaffoldProjectParams): Promise<string>; // 생성된 프로젝트 절대경로 반환
```
동작: `projects/[YYYYMMDD 아이디어 요약(최대 30자)]-<랜덤8자>/`(폴더명은 `lib/run-naming.ts`의 `buildRunFolderName()`을 `save-run.ts`와 공유) 아래에 `claudedocs/PRD.md`(=plan), `claudedocs/TECH_SPEC.md`(=design), 있으면 `claudedocs/BUILD_NOTES.md`(=build)/`claudedocs/REVIEW_NOTES.md`(=review), 빈 `src/`를 생성하고, 이 프로젝트 루트의 `.claude/`(agents/commands/skills)를 그대로 복사한다 — 그래야 사용자가 그 폴더에서 Claude Code를 열었을 때 `/sdd-build` 등 커스텀 슬래시 커맨드가 바로 인식된다. `projects/`는 생성 데이터이므로 `.gitignore`에 포함된다.

**파일**: `app/api/scaffold/route.ts`
```typescript
export async function POST(request: Request): Promise<Response>;
// { idea: string, stages: Record<StageName, string> } 파싱, idea/plan/design 중 하나라도
// 비어있으면 400. 성공 시 200 { path: string }, 실패 시 500 { error: string }.
```

**파일**: `components/ScaffoldButton.tsx`
```typescript
export interface ScaffoldButtonProps {
  idea: string;
  stages: Record<StageName, string>;
  disabled: boolean; // plan/design 산출물이 모두 있을 때만 false
}
export default function ScaffoldButton(props: ScaffoldButtonProps): JSX.Element;
// 클릭 시 POST /api/scaffold 호출, 성공하면 반환된 경로 + 다음 행동 안내("이 폴더를 열고
// claude 실행 후 /sdd-build를 입력하세요") 표시, 실패 시 오류 메시지 표시
```

`PipelineRunner.tsx`는 진행 중인 실행이든 히스토리에서 다시 연 실행이든 관계없이 `plan`/`design` 텍스트가 둘 다 존재하면 `disabled=false`로 이 버튼을 렌더링한다(`viewingRun`이 있으면 그 `RunRecord.stages`를, 없으면 현재 `pipelineState`의 텍스트를 사용).

**수용 기준 매핑**:
| PRD 수용 기준 | 구현 방법 |
|--------------|----------|
| Plan+Design이 준비된 실행에 대해 버튼 클릭 시 생성된 폴더 경로와 다음 단계 안내가 화면에 표시됨 | `ScaffoldButton`이 `/api/scaffold` 응답의 `path`를 받아 경로 + "claude 실행 후 /sdd-build" 안내 문구를 함께 렌더링 |

---

### 기능 5: 빌드 시작 (1회 승인 후 자동 구현) → 구현 명세

> 사용자 요청: "실제 구현으로 이어가기"만으로는 여전히 사람이 별도 터미널에서 매 파일/명령을 승인해야 하는데, 신뢰할 수 있는 경우엔 한 번의 확인만으로 파일 생성부터 명령 실행(패키지 설치 등)까지 자동으로 끝까지 진행되길 원한다는 요청에 따라 추가. **기능 4(반자동)와 달리 이 기능은 사람의 매 단계 승인을 건너뛴다** — 그래서 버튼 클릭 자체를 "1회 승인"으로 취급하고, 클릭 직후 위험을 고지하는 `window.confirm()`을 한 번 더 거친다.

**파일**: `lib/claude-cli.ts`의 `runClaudeBuild`
```typescript
export interface RunClaudeBuildOptions {
  prompt: string;
  systemPrompt: string;
  model: string;
  cwd: string; // 반드시 scaffoldProjectFromRun이 만든 프로젝트 폴더
  onLog: (message: string) => void; // 사람이 읽을 수 있는 진행 로그 한 줄씩
}
export interface RunClaudeBuildResult { summary: string; }

export function runClaudeBuild(options: RunClaudeBuildOptions): Promise<RunClaudeBuildResult>;
```
`runClaudeStage`(텍스트 전용, `--tools ""`)와 달리 도구를 기본값(Write/Edit/Read/Bash 등 전체)으로 켜고 `--permission-mode bypassPermissions`로 실행한다. stream-json에서 매 `content_block_delta`를 다 relay하지 않고, **완성된 블록 단위로 오는 집계 이벤트**(`type:"assistant"`의 `message.content[]`, `type:"user"`의 tool_result)만 골라 사람이 읽는 한 줄 로그로 변환한다(`describeToolUse`/`describeToolResult`) — 이렇게 하면 부분 JSON(`input_json_delta`)을 직접 조립할 필요가 없다. `thinking` 블록은 무시한다. 마지막 `type:"result"`의 `result`를 최종 요약으로 반환한다.

**파일**: `app/api/build/route.ts`
```typescript
export async function POST(request: Request): Promise<Response>;
// { projectPath: string } 파싱. 안전장치 두 가지를 모두 통과해야 실행:
// 1) path.resolve(projectPath)가 projects/ 디렉터리 내부여야 함(경로 탈출 차단)
// 2) 그 경로에 claudedocs/PRD.md + TECH_SPEC.md가 실제로 존재해야 함(scaffold로 만든 폴더인지 확인)
// 통과하면 buildImplementationPrompt()/buildImplementationSystemPrompt()(lib/prompts.ts)로
// runClaudeBuild를 호출하고 SSE(BuildEvent)로 build-start → build-log* → build-done|build-error 전송
```

**파일**: `components/BuildRunner.tsx`
```typescript
export interface BuildRunnerProps { projectPath: string; }
export default function BuildRunner(props: BuildRunnerProps): JSX.Element;
// 버튼 클릭 -> window.confirm(위험 고지 문구) -> 취소 시 아무 것도 안 함 -> 확인 시 POST
// /api/build 호출, parseSSEStream<BuildEvent>로 build-log를 검은 배경 모노스페이스 로그
// 패널에 한 줄씩 append, build-done/build-error에서 최종 요약/오류 표시
```
`ScaffoldButton.tsx`는 `status === "done"`이 되면(=폴더 생성 성공) `<BuildRunner projectPath={resultPath} />`를 함께 렌더링한다.

**수용 기준 매핑**:
| PRD 수용 기준 | 구현 방법 |
|--------------|----------|
| "빌드 시작" 클릭 시 위험 고지 확인창이 먼저 뜨고, 확인해야만 실행됨 | `BuildRunner.handleStart`가 `window.confirm(CONFIRM_MESSAGE)`가 `false`면 즉시 반환, fetch 자체를 호출하지 않음 |
| 실제 파일 생성/수정·명령 실행 과정이 실시간 로그로 표시됨 | `runClaudeBuild`의 `onLog` → SSE `build-log` → `BuildRunner`가 로그 배열에 append하며 즉시 리렌더 |
| 완료 시 무엇을 만들었는지 요약 표시 | `build-done.summary`(CLI의 `result.result`)를 초록 배경 박스에 표시 |

---

## 5. API 명세

| Method | Endpoint | 설명 | Request Body | Response |
|--------|----------|------|--------------|----------|
| POST | `/api/pipeline` | 아이디어를 받아 Plan→Design→Build→Review를 순차 실행하며 SSE로 스트리밍 | `{ "idea": string }` | `Content-Type: text/event-stream`, body는 `SSEEvent`를 `data: {json}\n\n` 형태로 연속 전송. 이벤트 순서: `stage-start(plan)` → `stage-chunk(plan)`* → `stage-done(plan)` → `stage-start(design)` → ... → `stage-done(review)`. 오류 시 해당 지점에서 `stage-error`를 마지막으로 전송 후 스트림 종료 |
| POST | `/api/scaffold` | Plan/Design(+선택적으로 Build/Review) 산출물로 구현용 프로젝트 폴더를 생성 | `{ "idea": string, "stages": { "plan": string, "design": string, "build"?: string, "review"?: string } }` | `200 { "path": string }` 또는 `400/500 { "error": string }` |
| POST | `/api/build` | 구현용 프로젝트 폴더에서 도구(Bash 포함)를 켠 Claude Code를 승인 없이 실행해 실제 코드를 구현, 진행 로그를 SSE로 스트리밍 | `{ "projectPath": string }`(`projects/` 하위 + claudedocs/PRD.md·TECH_SPEC.md 존재 필수) | `Content-Type: text/event-stream`, `BuildEvent`를 `data: {json}\n\n`로 연속 전송(`build-start` → `build-log`* → `build-done`｜`build-error`). 경로 검증 실패 시 스트림 대신 `400 { "error": string }` |

요청 본문의 `idea`가 빈 문자열/공백뿐이면 스트림을 열지 않고 `400 { "error": "idea is required" }`를 즉시 반환한다(클라이언트는 이 케이스를 실제로는 프론트 단에서 선차단하므로 방어적 코드로만 존재).

---

## 6. 검증 매트릭스

| PRD 기능 | TECH_SPEC 구현 | 파일 | 테스트 기준 |
|----------|---------------|------|-----------|
| 기능 1: 자연어 입력 기반 실시간 파이프라인 실행 | `POST /api/pipeline`의 순차 SSE 스트리밍 + `PipelineRunner.startRun`의 이벤트 소비/상태 갱신 | `app/api/pipeline/route.ts`, `components/PipelineRunner.tsx`, `components/IdeaInputForm.tsx`, `lib/sse-client.ts`, `lib/sse-server.ts`, `lib/prompts.ts` | 아이디어 입력 후 실행 시 4개 `StageCard`가 idle→running→done 순으로 좌→우 순차 전환되고, running 중 텍스트가 점진적으로 늘어나는지 확인. 빈 입력 제출 시 안내 메시지 확인. 실행 중 재클릭 시 아무 일도 일어나지 않는지(버튼 disabled) 확인 |
| 기능 2: 단계별 산출물 확인 및 복사/다운로드 | `StageCard`의 상태별 조건부 렌더링 + `copyToClipboard`/`downloadMarkdown` | `components/StageCard.tsx`, `lib/clipboard.ts`, `lib/download.ts` | done 상태에서만 복사/다운로드 버튼 활성화되는지, 복사 클릭 시 클립보드 값과 화면 텍스트가 일치하는지, 다운로드 파일명에 stage명이 포함되는지, 오류/빈 텍스트 단계에서 "산출물 없음" + 버튼 비활성화 확인 |
| 기능 3: 세션 내 실행 히스토리 조회 | `saveRun`/`getHistory`/`deleteRun`(localStorage) + `HistoryList` | `lib/history.ts`, `components/HistoryList.tsx`, `components/PipelineRunner.tsx` | 실행 완료 직후 히스토리에 1건 추가되는지, 3회 연속 실행 후 3건 누적되는지, 항목 클릭 시 해당 실행의 4단계 텍스트가 그대로 재표시되는지, 삭제 시 해당 항목만 사라지고 나머지/진행중 실행에 영향 없는지, 초기 상태에서 빈 상태 안내 확인 |
| 기능 3 부가: 서버 디스크 자동 백업 | `saveRunToDisk`(`finally` 블록에서 항상 호출) | `lib/save-run.ts`, `lib/run-naming.ts`, `app/api/pipeline/route.ts` | 실행 후 `runs/[YYYYMMDD 요약]-<랜덤>/` 아래 4개 `.md` + `run.json`이 생성되는지, 중간 단계에서 오류 발생 시에도 그 시점까지의 산출물이 저장되고 `run.json.failedStage`에 실패 단계가 기록되는지 확인 |
| 기능 4: 실제 구현으로 이어가기 | `scaffoldProjectFromRun` + `POST /api/scaffold` + `ScaffoldButton` | `lib/scaffold-project.ts`, `app/api/scaffold/route.ts`, `components/ScaffoldButton.tsx` | 버튼 클릭 시 `projects/` 아래 `claudedocs/PRD.md`(=plan)/`TECH_SPEC.md`(=design)/`src/`/`.claude/`를 갖춘 폴더가 생성되고 경로+안내 문구가 표시되는지, plan/design 중 하나라도 없으면 버튼이 비활성 상태인지 확인 |
| 기능 5: 빌드 시작(1회 승인 자동 구현) | `runClaudeBuild` + `POST /api/build` + `BuildRunner` | `lib/claude-cli.ts`, `app/api/build/route.ts`, `components/BuildRunner.tsx` | 확인창 취소 시 요청 자체가 안 나가는지, 확인 시 실제 파일 생성/명령 실행 로그가 실시간으로 쌓이고 완료 요약이 표시되는지(실측: 트리비얼 스펙으로 `src/hello.txt` 자동 생성 확인됨), `projects/` 밖 경로나 `claudedocs/` 없는 경로를 주면 400으로 즉시 거부되는지 확인 |

---

## 7. 비기능 요구사항 반영

- **성능(체감 지연)**: Claude Code CLI subprocess의 stdout stream-json을 파싱해 `text_delta`를 받는 즉시 `stage-chunk`를 emit하므로 Plan 단계 첫 텍스트가 도착하는 대로 화면에 반영됨. Route Handler는 `runtime = "nodejs"`의 스트리밍 Response를 사용해 전체 완료를 기다리지 않음. 단, `--safe-mode`로도 CLI 자체의 세션 초기화(수 초) 오버헤드가 매 단계마다 발생하므로 Vercel AI Gateway 직접 호출 대비 첫 토큰 지연은 다소 늘어날 수 있다.
- **보안**: 로그인/개인정보 수집 없음. `RunRecord`(브라우저 히스토리)는 `localStorage`에만 저장되고 별도 서버로 전송되지 않음. 서버는 매 요청마다 idea/컨텍스트를 로컬 Claude Code CLI에 전달하고 응답을 스트리밍하며, 그 결과를 `runs/`에 파일로도 백업한다(§4 기능3 부가 참조) — 사용자 DB/세션 상태는 없지만 실행 결과 파일은 로컬 디스크에 남는다는 점에 유의. API 키를 코드/환경변수에 두지 않아도 되므로 키 유출 위험이 없다.
- **실행 환경 제약**: 이 앱은 `claude` CLI가 설치되고 OAuth 로그인된 로컬 컴퓨터에서 `npm run dev`/`npm start`로 직접 실행하는 것을 전제로 한다. Vercel 등 클라우드에 배포하면 그 서버 프로세스에는 로그인 세션이 없어 모든 단계가 실패한다(배포는 이번 MVP 범위 밖).
- **자동 빌드(§4 기능5)의 위험과 완화**: `/api/build`는 `--permission-mode bypassPermissions`로 Bash를 포함한 모든 기본 도구를 사람 승인 없이 실행하므로, 잘못되거나 악의적인 스펙이 있으면 이 컴퓨터에서 임의 명령이 실행될 수 있다. 이를 완화하기 위해 (1) `projectPath`가 `projects/` 디렉터리 내부인지 `path.resolve` 비교로 검증, (2) 그 폴더에 실제로 `claudedocs/PRD.md`+`TECH_SPEC.md`가 있는지(=이 도구가 scaffold로 만든 폴더인지) 확인, (3) 클라이언트에서 실행 직전 `window.confirm()`으로 위험을 다시 고지하는 3중 장치를 둔다. 그럼에도 Bash 자체가 샌드박스로 격리되지는 않으므로(진짜 격리는 컨테이너/VM 수준 조치가 필요, 이번 MVP 범위 밖), 신뢰할 수 있는 스펙에서만 사용해야 한다는 점을 UI 문구로 안내한다.
- **접근성/레이아웃**: `app/page.tsx`에서 Tailwind grid(`grid-cols-1 lg:grid-cols-[2fr_1fr]` 등)로 좌측 파이프라인 영역과 우측 히스토리 패널을 분리, 각 `StageCard` 내부 텍스트 영역은 `overflow-y-auto max-h-*`로 개별 스크롤 가능하게 하여 스트리밍 중에도 이전 내용 확인 가능하도록 구현.
