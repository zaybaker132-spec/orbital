import type { Handler } from "./types.js";

/** Projects, opportunities, automations and briefings. */
export const plans: Handler[] = [
  {
    name: "opportunities",
    when: (props) => props.includes("opportunities"),
    reply: () => {
      return { opportunities: [{ title: "AI booking assistant for salons", area: "software_product", explanation: "Automate bookings.", why_identified: "Your goal [M1] and skills.", memory_refs: ["M1"], source_refs: ["S1"], problem: "Missed bookings.", business_model: "Subscription.", difficulty: "moderate", resources: "Time.", risks: "Competition.", next_action: "Interview 5 salon owners.", uncertainty: "Willingness to pay." }] };
    },
  },
  {
    name: "milestones",
    when: (props) => props.includes("milestones"),
    reply: () => ({ goals: "Validate then build.", milestones: [{ title: "Validate", tasks: ["Interview 5 owners", "Map competitors"] }] }),
  },
  {
    name: "assessment",
    when: (props) => props.includes("assessment"),
    reply: () => {
      const blank = { project_ref: "", task_title: "", note_body: "", research_question: "", message_text: "" };
      return { assessment: "Pipeline needs follow-ups.", actions: [
        { ...blank, kind: "create_task", title: "Follow up with three warm leads", rationale: "Objective is pipeline.", project_ref: "P1", task_title: "Follow up with three warm leads" },
        { ...blank, kind: "start_research", title: "Research competitor pricing", rationale: "Pricing unknown.", research_question: "What do salon booking tools charge?" },
        { ...blank, kind: "send_message", title: "Weekly pipeline nudge", rationale: "Keep the team aligned.", message_text: "Reminder: log every lead this week." },
      ] };
    },
  },
  {
    name: "headline",
    when: (props) => props.includes("headline"),
    reply: () => ({ headline: "Quiet day", summary_markdown: "Two documents were added.", needs_attention: ["Review pending approvals"] }),
  },
  {
    name: "where_you_left_off",
    when: (props) => props.includes("where_you_left_off"),
    reply: () => ({ where_you_left_off: "You finished interviews.", suggested_next_steps: ["Prototype"], open_questions: ["Pricing?"] }),
  },
];
