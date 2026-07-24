import type { SSEEvent } from "@/types/pipeline";

export function encodeSSE(event: SSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
