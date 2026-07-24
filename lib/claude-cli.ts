import { spawn } from "node:child_process";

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

    const child = spawn(
      CLAUDE_COMMAND,
      USE_SHELL ? rawArgs.map(quoteShellArg) : rawArgs,
      {
        cwd,
        shell: USE_SHELL,
        stdio: ["pipe", "pipe", "pipe"],
      }
    );

    let stdoutBuffer = "";
    let stderrBuffer = "";
    const textBlockIndices = new Set<number>();
    let finalResult: { isError: boolean; text: string } | null = null;

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");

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
      stderrBuffer += chunk.toString("utf8");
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
