# HANDOFF: SDD Runner

> 마지막 갱신: 2026-07-24
> 작성 목적: 다음 세션(다른 대화/다른 사람)이 이 프로젝트를 이어받을 때 처음부터 다시 파악하지 않도록 지금까지의 결정/구조/이슈를 정리해둔다.

## 1. 이게 뭔지 한 줄 요약

자연어 아이디어 한 줄을 입력하면 **Plan → Design → Build → Review**가 실시간 스트리밍으로 진행되는 웹 도구. LLM 호출은 API 키가 아니라 **이 컴퓨터에 로그인된 Claude Code CLI(OAuth/구독 세션)를 서버가 subprocess로 실행**해서 처리한다. 결과물을 실제 코드 구현으로 이어갈 수 있는 두 가지 방법(반자동/완전자동)도 갖추고 있다.

**중요한 전제**: 이 앱은 `claude` CLI가 설치되고 로그인된 **로컬 컴퓨터에서만** 동작한다. Vercel 등 클라우드에 배포하면 그 서버엔 로그인 세션이 없어서 전부 실패한다 — 배포는 이번 범위 밖이다.

## 2. 문서 위치

- `claudedocs/PRD.md` — 제품 요구사항 (기능 3개 + 이후 추가된 수용 기준들)
- `claudedocs/TECH_SPEC.md` — 기술 설계 (파일별 구현 명세, API 명세, 검증 매트릭스) — **가장 최신 정보는 항상 여기**
- `claudedocs/REVIEW_REPORT.md` — 초기 구현 완료 시점(AI Gateway 버전)의 QA 리포트. 이후 아키텍처가 여러 번 바뀌어서 지금은 일부 내용이 낡았다(§7 참고).
- 이 문서(`HANDOFF.md`)

## 3. 아키텍처 진화 과정 (왜 지금 이 모습인지)

처음엔 **Vercel AI Gateway**(API 키, 토큰당 과금)로 LLM을 호출하는 구조로 만들었다. 그런데:
1. 신용카드 미등록으로 Gateway가 403을 반환 → 사용자가 "클로드 코드 OAuth 방식으로 돌아가야 하지 않냐"고 요청
2. **로컬 `claude` CLI를 subprocess로 실행**하는 방식으로 전면 교체 (`ai`/`@ai-sdk/*` 패키지 완전히 제거)
3. 이후 "다운로드해서 직접 폴더 만들고 SDD 플로우 또 돌려야 하는" 번거로움 해결 요청 → **"구현용 폴더 생성"**(반자동) 추가
4. "한 번 승인받는 방식도 괜찮다"는 요청 → **"빌드 시작"**(완전자동, Bash 포함, `bypassPermissions`) 추가
5. 새로고침하면 "빌드 시작" 버튼이 사라지는 버그 발견 → 히스토리(localStorage)에 `scaffoldPath` 영속화로 수정

## 4. 핵심 실행 흐름 3단계

### 4-1. 파이프라인 실행 (기본 기능)
- 아이디어 입력 → `POST /api/pipeline` → `lib/claude-cli.ts`의 `runClaudeStage()`가 Plan/Design/Build/Review 4번을 **순차** 호출(각 단계는 `--tools ""`로 텍스트 전용, `--safe-mode`)
- SSE(`SSEEvent`: stage-start/chunk/done/error)로 실시간 스트리밍 → `components/PipelineRunner.tsx`가 4개 `StageCard`에 반영
- 완료되면(성공/실패 무관) **두 군데**에 저장됨:
  - 브라우저 `localStorage`(`lib/history.ts`, 키 `sdd-runner:history`) — `RunRecord`
  - 서버 디스크 `runs/[YYYYMMDD 요약]-랜덤8자/`(`lib/save-run.ts`) — plan/design/build/review.md + run.json

### 4-2. "구현용 폴더 생성" (반자동, `components/ScaffoldButton.tsx`)
- Plan+Design 산출물이 있으면 버튼 활성화 → `POST /api/scaffold` → `lib/scaffold-project.ts`가 `projects/[YYYYMMDD 요약]-랜덤8자/`에:
  - `claudedocs/PRD.md`(=plan), `TECH_SPEC.md`(=design), 있으면 `BUILD_NOTES.md`/`REVIEW_NOTES.md`
  - 빈 `src/`
  - **이 프로젝트의 `.claude/`(agents/commands/skills)를 통째로 복사** — 그래야 그 폴더에서 Claude Code 열었을 때 `/sdd-build`가 바로 인식됨
- 여기까진 코드 자동 작성 없음. 사람이 직접 그 폴더 열고 `/sdd-build` 실행 승인하며 진행 가능

### 4-3. "빌드 시작" (완전자동, `components/BuildRunner.tsx`)
- 구현용 폴더가 만들어지면 그 아래 나타남
- 클릭 → `window.confirm()` 위험 고지 → 확인 시 `POST /api/build`
- `lib/claude-cli.ts`의 `runClaudeBuild()`가 그 폴더에서 **도구 전체(Write/Edit/Read/Bash) + `--permission-mode bypassPermissions`**로 Claude Code를 승인 없이 실행 — claudedocs/PRD.md·TECH_SPEC.md를 Claude가 직접 읽고 실제 코드를 작성/실행
- 진행 로그(파일 생성, 명령 실행, 결과)를 `BuildEvent` SSE로 스트리밍 → 검은 배경 로그 패널에 표시
- **안전장치 3중**: ①`projects/` 하위인지 `path.resolve`+`realpath`로 검증(심볼릭 링크 우회도 방지) ②`claudedocs/PRD.md`+`TECH_SPEC.md` 실존 확인 ③버튼 클릭 시 확인창

## 5. 알아야 할 함정들 (다시 밟지 않도록)

1. **Windows에서 `child_process.spawn` + `shell:true`는 배열 인자를 이스케이프 없이 공백으로만 이어붙인다.** 빈 문자열 인자(`--tools ""`)가 통째로 사라져 뒤 플래그를 밀리게 하고, 공백 포함 인자(시스템 프롬프트)도 깨진다. → `lib/claude-cli.ts`의 `quoteShellArg()`가 MS CRT 인자 파싱 규칙대로 직접 이스케이프 처리함(win32에서만 적용).
2. **stdout/stderr를 청크마다 `Buffer#toString("utf8")` 하면 멀티바이트 문자(한글, 이모지)가 청크 경계에서 깨진다.** → `node:string_decoder`의 `StringDecoder`로 교체함(상태 유지하며 디코딩).
3. **Claude Code CLI 모델 슬러그는 점(`.`) 표기다.** `anthropic/claude-sonnet-4-5`(하이픈)는 틀렸고 `anthropic/claude-sonnet-4.5`가 맞다 — 이것도 처음엔 하이픈으로 잘못 넣었다가 발견해서 고쳤다. 지금은 아예 Claude Code CLI 자체의 `--model` 별칭(`"sonnet"` 등)을 쓰므로 이 문제와 무관해졌다(`lib/prompts.ts`의 `MODEL_ID`).
4. **`--output-format stream-json`은 `--verbose`가 없으면 에러난다.**
5. **`--safe-mode`는 CLAUDE.md/스킬/플러그인/훅/커스텀 명령을 끄지만 OAuth 인증과 기본 내장 도구는 그대로 동작한다.** (`--bare`는 반대로 OAuth를 꺼버리므로 이 프로젝트에선 쓰면 안 됨.)
6. **stream-json에서 tool_use의 완전한 `input`은 부분 JSON 델타(`input_json_delta`)를 직접 조립하지 않아도, 그 블록이 끝난 뒤 오는 집계된 `type:"assistant"` 이벤트의 `message.content[]`에 완성된 형태로 다시 온다.** `runClaudeBuild`는 이걸 이용해서 파싱을 단순화했다(`lib/claude-cli.ts`의 `describeToolUse`/`describeToolResult`).
7. **React state는 새로고침하면 사라진다.** "폴더 생성됨" 같은 결과는 반드시 `localStorage`(히스토리)에 박아둬야 새로고침/화면 전환에도 살아남는다(§4-2 참고, `RunRecord.scaffoldPath`).
8. **커밋에 실제 Vercel API 키가 한 번 채팅에 노출된 적 있음** — 그 키는 이미 사용해서 등록했지만, 이제 AI Gateway 자체를 안 쓰므로 무해하다. 그래도 찜찜하면 Vercel 대시보드에서 폐기 권장(사용자에게 안내했음, 실제로 폐기했는지는 미확인).

## 6. 로컬 실행 방법

```bash
npm install
npm run dev   # http://localhost:3000
```
`.env.local`엔 `SDD_RUNNER_MODEL`(선택, 기본 `"sonnet"`) 정도만 있으면 된다. 별도 API 키 불필요 — 터미널에서 `claude` 로그인이 되어 있어야 함.

이 컴퓨터는 `vercel link`로 `teamevople/sdd-workflow` 프로젝트에도 연결되어 있음(`.vercel/`, git엔 안 잡힘) — 하지만 지금 아키텍처에선 실제로 쓰이지 않는다(과거 AI Gateway 버전의 흔적). 제거해도 무방.

## 7. 남아있는 알려진 이슈 / 다음에 확인할 것

- **`claudedocs/REVIEW_REPORT.md`가 낡았다**: AI Gateway 버전 기준으로 작성된 리포트라 지금 코드(로컬 CLI 방식, 구현용 폴더 생성, 빌드 시작 기능)를 반영하지 않는다. 전체 재검증 리포트를 다시 뽑고 싶다면 `@reviewer`에게 현재 코드베이스 기준으로 새로 요청할 것.
- **cmd.exe `%` 메타문자 이스케이프는 안 함**: `quoteShellArg`가 리터럴 큰따옴표/백슬래시는 정확히 처리하지만 `%VAR%` 형태의 환경변수 확장은 방어하지 않는다. 다만 현재 이 인자로 들어가는 값(모델명, 시스템 프롬프트)은 전부 개발자가 고정한 문자열이라 사용자 입력이 도달하지 않는 경로라 실제 위험은 낮다(리뷰에서 확인됨, medium priority 보류 항목).
- **`빌드 시작`(bypassPermissions)은 진짜 샌드박스가 아니다**: Bash가 이 컴퓨터에서 그대로 실행된다. 경로/파일 존재 검증만으로 막고 있고, 컨테이너/VM 격리는 없다. 신뢰할 수 있는 스펙에서만 쓰라고 UI에 안내만 하는 수준.
- **GitHub 미푸시**: `https://github.com/picky-teamevople/sdd-runner` 저장소는 만들어져 있고 로컬 git(`git init` 완료, 6개 커밋)까지는 됐지만 `git push`는 아직 안 함. 사용자가 원할 때 진행하기로 함.
- **히스토리 UI에 "이미 구현용 폴더 있음" 표시는 없음**: `RunRecord.scaffoldPath`는 저장되지만, `HistoryList.tsx`는 아직 이를 시각적으로 표시하지 않는다(목록 항목 클릭 후 아래로 스크롤해야 보임). 작은 개선 여지.
- **동시 실행/부하 테스트 안 해봄**: 여러 파이프라인을 동시에 돌리거나, 빌드 중에 또 다른 빌드를 시작하는 경우의 동작은 검증되지 않았다.

## 8. Git 상태

로컬 저장소, `master` 브랜치, 6개 커밋 (오래된 순):
1. `ff94dbd` Initial commit (AI Gateway 버전 전체)
2. `4f1e8e5` 서버 디스크 자동 백업(runs/)
3. `e04e3bc` "구현용 폴더 생성" 기능
4. `1750d78` 폴더명 `[YYYYMMDD 요약]-랜덤8자` 형식으로 변경
5. `66feca9` "빌드 시작"(완전자동) 기능 + 안전장치 + UTF-8 디코딩 버그 수정
6. `fc6e8ac` scaffoldPath 히스토리 영속화 (새로고침 버그 수정)

원격(`picky-teamevople/sdd-runner`)엔 아직 푸시 안 함.
