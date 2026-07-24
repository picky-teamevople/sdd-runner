import type { SSEEvent } from "@/types/pipeline";

export async function parseSSEStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: SSEEvent) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });

    let separatorIndex = buffer.indexOf("\n\n");
    while (separatorIndex !== -1) {
      const rawEvent = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);

      const dataLine = rawEvent
        .split("\n")
        .find((line) => line.startsWith("data: "));

      if (dataLine) {
        const jsonText = dataLine.slice("data: ".length);
        try {
          const event = JSON.parse(jsonText) as SSEEvent;
          onEvent(event);
        } catch {
          // 잘못된 형식의 이벤트는 무시한다.
        }
      }

      separatorIndex = buffer.indexOf("\n\n");
    }
  }
}
