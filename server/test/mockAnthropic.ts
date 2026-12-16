import http from "node:http";
import { structured as reply } from "./mockAI/index.js";

/**
 * TEST-ONLY deterministic stand-in for the Anthropic Messages API, so the AI pipeline
 * (streaming, structured outputs, web-search citations) can be exercised through the real SDK
 * in CI without network access or credentials. Never used by the application at runtime.
 */
export interface MockCall { body: any; headers: http.IncomingHttpHeaders }

let currentModel = "mock";
const msg = (content: any[], stop = "end_turn") => ({
  id: `msg_${Math.random().toString(36).slice(2)}`, type: "message", role: "assistant", model: currentModel,
  content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
});

const WEB_SOURCE = { url: "https://example.org/small-business-ai-2025", title: "Small Business AI Adoption 2025", cited: "In 2025, 42% of small businesses used AI tools for scheduling and customer communication." };

function userText(body: any): string {
  const last = body.messages?.[body.messages.length - 1];
  return typeof last?.content === "string" ? last.content : (last?.content ?? []).map((b: any) => b.text ?? "").join("");
}

export function startMockAnthropic(): Promise<{ url: string; calls: MockCall[]; close: () => void }> {
  const calls: MockCall[] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      currentModel = body.model || "mock";
      calls.push({ body, headers: req.headers });
      if (body.tools?.some((t: any) => t.name === "web_search")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify(msg([
          { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "q" } },
          { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: WEB_SOURCE.url, title: WEB_SOURCE.title, encrypted_content: "x", page_age: "March 2025" }] },
          { type: "text", text: "Adoption is rising.", citations: [{ type: "web_search_result_location", url: WEB_SOURCE.url, title: WEB_SOURCE.title, cited_text: WEB_SOURCE.cited, encrypted_index: "x" }] },
        ])));
      }
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        const send = (type: string, data: any) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        send("message_start", { message: { ...msg([], null as any), content: [] } });
        send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        const chunks = body.output_config?.format ? [JSON.stringify(reply(body, userText(body)))] : ["Based on your goal [M1], ", "here is a grounded answer."];
        for (const t of chunks) send("content_block_delta", { index: 0, delta: { type: "text_delta", text: t } });
        send("content_block_stop", { index: 0 });
        send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 12 } });
        send("message_stop", {});
        return res.end();
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(msg([{ type: "text", text: JSON.stringify(reply(body, userText(body))) }])));
    });
  });
  return new Promise((resolve) => server.listen(0, () => {
    const a = server.address();
    resolve({ url: `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`, calls, close: () => server.close() });
  }));
}
