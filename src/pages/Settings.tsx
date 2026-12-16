import { useEffect, useState } from "react";
import { useApp } from "@/state/app";
import { toast, toastError } from "@/state/ui";
import { PageHeader } from "@/components/ui";
import { tx } from "@/i18n";
import { PlanSettings, usePlan } from "@/components/Plan";
import { takeOAuthReturn } from "@/components/OAuthButtons";
import { Group, Row } from "./settings/layout";
import { AccountGroup, DeleteAccount } from "./settings/Account";
import { SecurityGroup } from "./settings/Security";
import { WorkspaceGroup } from "./settings/Workspace";
import { AiGroup } from "./settings/Ai";
import { AnswerStyleGroup } from "./settings/AnswerStyle";
import { VoiceGroup } from "./settings/Voice";
import { RemindersGroup } from "./settings/Reminders";
import { AppearanceGroup } from "./settings/Appearance";
import { EnvironmentGroup } from "./settings/Environment";
import { LanguageGroup } from "./settings/Language";
import { MeetingsGroup } from "./settings/Meetings";
import { ToolsGroup } from "./settings/Tools";
import { KeyboardGroup } from "./settings/Keyboard";
import { DataGroup } from "./settings/Data";
import { AboutGroup } from "./settings/About";
import { ServerStatus, WaitlistGroup } from "./settings/Admin";

/** Settings: the section list and their order. Each section lives in its own file under ./settings. */
const SECTIONS = [
  ["account", "Account"], ["security", "Security"], ["workspace", "Workspace"], ["ai", "AI & research"], ["answers", "How Orbital answers you"], ["voice", "Voice"], ["reminders", "Reminders & focus"],
  ["appearance", "Appearance"], ["environment", "Your environment"], ["language", "Language"], ["meetings", "Meetings"], ["tools", "Desktop & web clipper"], ["keyboard", "Keyboard"], ["data", "Your data"], ["about", "About"],
] as const;

export function SettingsPage() {
  const { setPrefs, serverAdmin } = useApp();
  // Back from confirming with Google/Apple to delete the account: reopen the dialog, now confirmed.
  const [deleting, setDeleting] = useState(() => { const r = takeOAuthReturn(); return !!r.reauth && r.then === "delete"; });
  const planEnabled = !!usePlan()?.enabled;
  const save = (p: any) => setPrefs(p).then(() => toast(tx("Saved"))).catch(toastError);
  // Links like /settings#ai open on that section.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 150);
  }, []);
  return (
    <div className="h-full overflow-y-auto">
      <PageHeader title={tx("Settings")} />
      <div className="flex gap-10 px-8 pb-20">
        <nav aria-label={tx("Settings sections")} className="sticky top-4 hidden h-fit w-44 shrink-0 lg:block">
          <ul className="space-y-px">
            {[...(planEnabled ? [["plan", "Plan"] as const] : []), ...SECTIONS, ...(serverAdmin ? [["waitlist", "Waitlist"] as const, ["server", "Server status"] as const] : [])].map(([id, label]) => (
              <li key={id}><a href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                className="block rounded-lg px-3 py-1.5 text-[0.84rem] text-mute transition-colors hover:bg-white/[0.04] hover:text-white">{tx(label)}</a></li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 max-w-[760px] flex-1 space-y-12">
          <PlanSettings Group={Group} Row={Row} />
          <AccountGroup />
          <SecurityGroup />
          <WorkspaceGroup />

          <AiGroup save={save} />

          <AnswerStyleGroup />

          <VoiceGroup save={save} />

          <RemindersGroup save={save} />

          <AppearanceGroup save={save} />

          <EnvironmentGroup />

          <LanguageGroup />

          <MeetingsGroup />

          <ToolsGroup />

          <KeyboardGroup />

          <DataGroup onDelete={() => setDeleting(true)} />

          <AboutGroup />

          <WaitlistGroup />
          <ServerStatus />
        </div>
      </div>
      <DeleteAccount open={deleting} onClose={() => setDeleting(false)} />
    </div>
  );
}
