import { Fragment } from "react";
import { modKey } from "@/lib/format";
import { tx } from "@/i18n";
import { Group } from "./layout";

export function KeyboardGroup() {
  return (
    <Group id="keyboard" title={tx("Keyboard")}>
      <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-[0.86rem]">
        {[
          ["Command palette: search, navigate, act", `${modKey} K`], ["New conversation", "⌥ N"], ["Toggle sidebar", `${modKey} \\`], ["Toggle context panel", `${modKey} .`],
          ["Focus message box", "/"], ["Send · new line", "Enter · Shift Enter"],
          ["Go to Core · Research · Knowledge · Connections", "g n · g r · g k · g g"],
          ["Go to Projects · Reminders · Focus · Opportunities", "g p · g t · g f · g o"],
          ["Go to Meetings · Operations · Chat · Settings", "g m · g w · g c · g s"],
          ["In a meeting: mute · camera", `${modKey} D · ${modKey} E`],
          ["Focus mode: pause or resume", "Space"],
          ["Voice: interrupt Orbital · end", "Space · Esc"],
        ].map(([a, b]) => (<Fragment key={a}><dt className="text-mute-bright">{a}</dt><dd><span className="kbd">{b}</span></dd></Fragment>))}
      </dl>
    </Group>
  );
}
