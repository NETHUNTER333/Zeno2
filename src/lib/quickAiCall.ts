import { getAuthHeaders } from './firebase';

/** Calls /api/chat using the exact validated messages schema and handles both JSON and SSE streams. */
export async function callQuickChatAi(params: {
  prompt: string;
  systemPrompt?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<string> {
  let headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const authHeaders = await getAuthHeaders();
    headers = { ...headers, ...authHeaders };
  } catch {}

  const messages = [
    ...(params.history || []).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: params.prompt },
  ];

  const res = await fetch('/api/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      messages,
      systemPrompt: params.systemPrompt || undefined,
      webSearch: false,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Chat request failed (${res.status})`);
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let assembled = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const obj = JSON.parse(payload);
          if (typeof obj.delta === 'string') assembled += obj.delta;
          else if (typeof obj.text === 'string' && !obj.delta) assembled = obj.text;
          else if (typeof obj.content === 'string') assembled += obj.content;
          else if (typeof obj.response === 'string') assembled = obj.response;
          else if (typeof obj.choices?.[0]?.delta?.content === 'string') {
            assembled += obj.choices[0].delta.content;
          }
        } catch {}
      }
    }
    return assembled.trim();
  }

  const data = await res.json();
  return String(
    data?.text ||
      data?.response ||
      data?.content ||
      data?.message?.content ||
      data?.choices?.[0]?.message?.content ||
      ''
  ).trim();
}
