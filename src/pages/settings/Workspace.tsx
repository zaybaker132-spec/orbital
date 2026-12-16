import { Link } from "react-router-dom";
import { useApp } from "@/state/app";
import { tx } from "@/i18n";
import { Group, Row } from "./layout";

export function WorkspaceGroup() {
  const { workspace, workspaces } = useApp();
  if (!workspace) return null;
  const business = workspace.kind === "business";
  return (
    <Group id="workspace" title={tx("Workspace")} description={business ? tx("A shared workspace: knowledge, research and projects are shared with its members; each person's conversations, reminders and focus sessions stay private.") : tx("Your personal workspace is private to you.")}>
      <Row label={tx("Current")}>{workspace.name} <span className="ml-2 text-[0.76rem] text-mute">{business ? tx("Business · you are {role}", { role: workspace.role }) : tx("Personal")}</span></Row>
      <Row label={tx("Workspaces")}>{workspaces.length} {tx("· switch from the menu at the top of the sidebar")}</Row>
      {business && (
        <Row label={tx("Team & business")}>
          <Link to="/team" className="text-white/85 underline decoration-white/20 hover:text-white">{tx("Members, roles, invites, business context, API & integrations, audit log →")}</Link>
          <p className="mt-1"><Link to="/operations" className="text-[0.8rem] text-mute underline decoration-white/20 hover:text-white">{tx("Automations, approvals and connectors →")}</Link></p>
        </Row>
      )}
      {!business && <Row label={tx("For a team")}><span className="text-mute">{tx("Create a business workspace from the workspace menu to share knowledge with a team and run automations.")}</span></Row>}
    </Group>
  );
}

/** What needs an AI provider, at a glance. */
/** This workspace's AI use this month (admins); server admins also see every workspace. */
