import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

const CLAUDE_COMMAND = "claude";
const USE_SHELL = process.platform === "win32";

// Node의 child_process.spawn은 shell:true일 때 배열 인자를 이스케이프 없이 공백으로만
// 이어붙인다. 이 때문에 빈 문자열 인자("--tools" 값으로 쓰는 "")가 통째로 사라져 뒤따르는
// 플래그를 밀리게 만들고, 공백이 포함된 인자(시스템 프롬프트 등)도 깨진다. Windows(cmd.exe)
// 규칙에 맞춰 직접 따옴표 처리를 해준다.
function quoteShellArg(arg: string): string {
  if (arg === "") {
    return '""';
  }
  if (!/[\s"]/.test(arg)) {
    return arg;
  }

  // MS CRT 인자 파싱 규칙: 리터럴 큰따옴표 앞의 백슬래시는 2배 + 1개로, 인자 끝(닫는
  // 따옴표 직전)의 백슬래시는 2배로 늘려야 한다. 단순 치환(`"` -> `\"`)만 하면 백슬래시로
  // 끝나는 인자에서 닫는 따옴표가 이스케이프되어 인자 경계가 깨진다.
  let result = "";
  let backslashCount = 0;
  for (const char of arg) {
    if (char === "\\") {
      backslashCount += 1;
      continue;
    }
    if (char === '"') {
      result += "\\".repeat(backslashCount * 2 + 1) + '"';
      backslashCount = 0;
      continue;
    }
    result += "\\".repeat(backslashCount) + char;
    backslashCount = 0;
  }
  result += "\\".repeat(backslashCount * 2);

  return `"${result}"`;
}

function spawnClaude(args: string[], cwd: string) {
  return spawn(CLAUDE_COMMAND, USE_SHELL ? args.map(quoteShellArg) : args, {
    cwd,
    shell: USE_SHELL,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export interface RunClaudeStageOptions {
  prompt: string;
  systemPrompt: string;
  model: string;
  cwd: string;
  onTextDelta: (delta: string) => void;
}

export interface RunClaudeStageResult {
  fullText: string;
}

interface StreamJsonLine {
  type: string;
  event?: {
    type: string;
    index?: number;
    content_block?: { type: string };
    delta?: { type: string; text?: string };
  };
  is_error?: boolean;
  result?: unknown;
}

// Claude Code CLI가 --no-session-persistence 사용 시 세션 상태를 저장하지 않으므로,
// 각 단계 호출은 서로 독립적인 프로세스로 실행되고 이전 단계 맥락은 prompt 문자열로 직접 전달한다.
export function runClaudeStage(
  options: RunClaudeStageOptions
): Promise<RunClaudeStageResult> {
  const { prompt, systemPrompt, model, cwd, onTextDelta } = options;

  return new Promise((resolve, reject) => {
    const rawArgs = [
      "-p",
      "--safe-mode",
      "--output-format",
      "stream-json",
      "--include-partial-messages",
      "--verbose",
      "--tools",
      "",
      "--no-session-persistence",
      "--model",
      model,
      "--system-prompt",
      systemPrompt,
    ];

    const child = spawnClaude(rawArgs, cwd);

    let stdoutBuffer = "";
    let stderrBuffer = "";
    const textBlockIndices = new Set<number>();
    let finalResult: { isError: boolean; text: string } | null = null;
    // 청크가 멀티바이트 UTF-8 문자(한글, 이모지 등) 중간에서 잘려 들어올 수 있으므로,
    // 매 청크마다 독립적으로 toString("utf8")하면 그 경계에서 글자가 깨진다. StringDecoder는
    // 잘린 바이트를 내부에 들고 있다가 다음 청크와 합쳐 올바르게 디코딩한다.
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += stdoutDecoder.write(chunk);

      let newlineIndex = stdoutBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = stdoutBuffer.slice(0, newlineIndex).trim();
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
        newlineIndex = stdoutBuffer.indexOf("\n");

        if (line === "") {
          continue;
        }

        let parsed: StreamJsonLine;
        try {
          parsed = JSON.parse(line) as StreamJsonLine;
        } catch {
          continue;
        }

        if (parsed.type === "stream_event" && parsed.event) {
          const event = parsed.event;
          if (
            event.type === "content_block_start" &&
            typeof event.index === "number" &&
            event.content_block?.type === "text"
          ) {
            textBlockIndices.add(event.index);
          } else if (
            event.type === "content_block_delta" &&
            typeof event.index === "number" &&
            event.delta?.type === "text_delta" &&
            textBlockIndices.has(event.index) &&
            typeof event.delta.text === "string"
          ) {
            onTextDelta(event.delta.text);
          }
        } else if (parsed.type === "result") {
          finalResult = {
            isError: Boolean(parsed.is_error),
            text: typeof parsed.result === "string" ? parsed.result : "",
          };
        }
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrBuffer += stderrDecoder.write(chunk);
    });

    child.on("error", (error) => {
      reject(
        new Error(
          `Claude Code CLI를 실행할 수 없습니다: ${error.message}. PATH에 'claude' 명령이 설치되어 있는지 확인하세요.`
        )
      );
    });

    child.on("close", (exitCode) => {
      if (finalResult && !finalResult.isError) {
        resolve({ fullText: finalResult.text });
        return;
      }

      const message =
        (finalResult && finalResult.text) ||
        stderrBuffer.trim() ||
        `Claude Code CLI가 종료 코드 ${exitCode}로 실패했습니다.`;
      reject(new Error(message));
    });

    child.stdin.write(prompt, "utf8");
    child.stdin.end();
  });
}

export interface RunClaudeBuildOptions {
  prompt: string;
  systemPrompt: string;
  model: string;
  cwd: string;
  onLog: (message: string) => void;
}

export interface RunClaudeBuildResult {
  summary: string;
}

interface ToolUseContentBlock {
  type: "tool_use";
  name: string;
  input?: Record<string, unknown>;
}

interface TextContentBlock {
  type: "text";
  text: string;
}

interface ToolResultContentBlock {
  type: "tool_result";
  content?: unknown;
  is_error?: boolean;
}

interface AssistantStreamLine {
  type: "assistant";
  message?: { content?: Array<TextContentBlock | ToolUseContentBlock | { type: string }> };
}

interface UserStreamLine {
  type: "user";
  message?: { content?: Array<ToolResultContentBlock | { type: string }> };
  tool_use_result?: { stdout?: string; stderr?: string };
}

interface ResultStreamLine {
  type: "result";
  is_error?: boolean;
  result?: unknown;
}

type BuildStreamLine =
  | AssistantStreamLine
  | UserStreamLine
  | ResultStreamLine
  | { type: string };

function truncate(text: string, maxLength = 400): string {
  const trimmed = text.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}…` : trimmed;
}

function describeToolUse(name: string, input: Record<string, unknown> | undefined): string {
  const filePath = typeof input?.file_path === "string" ? input.file_path : undefined;
  const command = typeof input?.command === "string" ? input.command : undefined;

  switch (name) {
    case "Write":
      return `📝 파일 생성: ${filePath ?? "?"}`;
    case "Edit":
      return `✏️ 파일 수정: ${filePath ?? "?"}`;
    case "Read":
      return `📖 파일 읽기: ${filePath ?? "?"}`;
    case "Bash":
      return `🔧 명령 실행: ${command ?? "?"}`;
    default:
      return `🔹 ${name} 실행`;
  }
}

function describeToolResult(
  block: ToolResultContentBlock,
  toolUseResult: { stdout?: string; stderr?: string } | undefined
): string {
  const raw =
    typeof block.content === "string"
      ? block.content
      : toolUseResult?.stdout || toolUseResult?.stderr || "";
  const text = truncate(raw);

  if (block.is_error) {
    return `❌ 오류: ${text || "알 수 없는 오류"}`;
  }
  return text ? `✅ 완료: ${text}` : "✅ 완료";
}

// runClaudeStage와 달리 도구(Write/Edit/Bash/Read 등 기본 도구 전부)를 켜고
// --permission-mode bypassPermissions로 실행해, 사람의 매 단계 승인 없이 실제 파일 생성/수정과
// 명령 실행까지 한 번에 진행한다. 진행 상황은 stream-json의 집계된 "assistant"/"user" 이벤트에서
// 완성된 텍스트/tool_use/tool_result 블록만 뽑아 사람이 읽을 수 있는 로그 줄로 변환해 전달한다
// (부분 JSON 델타는 무시 — 도구 입력은 블록이 끝나야 완전한 형태로 온다).
export function runClaudeBuild(
  options: RunClaudeBuildOptions
): Promise<RunClaudeBuildResult> {
  const { prompt, systemPrompt, model, cwd, onLog } = options;

  return new Promise((resolve, reject) => {
    const rawArgs = [
      "-p",
      "--safe-mode",
      "--output-format",
      "stream-json",
      "--include-partial-messages",
      "--verbose",
      "--permission-mode",
      "bypassPermissions",
      "--no-session-persistence",
      "--model",
      model,
      "--system-prompt",
      systemPrompt,
    ];

    const child = spawnClaude(rawArgs, cwd);

    let stdoutBuffer = "";
    let stderrBuffer = "";
    let finalResult: { isError: boolean; text: string } | null = null;
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += stdoutDecoder.write(chunk);

      let newlineIndex = stdoutBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = stdoutBuffer.slice(0, newlineIndex).trim();
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
        newlineIndex = stdoutBuffer.indexOf("\n");

        if (line === "") {
          continue;
        }

        let parsed: BuildStreamLine;
        try {
          parsed = JSON.parse(line) as BuildStreamLine;
        } catch {
          continue;
        }

        if (parsed.type === "assistant") {
          const content = (parsed as AssistantStreamLine).message?.content ?? [];
          for (const block of content) {
            if (block.type === "text" && "text" in block && block.text) {
              onLog(block.text);
            } else if (block.type === "tool_use" && "name" in block) {
              onLog(describeToolUse(block.name, block.input));
            }
          }
        } else if (parsed.type === "user") {
          const line_ = parsed as UserStreamLine;
          const content = line_.message?.content ?? [];
          for (const block of content) {
            if (block.type === "tool_result") {
              onLog(
                describeToolResult(
                  block as ToolResultContentBlock,
                  line_.tool_use_result
                )
              );
            }
          }
        } else if (parsed.type === "result") {
          const resultLine = parsed as ResultStreamLine;
          finalResult = {
            isError: Boolean(resultLine.is_error),
            text: typeof resultLine.result === "string" ? resultLine.result : "",
          };
        }
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrBuffer += stderrDecoder.write(chunk);
    });

    child.on("error", (error) => {
      reject(
        new Error(
          `Claude Code CLI를 실행할 수 없습니다: ${error.message}. PATH에 'claude' 명령이 설치되어 있는지 확인하세요.`
        )
      );
    });

    child.on("close", (exitCode) => {
      if (finalResult && !finalResult.isError) {
        resolve({ summary: finalResult.text });
        return;
      }

      const message =
        (finalResult && finalResult.text) ||
        stderrBuffer.trim() ||
        `Claude Code CLI가 종료 코드 ${exitCode}로 실패했습니다.`;
      reject(new Error(message));
    });

    child.stdin.write(prompt, "utf8");
    child.stdin.end();
  });
}
