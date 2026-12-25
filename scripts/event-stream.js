// scripts/event-stream.js
//
// Server-sent events, as Gemini and OpenAI stream their replies: one JSON object
// per `data:` line. A response without a readable body (a test double) is read
// as a single JSON reply so the same loop handles both.
export async function* readEvents(response) {
  if (!response.body?.getReader) {
    const body = await response.json().catch(() => ({}));
    for (const event of Array.isArray(body) ? body : [body]) yield event;
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const parse = (line) => {
    const data = line.startsWith('data:') ? line.slice(5).trim() : '';
    if (!data || data === '[DONE]') return null;
    try { return JSON.parse(data); } catch { return null; }
  };
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split(/\r?\n/);
    buffer = done ? '' : lines.pop();
    for (const line of lines) {
      const event = parse(line);
      if (event) yield event;
    }
    if (done) return;
  }
}
