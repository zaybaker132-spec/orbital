import type { Handler } from "./types.js";

/** Theses: writing and reviewing what's good, bad and needs work. */
export const theses: Handler[] = [
  {
    name: "points",
    when: (props) => props.includes("points") && props.includes("statement"),
    reply: (text) => {
      const ref = text.match(/\[(P1|T1|D0|M1|K1|D1)\]/)?.[1] ?? "X9";
      const revisit = /An earlier version/.test(text);
      return { title: "Mock thesis", statement: "Mostly on track, with a few loose ends.", fixed: revisit ? [1] : [],
        points: [
          { kind: "good", text: "Clear goals", detail: "The goals are written down.", refs: [ref, "Z99"], same_as: revisit ? 0 : null },
          { kind: "bad", text: "Overdue work", detail: "A task slipped.", refs: [ref], same_as: null },
          { kind: "work", text: "Set a deadline", detail: "Nothing is dated.", refs: [], same_as: null },
        ] };
    },
  },
  {
    name: "reviews",
    when: (props) => props.includes("reviews") && props.includes("missing"),
    reply: (text) => {
      return { overall: "Half of it holds up.", reviews: [{ index: 0, verdict: "supported", note: "Backed by the notes.", refs: [] }, { index: 1, verdict: "unsupported", note: "Nothing shows this.", refs: [] }],
        missing: [{ kind: "work", text: "Mock missing point", detail: "Left out.", refs: [] }] };
    },
  },
];
