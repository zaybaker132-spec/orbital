import type { Handler } from "./types.js";

/** Knowledge: link suggestions, extraction, duplicates and conflicts, freshness updates. */
export const knowledge: Handler[] = [
  {
    name: "links",
    when: (props) => props.includes("links"),
    reply: () => ({ links: [{ index: 0, relation: "supports", direction: "forward", confidence: 0.8, rationale: "Mock classification." }] }),
  },
  {
    name: "updates",
    when: (props) => props.includes("updates"),
    reply: (text) => {
      const ns = [...text.matchAll(/<source n="(\d+)"/g)].map((m) => Number(m[1]));
      return { updates: [{ item: 0, status: "updated", statement: "48% of small businesses used AI for scheduling in 2026.", value: "", quote: "", source_refs: [Math.max(...ns)], note: "A newer survey reports higher adoption." }] };
    },
  },
  {
    name: "concepts",
    when: (props) => props.includes("concepts") && props.includes("events"),
    reply: (text) => {
      const part = text.match(/<text>\n([\s\S]*?)\n<\/text>/)?.[1] ?? "";
      const sentences = part.split(/(?<=\.)\s+/).filter((x) => x.length > 20);
      const dated = sentences.find((x) => /\b(19|20)\d{2}\b/.test(x));
      const figure = sentences.find((x) => /\d+%/.test(x));
      return {
        concepts: [{ name: "Booking software", definition: "Software salons use to take appointments." }, { name: "No-shows", definition: "Clients who miss appointments." }],
        evidence: [
          ...(figure ? [{ statement: figure, kind: "statistic", quote: figure }] : []),
          { statement: "An invented claim", kind: "fact", quote: "This sentence is not in the text at all." },
        ],
        events: dated ? [{ date_text: dated.match(/\b(19|20)\d{2}\b/)![0], iso_date: dated.match(/\b(19|20)\d{2}\b/)![0], event: dated.slice(0, 80), quote: dated }] : [],
        relations: [{ subject: "Booking software", relation: "reduces", object: "No-shows", quote: sentences.find((x) => /reduce/i.test(x)) ?? "missing quote that is not present" }],
      };
    },
  },
  {
    name: "pairs",
    when: (props) => props.includes("pairs"),
    reply: (text) => {
      const pairs = [...text.matchAll(/(\d+)\. A \(saved [^)]*\): (.*)\n\s+B \(saved [^)]*\): (.*)/g)];
      return { pairs: pairs.map((m) => {
        const neg = (x: string) => /no longer|not\b/i.test(x);
        return neg(m[2]) !== neg(m[3])
          ? { i: Number(m[1]), verdict: "conflict", explanation: "One says they work from the London office; the other says they no longer do.", likely_current: neg(m[3]) ? "b" : "a" }
          : { i: Number(m[1]), verdict: "compatible", explanation: "Both can be true.", likely_current: "unknown" };
      }) };
    },
  },
];
