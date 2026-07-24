# 스펙 검증 리포트

> 검증 일시: 2026-07-24
> 프로젝트: SDD Runner (Next.js App Router)
> 검증자: @reviewer
> 참조 문서: `claudedocs/PRD.md`, `claudedocs/TECH_SPEC.md` (아키텍처 변경 v2 — Claude Code CLI subprocess 방식)
> 검증 대상 코드 루트: `app/`, `components/`, `lib/`, `types/` (`src/` 없음 — TECH_SPEC 2장과 동일, 정상)

## 사전 확인 (재검증 아님, 인용된 사실)
- `npm run build` 통과(컴파일/타입체크/린트 클린) — 이미 확인된 사실로 인용.
- 오늘 실제 로컬 `claude` CLI(모킹 없음)로 `/api/pipeline`에 실제 아이디어를 POST하여 4단계(plan/design/build/review)가 SSE로 모두 정상 완료됨(stage-error 없음, 입력 아이디어가 스트리밍 내용에 반영됨) — 이미 확인된 사실로 인용.
- 테스트 중 실제로 발견/수정된 Windows 전용 버그: `spawn(..., { shell: true })`가 배열 인자를 이스케이프 없이 공백으로만 join하여 빈 문자열 인자(`--tools ""`)가 소실되고 뒷 플래그가 밀리는 문제 → `lib/claude-cli.ts`의 `quoteShellArg`로 win32에서만 각 인자를 자체 이스케이프. 이번 검증에서 이 로직을 별도로 정밀 분석함(Stage 3 하단 참고).

이번 검증은 위 사실들을 전제로, PRD/TECH_SPEC과 코드의 3중 대조 및 코드 품질 정적 분석을 수행한 결과다.

---

## 종합 결과

| 단계 | 결과 | 점수 |
|------|------|------|
| Stage 1: PRD 일치 | ✅ PASS | 15/15 (100%) |
| Stage 2: TECH_SPEC 일치 | ✅ PASS | 경미한 서술-구현 불일치 1건 | ~97% |
| Stage 3: 코드 품질 | ✅ PASS | Windows 셸 이스케이프 견고성 미흡 1건 | ~90% |
| **종합** | **✅ PASS** | **약 96%** |

> 판정 기준: 100% PERFECT / 80-99% PASS / 60-79% WARNING / 0-59% FAIL
> PERFECT가 아닌 이유는 기능적 결함이 아니라, (a) 오류 단계 표시 문구가 TECH_SPEC 서술과 정확히 일치하지 않는 점(기능은 정상), (b) Windows 셸 인자 이스케이프가 현재 알려진 버그는 고쳤지만 아직 이론적으로 취약한 엣지 케이스가 남아있는 점 때문이다.

---

## Stage 1: PRD 일치 검증

### 기능 1: 자연어 입력 기반 실시간 파이프라인 실행

| 수용 기준 | 판정 | 근거 |
|----------|------|------|
| Plan→Design→Build→Review 순서로 시작/완료 시점 구분 표시 | ✅ PASS | `app/api/pipeline/route.ts:40-79` — `STAGE_ORDER`를 `for...of`로 순차 처리, 단계 진입 시 `stage-start`(line 41-43), 단계 종료 시 `stage-done`(line 77-79) emit. `components/PipelineRunner.tsx:90-116`가 상태를 idle→running→done으로 갱신, `components/StageCard.tsx:18-23,58-62`가 배지로 시각화 |
| 단계 진행 중 텍스트가 완료를 기다리지 않고 실시간으로 채워짐 | ✅ PASS | `lib/claude-cli.ts:103-119` — CLI stdout의 `content_block_delta`(text_delta) 수신 즉시 `onTextDelta` 호출 → `route.ts:54-61`이 그 즉시 `stage-chunk` emit → `PipelineRunner.tsx:98-107`이 델타를 `text`에 append하여 즉시 리렌더. 실제 e2e 테스트로도 확인됨 |
| 빈 입력 시 "내용을 입력해주세요" 표시, 파이프라인 미시작 | ✅ PASS | `PipelineRunner.tsx:17,66-71` — `trimmedIdea === ""`이면 `fetch` 호출 전 조기 반환 + `validationMessage` 설정. `components/IdeaInputForm.tsx:47-55` — `role="alert"`로 표시 |
| 오류 발생 시 실패 단계 명시 + 같은 입력으로 재실행 가능 | ✅ PASS | `route.ts:64-74` — 예외 시 `stage-error{stage,message}` emit 후 `controller.close()`로 이후 단계 미실행. `PipelineRunner.tsx:117-129` — 해당 스테이지 `status="error"`+`errorMessage` 저장, `StageCard.tsx:66-69`가 오류 메시지 표시. `IdeaInputForm.tsx`는 제출 후 자체 `idea` 로컬 state를 리셋하지 않으므로(line 11-18) 같은 문구로 재실행 가능 |
| 이전 실행 진행 중 중복 실행 방지 | ✅ PASS | `PipelineRunner.tsx:73-76` — `startRun()` 최상단에서 `isRunning` 재확인 후 안내 메시지. `IdeaInputForm.tsx:31,41,44` — `disabled={isRunning}`으로 입력/버튼 비활성화 및 "실행 중..." 라벨 전환 |

**소계: 5/5 PASS**

### 기능 2: 단계별 산출물 확인 및 복사/다운로드

| 수용 기준 | 판정 | 근거 |
|----------|------|------|
| 완료된 각 단계 산출물이 구분 영역에 전체 텍스트로 표시 | ✅ PASS | `PipelineRunner.tsx:216-246` — 4개 `StageCard` 고정 순서 렌더링. `StageCard.tsx:65-77` — 스크롤 가능 영역(`max-h-64 overflow-y-auto`)에 전체 텍스트 표시 |
| 복사 버튼 클릭 시 클립보드 복사 + 완료 표시 | ✅ PASS | `StageCard.tsx:34-40,87` — `copyToClipboard` 성공 시 `copied` 상태 2초간 true, 라벨 "복사"→"복사됨". `lib/clipboard.ts:1-8` — 실패 시 `false` 반환 |
| .md 파일 다운로드 + 파일명에 단계 식별 가능 | ✅ PASS | `lib/download.ts:11-27` — 파일명 `${stage}-${slugify(idea).slice(0,30)}-${Date.now()}.md`, `Blob(type:"text/markdown")` + `<a download>` 트리거 |
| 미완료(대기/진행중) 단계는 복사/다운로드 버튼 비활성화 | ✅ PASS | `StageCard.tsx:32,83,92` — `buttonsDisabled = status !== "done" \|\| text.trim() === ""`을 두 버튼에 동일 적용 |
| 비어있거나 실패한 단계는 "산출물 없음" 등 상태 표시 + 버튼 비활성화 | ✅ PASS (문구는 TECH_SPEC과 경미하게 다름, Stage 2 참고) | `StageCard.tsx:31-32,66-76` — 실패 단계는 "오류: {메시지}", 빈 완료 단계는 "산출물 없음" 표시. 두 경우 모두 `buttonsDisabled=true`. PRD 원문이 "'산출물 없음' **등의** 상태가 표시"로 문구를 예시로만 제시하므로 실패 사유를 구체적으로 보여주는 현재 구현도 PRD 기준은 충족 |

**소계: 5/5 PASS**

### 기능 3: 세션 내 실행 히스토리 조회

| 수용 기준 | 판정 | 근거 |
|----------|------|------|
| 실행 완료 시 입력 문장+완료 시각이 히스토리에 새 항목 추가 | ✅ PASS | `PipelineRunner.tsx:161-170` — `startRun()`의 `finally`에서 성공/실패 무관하게 `RunRecord{id,idea,timestamp,stages,failedStage?}` 구성 후 `saveRun()` |
| 과거 항목 선택 시 4단계 산출물 전체 재조회 | ✅ PASS | `PipelineRunner.tsx:174-176,203-231` — `viewingRunId` 설정 시 `viewingRun.stages[stage]`를 `StageCard`에 읽기 전용 전달 |
| 새로고침 없이 여러 번 실행해도 히스토리 누적 | ✅ PASS | `lib/history.ts:23-27` — `saveRun`이 `getHistory()`(localStorage 최신값) 앞에 prepend, 삭제 없음. 매 실행마다 `history` state 최신 배열로 교체(`PipelineRunner.tsx:169`) |
| 히스토리 없을 때 "아직 실행 기록이 없습니다" 안내 | ✅ PASS | `components/HistoryList.tsx:15-19` |
| 특정 항목 삭제 시 해당 항목만 제거, 나머지/진행중 실행 영향 없음 | ✅ PASS | `lib/history.ts:29-33` — id 필터링. `PipelineRunner.tsx:178-184` — `history`만 갱신, `pipelineState`는 별도 상태라 무영향. `HistoryList.tsx:53-57` — `event.stopPropagation()`으로 `onSelect`와 분리 |

**소계: 5/5 PASS**

**Stage 1 합계: 15/15 (100%)**

---

## Stage 2: TECH_SPEC 일치 검증

### 파일 구조 (16개)

| TECH_SPEC 명세 | 실제 파일 | 판정 |
|---------------|----------|------|
| `app/layout.tsx` | 존재 | ✅ |
| `app/page.tsx` | 존재 | ✅ |
| `app/globals.css` | 존재 | ✅ |
| `app/api/pipeline/route.ts` | 존재 | ✅ |
| `components/PipelineRunner.tsx` | 존재 | ✅ |
| `components/IdeaInputForm.tsx` | 존재 | ✅ |
| `components/StageCard.tsx` | 존재 | ✅ |
| `components/HistoryList.tsx` | 존재 | ✅ |
| `lib/prompts.ts` | 존재 | ✅ |
| `lib/claude-cli.ts` | 존재 (신규 v2 파일) | ✅ |
| `lib/sse-server.ts` | 존재 | ✅ |
| `lib/sse-client.ts` | 존재 | ✅ |
| `lib/history.ts` | 존재 | ✅ |
| `lib/clipboard.ts` | 존재 | ✅ |
| `lib/download.ts` | 존재 | ✅ |
| `types/pipeline.ts` | 존재 | ✅ |

16/16 일치. 구 아키텍처(Vercel AI Gateway/`ai` 패키지 `streamText`) 흔적은 소스 어디에도 없음(`package.json` dependencies에 `ai`/`@ai-sdk/*` 없음, `grep`으로 `streamText`/`AI_GATEWAY` 검색 시 소스 코드에서 0건, 옛 `TECH_SPEC.md`의 "아키텍처 변경(v2)" 서술 문단에서만 과거형으로 언급됨) → 전환이 코드베이스 전반에 걸쳐 완전히 반영됨.

### 핵심 타입 (`types/pipeline.ts`)

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `StageName`/`StageStatus`/`StageState`/`PipelineState`/`RunRecord`/`SSEEventType`/`SSEEvent` | 7개 타입 필드/옵셔널까지 완전 동일 | ✅ |

### `lib/claude-cli.ts` (신규, 최우선 검증 대상)

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `RunClaudeStageOptions{prompt,systemPrompt,model,cwd,onTextDelta}` | `claude-cli.ts:20-26` 동일 | ✅ |
| `RunClaudeStageResult{fullText}` | `claude-cli.ts:28-30` 동일 | ✅ |
| CLI 인자: `-p --safe-mode --output-format stream-json --include-partial-messages --verbose --tools "" --no-session-persistence --model <model> --system-prompt <systemPrompt>` | `claude-cli.ts:52-66` `rawArgs` 배열 순서/값 완전 일치 | ✅ |
| stdout NDJSON 파싱: `content_block_start(type:"text")`로 텍스트 블록 index 추적, 해당 index의 `content_block_delta(text_delta)`만 전달(thinking 무시) | `claude-cli.ts:83-127` — `textBlockIndices` Set으로 index 추적(line 105-110), 델타 필터링(line 111-119) 로직 명세와 정확히 일치 | ✅ |
| `type:"result"`의 `is_error===false`면 `result`를 `fullText`로 resolve, 아니면 stderr/에러로 reject | `claude-cli.ts:120-125,141-152` 일치 | ✅ |
| Windows: shell:true 시 배열 인자가 이스케이프 없이 공백 join됨 → win32에서만 `quoteShellArg`로 자체 이스케이프 | `claude-cli.ts:4,10-18,68-76` — `USE_SHELL = process.platform==="win32"`, `spawn(..., USE_SHELL ? rawArgs.map(quoteShellArg) : rawArgs, {shell: USE_SHELL, ...})` | ✅ (기능 요건 충족, 견고성은 Stage 3에서 별도 분석) |

`prompt`(유저 프롬프트)는 stdin으로 전달되어(`claude-cli.ts:154-155`) 셸 인자 이스케이프 대상이 아님 — 아이디어에 큰따옴표가 포함되어도(`buildStagePrompt`가 `"${idea}"`로 감쌈, `lib/prompts.ts:58`) 셸 파싱과 무관하므로 안전.

### `lib/prompts.ts`

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `STAGE_ORDER`, `STAGE_LABELS` | `prompts.ts:3-10` 동일 | ✅ |
| `MODEL_ID = process.env.SDD_RUNNER_MODEL ?? "sonnet"` (Vercel 슬러그 아닌 Claude Code 별칭) | `prompts.ts:14` 동일 | ✅ |
| `buildSystemPrompt(stage): string` | `prompts.ts:39-41` 동일, 단계별 페르소나(PM/아키텍트/개발자/QA) 포함 | ✅ |
| `buildStagePrompt(stage, idea, previousOutputs): string` | `prompts.ts:43-66` 동일 시그니처, 이전 단계 산출물 컨텍스트 포함 | ✅ |

### `app/api/pipeline/route.ts`

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `runtime="nodejs"` | `route.ts:6` | ✅ |
| `POST` — 빈 idea 400 반환, 그 외 `buildStageStream` 스트림 반환 | `route.ts:8-31` 일치, `400 {error:"idea is required"}`(line 20-22) 문구까지 일치 | ✅ |
| `buildStageStream` — `STAGE_ORDER` 순회, 직전 단계까지 산출물을 컨텍스트로 `runClaudeStage()` 호출, `stage-start/chunk/done` enqueue, 예외 시 `stage-error` 후 스트림 종료(이후 단계 미실행) | `route.ts:33-85` — `previousOutputs` 누적(line 38,76), 예외 시 `controller.close(); return;`(line 72-73)으로 for-loop 완전 탈출 확인 | ✅ |

### `lib/sse-server.ts` / `lib/sse-client.ts`

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `encodeSSE(event): string` → `"data: {json}\n\n"` | `sse-server.ts:3-5` 동일 | ✅ |
| `parseSSEStream(body, onEvent)` — `\n\n` 분리, `"data: "` 접두어 제거, `JSON.parse` | `sse-client.ts:3-41` 동일 알고리즘(스트리밍 청크 버퍼링 포함) | ✅ |

### 클라이언트 컴포넌트

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `PipelineRunner` 내부 상태 6필드(idea/isRunning/validationMessage/pipelineState/history/viewingRunId) | `PipelineRunner.tsx:46-59` 6개 `useState` 모두 존재 | ✅ |
| `startRun(idea): Promise<void>` 동작(빈값 조기반환/중복실행 방지/SSE 소비/히스토리 저장) | `PipelineRunner.tsx:65-172` 명세 동작 전부 구현(파라미터명만 `nextIdea`로 상이, 기능 동일) | ✅ |
| `IdeaInputFormProps{disabled,validationMessage,onSubmit}` | `IdeaInputForm.tsx:5-9` 동일 | ✅ |
| `StageCardProps{stage,label,status,text,errorMessage?,readOnly?}` | `StageCard.tsx:8-16` — 명세 필드 전부 포함 + `idea: string` 필드 추가 | ⚠️ 참고(하단) |
| `HistoryListProps{runs,selectedRunId,onSelect,onDelete}` | `HistoryList.tsx:5-10` 동일 | ✅ |
| `handleHistorySelect/handleHistoryDelete/handleReturnToLive` | `PipelineRunner.tsx:174-188` 동일 동작 | ✅ |
| `copyToClipboard(text): Promise<boolean>` | `clipboard.ts:1-8` 동일 | ✅ |
| `downloadMarkdown(stage,idea,text): void` | `download.ts:11-27` 동일 | ✅ |
| `getHistory/saveRun/deleteRun/HISTORY_STORAGE_KEY` | `history.ts` 전체 동일 | ✅ |

### API 명세

| TECH_SPEC 명세 | 실제 구현 | 판정 |
|---------------|----------|------|
| `POST /api/pipeline`, `{idea:string}` → `text/event-stream`, 이벤트 순서 `stage-start→stage-chunk*→stage-done` 반복, 오류 시 `stage-error` 후 종료, 빈 idea 400 | `route.ts` 전체 일치 | ✅ |

**Stage 2 요약**: 파일 16/16, 타입 7/7, `lib/claude-cli.ts` 신규 명세 5/5, 기타 함수/컴포넌트 시그니처 전부 일치. 유일한 불일치 후보 2건은 모두 감점 대상이 아니거나(스펙 공백을 합리적으로 메운 추가 필드) 경미한 서술 차이(에러 문구)로, 기능적 결함이 아님.

**참고 사항 (경미, 정보 제공용)**
1. `StageCardProps`의 `idea: string` 필드는 TECH_SPEC 표에는 없으나, TECH_SPEC 자신이 정의한 `downloadMarkdown(stage, idea, text)` 시그니처가 `idea`를 요구하므로 어디선가는 전달되어야 함 — TECH_SPEC 자체의 명세 공백을 구현이 합리적으로 메운 것. 감점 없음.
2. TECH_SPEC의 기능2 매핑표(348행 부근)는 실패 단계에도 "산출물 없음" 텍스트를 렌더링한다고 서술하지만, 실제 `StageCard.tsx:66-69`는 실패 단계에 `"오류: {errorMessage}"`를 렌더링한다(빈 완료 단계에만 "산출물 없음" 사용). 두 경우 모두 버튼은 동일하게 비활성화되어 PRD 수용 기준은 충족하나, TECH_SPEC 서술과 실제 문구가 다르다 — TECH_SPEC 문서를 실제 동작(더 정보성이 높은 오류 메시지 노출)에 맞게 갱신하거나, 반대로 코드를 "산출물 없음"으로 통일하는 두 방향 중 택1 권장(우선순위: 낮음, 문서 정합성 이슈).

---

## Stage 3: 코드 품질 검증

| 항목 | 판정 | 비고 |
|------|------|------|
| TypeScript 타입 안전성 | ✅ PASS | `tsconfig.json`에 `"strict": true`. `app/`,`components/`,`lib/`,`types/` 자체 소스 코드에서 `any`/`as any` 0건(grep 확인, node_modules/.next 생성 파일 제외). 모든 함수/props 명시적 타입 |
| 에러 처리 | ✅ PASS | 서버: `route.ts:11-18`(JSON 파싱 방어), `route.ts:47-74`(단계별 try-catch→`stage-error`). `claude-cli.ts:133-152`(spawn 자체 실패 시 PATH 안내 포함 에러 메시지, 비정상 종료 시 stderr 활용). 클라이언트: `PipelineRunner.tsx:135-160`(fetch/스트림 실패 catch), `history.ts:10-20`(localStorage 파싱 실패 fallback), `clipboard.ts:1-8`(실패 시 false 반환) |
| 접근성 (a11y) | ✅ PASS (경미한 개선 여지) | `IdeaInputForm.tsx:22,27,34-37`(label htmlFor, aria-invalid, aria-describedby), `role="alert"`(line 50), `StageCard.tsx:49,84,93`(aria-label), `HistoryList.tsx:29-37`(role="button"+tabIndex+Enter/Space 키보드 지원), `layout.tsx:13`(lang="ko"), 상태를 색상+텍스트 병행 표시(색상 단독 의존 아님). 다만 `HistoryList.tsx:28-63`의 `div[role="button"]` 안에 실제 `<button>`(삭제)이 중첩된 구조는 스크린리더 사용자에게 다소 혼란을 줄 수 있어 네이티브 `<button>` 전환 권장(낮은 우선순위) |
| 하드코딩 여부 | ✅ PASS | `COPIED_LABEL_DURATION_MS`(`StageCard.tsx:25`), `EMPTY_INPUT_MESSAGE`/`DUPLICATE_RUN_MESSAGE`/`GENERIC_ERROR_MESSAGE`(`PipelineRunner.tsx:17-20`), `STAGE_ORDER`/`STAGE_LABELS`/`MODEL_ID`(`prompts.ts`), `HISTORY_STORAGE_KEY`(`history.ts:3`) 등 상수화됨. 모델은 환경변수로 오버라이드 가능 |
| 컴포넌트 단일 책임 | ✅ PASS | `IdeaInputForm`/`StageCard`/`HistoryList`/`PipelineRunner`(유일한 상태 보유, 오케스트레이션 전담) 책임 분리 명확 |
| **Windows subprocess 인자 이스케이프(`quoteShellArg`) 견고성** | ⚠️ PARTIAL | 아래 상세 분석 참고 |

**Stage 3 소계(정성): 5/6 완전 PASS + 1/6 PARTIAL(견고성 이슈, 현재 기능에는 무영향) ≈ 90%**

### `quoteShellArg` 정밀 분석 (요청에 따른 별도 검증)

```ts
function quoteShellArg(arg: string): string {
  if (arg === "") return '""';
  if (!/[\s"]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}
```

**보고된 버그(빈 문자열 `--tools ""`)에 대해서는 정확히 고쳐졌음**: `arg === ""` 분기가 최우선으로 처리되어 `""`(빈 큰따옴표 쌍)로 치환되므로, 이후 `--no-session-persistence` 등 뒤따르는 플래그가 밀리는 원래 버그는 재현되지 않는다. ✅

**질문하신 "시스템 프롬프트에 큰따옴표가 포함된 경우"는 대부분의 실전 케이스에서 올바르게 동작한다.** 예: `He said "hi"` → 이스케이프 후 `"He said \"hi\""`. Windows의 표준 CRT 인자 파싱 규칙(`CommandLineToArgvW`와 동일한 backslash-count 규칙, Node.js가 실행 파일 단계에서 사용)으로 역추적하면: 여는 `"`로 인용 모드 진입 → `He said ` 리터럴 → `\"`(백슬래시 1개+따옴표, 홀수개이므로 리터럴 `"` 삽입, 인용 모드 유지) → `hi` 리터럴 → `\"` 동일 처리 → 마지막 `"`(선행 백슬래시 0개, 짝수이므로 인용 모드 종료) → 최종 파싱 결과 `He said "hi"`로 정확히 복원됨. 현재 `lib/prompts.ts`의 하드코딩된 시스템 프롬프트들은 실제로 큰따옴표를 포함하지 않으므로(작은따옴표 `'...'`만 사용) 이 경로는 오늘 실행에서 트리거되지 않았지만, 트리거되더라도 이 특정 형태(균형 잡힌 따옴표, 끝이 백슬래시가 아님)에서는 정확하다.

**다만 아래 2가지 이론적 엣지 케이스는 처리되지 않는다** (현재 하드코딩된 프롬프트/기본 모델값으로는 발생하지 않지만, 향후 프롬프트나 `SDD_RUNNER_MODEL` 값이 바뀌면 노출될 수 있는 잠재 결함):

1. **인자가 백슬래시로 끝나는 경우의 closing-quote 파손**: MS 인자 파싱 규칙상 닫는 `"` 직전의 백슬래시 개수가 홀수면 그 백슬래시들이 따옴표를 이스케이프해버려 인용이 닫히지 않는다. 예: `arg = 'foo\'`(끝이 백슬래시 1개) → 현재 로직은 단순히 앞뒤에 `"`만 씌워 `"foo\"`가 되는데, 이는 방금 고친 버그와 **동일한 계열의 문제**(따옴표/인자 경계가 깨져 뒤 플래그가 밀림)를 재현할 수 있다. 현재 `model`/`systemPrompt` 값이 백슬래시로 끝나지 않아 실사용에서는 발생하지 않는다.
2. **cmd.exe 메타문자 미이스케이프**: `%`, `^`, `&`, `|`, `<`, `>`, `(`, `)` 등은 이스케이프 대상에서 빠져 있다. `&`,`|`,`<`,`>` 등은 통상 큰따옴표로 감싸면 cmd.exe가 리터럴로 취급하지만, **`%`는 따옴표 안에 있어도 cmd.exe가 배치 파일(`claude.cmd`) 처리 중 `%VAR%` 형태로 환경변수 확장을 시도**할 수 있다. 예를 들어 향후 시스템 프롬프트에 "100% 완료" 같은 문구가 들어가면(현재는 없음) `%완료%`처럼 해석되어 예기치 않게 치환/소실될 가능성이 있다.

**결론**: 오늘 보고된 실제 버그(빈 문자열 인자)는 정확히 수정되었고, 실제 e2e 테스트도 통과했으며, 단순 큰따옴표 포함 케이스도 Windows 인자 파싱 규칙상 올바르게 동작한다. 다만 이 이스케이프 함수는 "현재 알려진 입력값 집합"에 한해 안전한 수준이며, 범용 셸 이스케이프로서는 완전하지 않다. TECH_SPEC 4장 자체도 "빈 문자열 인자가 깨지는 문제"만 명시적으로 해결 범위로 서술하므로 스펙 위반은 아니지만(Stage 2는 PASS), 코드 품질 관점에서는 견고성 보강을 권장한다(Stage 3 PARTIAL, 우선순위 중간).

### 기타 낮은 우선순위 관찰 사항
1. 히스토리 조회 모드에서 실패했던 실행도 4개 스테이지 배지가 전부 "완료"(초록)로 보임(TECH_SPEC 4장에 의도된 설계: "status는 항상 done으로 매핑"). `RunRecord.failedStage`가 이미 저장되어 있으므로, 실패/미실행 단계만 별도 배지("미실행"/"실패")로 구분하면 UX가 더 명확해질 것.
2. `lib/download.ts`의 Blob/anchor 생성부에 try-catch가 없음 — 브라우저 API 특성상 실패 가능성은 낮으나 방어적으로 감싸면 완전성 향상.
3. `.env.local`에 더 이상 쓰이지 않는 `VERCEL_OIDC_TOKEN`(JWT) 값이 평문으로 남아있음. `.gitignore`에 `.env.local`이 포함되어 있어 버전관리 유출 위험은 낮지만(git 저장소 자체도 아직 초기화되지 않음), 실제 사용하지 않는다면 파일에서 제거하는 것을 권장(보안 위생 차원, PRD/TECH_SPEC 범위 밖이라 감점에는 미반영).

---

## 불일치 항목 상세

### 1. TECH_SPEC 서술과 StageCard 오류 표시 문구 불일치
- **스펙**: "산출물이 비어있거나 실패한 단계는 '산출물 없음' 표시 + 버튼 비활성화" (TECH_SPEC 4장 기능2 매핑표)
- **실제**: 실패(`status==="error"`) 단계는 `"오류: {errorMessage}"`를 표시(`StageCard.tsx:66-69`), 빈 완료 단계만 "산출물 없음" 표시
- **차이**: 문구 자체가 다름(기능/버튼 비활성화는 동일하게 충족)
- **개선 제안**: PRD 기준은 이미 충족하므로 기능 수정은 불필요. TECH_SPEC 문서를 실제 동작(오류 메시지 노출이 더 유용함)에 맞게 업데이트 권장. 문서 수정 범위로 충분(코드 변경 불필요)

### 2. Windows 셸 인자 이스케이프의 잔여 엣지 케이스
- **스펙**: TECH_SPEC은 "빈 문자열 인자가 사라지는 문제"만 해결 범위로 명시
- **실제**: 해당 문제는 정확히 해결되었으나, 트레일링 백슬래시 및 `%` 등 cmd.exe 메타문자는 이스케이프하지 않음
- **차이**: 스펙이 명시한 범위 내에서는 일치(FAIL 아님), 범용 견고성 관점에서 개선 여지
- **개선 제안**: (1) 인자를 감쌀 때 닫는 따옴표 직전의 연속 백슬래시를 2배로 만드는 표준 MS 인용 알고리즘 적용, (2) `%`를 `%%`로 이중화하거나 `cmd.exe`의 `argv`가 아닌 `execFile` + `windowsVerbatimArguments` 조합, 혹은 `claude.cmd`의 실제 경로를 resolve해 `shell:false`로 직접 실행하는 방식을 중장기적으로 검토(권장, 필수는 아님)

---

## 개선 권고사항

### 우선순위 높음 (PRD 불일치)
없음.

### 우선순위 중간 (TECH_SPEC 불일치 / 견고성)
1. `lib/claude-cli.ts`의 `quoteShellArg`에 (a) 닫는 따옴표 직전 백슬래시 2배 처리, (b) `%` 이스케이프 또는 회피 전략을 추가해 향후 시스템 프롬프트/모델 값 변경 시에도 안전하도록 견고화. (현재 실사용 데이터로는 재현되지 않으나, 방금 유사 계열 버그를 한 번 겪었던 영역이므로 선제적 보강 권장)
2. TECH_SPEC 4장의 "실패 단계 → '산출물 없음' 표시" 서술을 실제 구현(오류 메시지 표시)에 맞게 갱신.

### 우선순위 낮음 (품질/UX 개선, 선택)
1. `HistoryList`의 `div[role="button"]` + 중첩 `<button>` 구조를 네이티브 `<button>` 기반으로 단순화.
2. 히스토리 조회 시 `failedStage`를 활용해 실패/미실행 단계 배지를 "완료"와 구분 표시.
3. `lib/download.ts`에 방어적 try-catch 추가.
4. 더 이상 쓰이지 않는 `.env.local`의 `VERCEL_OIDC_TOKEN` 제거(보안 위생, 유출 위험은 낮음).

---

## 종합 판정

**약 96% ✅ PASS — 경미한 수정 후(또는 그대로) 배포 가능**

- Stage 1 (PRD): 15/15 수용 기준 PASS — 아키텍처 전환(Vercel AI Gateway → 로컬 Claude Code CLI subprocess) 이후에도 사용자 관점 기능 요구사항은 전부 그대로 충족됨.
- Stage 2 (TECH_SPEC): 파일 16/16, 타입 7/7, 신규 `lib/claude-cli.ts` 명세(CLI 인자/스트림 파싱/Windows 이스케이프 조건) 포함 함수·컴포넌트 시그니처 전부 일치. 오류 단계 표시 문구 1건만 문서-구현 간 경미한 서술 차이(기능 결함 아님).
- Stage 3 (코드 품질): 타입 안전성/에러 처리/하드코딩 배제/단일 책임 4개 항목 완전 PASS, 접근성은 경미한 개선 여지 있는 PASS. 특별 요청된 Windows subprocess 인자 이스케이프(`quoteShellArg`)는 **보고된 실제 버그(빈 문자열 인자 소실)를 정확히 수정했고 단순 큰따옴표 포함 케이스도 Windows 인자 파싱 규칙상 올바르게 동작**하지만, 트레일링 백슬래시·cmd.exe `%` 메타문자 등 범용 셸 이스케이프 관점의 잔여 엣지 케이스가 있어 PARTIAL로 판정. 현재 하드코딩된 프롬프트/기본 모델값 및 오늘 실제 e2e 테스트에서는 이 잔여 이슈가 트리거되지 않았으므로 즉시 배포를 막을 결함은 아니나, 중기적으로 보강 권장.
