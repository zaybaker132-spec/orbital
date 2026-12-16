import type { Handler } from "./types.js";

/** Chat: answer preferences, memories, conversation titles, knowledge gaps. */
export const chat: Handler[] = [
  {
    name: "lesson",
    when: (props) => props.includes("lesson"),
    reply: (text) => {
      const next = text.match(/<next_message>([\s\S]*?)<\/next_message>/)?.[1] ?? "";
      const existing = text.match(/Existing preferences:\n([\s\S]*?)\n\n/)?.[1] ?? "";
      if (/cite|citation/i.test(next)) {
        const line = existing.split("\n").findIndex((l) => /\bcit(e|ation)/i.test(l));
        return { lesson: { rule: "When giving a quotation, also give a ready-to-use in-text citation in parentheses and the full reference.", topic: "quotes", kind: "implied", same_as: line >= 0 && existing !== "(none)" ? line + 1 : null } };
      }
      if (/from now on/i.test(next)) return { lesson: { rule: "Start every answer with a one-line summary <b>in bold</b>.", topic: "", kind: "stated", same_as: null } };
      return { lesson: null };
    },
  },
  {
    name: "memories",
    when: (props) => props.includes("memories"),
    reply: (text) => {
      const said = text.match(/<user>([\s\S]*?)<\/user>/)?.[1] ?? "";
      const evidence = said.split(/[.!?]/)[0].trim();
      return { memories: evidence.length > 10 ? [{ content: `User said: ${evidence}`, category: "goal", evidence, confidence: 0.9, importance: 0.7, reason: "Stated goal." }] : [] };
    },
  },
  {
    name: "title",
    when: (props) => props.includes("title"),
    reply: () => ({ title: "Mock conversation title" }),
  },
  {
    name: "gaps",
    when: (props) => props.includes("gaps"),
    reply: () => ({ gaps: [{ question: "What do salons pay for scheduling tools today?", why: "Pricing." }] }),
  },
];
