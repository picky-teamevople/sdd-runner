export function encodeSSE<T>(event: T): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
