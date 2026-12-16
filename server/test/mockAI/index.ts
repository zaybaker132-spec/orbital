import type { Handler } from "./types.js";
import { theses } from "./theses.js";
import { chat } from "./chat.js";
import { knowledge } from "./knowledge.js";
import { research } from "./research.js";
import { plans } from "./plans.js";

const all = new Map([...theses, ...chat, ...knowledge, ...research, ...plans].map((h) => [h.name, h]));

/**
 * The first handler whose \`when\` matches answers, so the order matters where schemas share a field
 * (a thesis also has a \`title\`; a hypothesis test is a research report with a \`verdict\`).
 */
const ORDER = [
  "points",
  "reviews",
  "lesson",
  "memories",
  "title",
  "links",
  "positions",
  "for_queries",
  "assessments",
  "updates",
  "concepts",
  "pairs",
  "subquestions",
  "executive_summary",
  "opportunities",
  "gaps",
  "milestones",
  "assessment",
  "headline",
  "where_you_left_off",
];

export const HANDLERS: Handler[] = ORDER.map((n) => all.get(n)!);
if (all.size !== HANDLERS.length) throw new Error("mockAI: every handler must be listed in ORDER");

/** The canned structured reply for a request, or {} when nothing matches. */
export function structured(body: any, text: string): unknown {
  const props = Object.keys(body.output_config?.format?.schema?.properties ?? {});
  return HANDLERS.find((h) => h.when(props))?.reply(text, props) ?? {};
}
