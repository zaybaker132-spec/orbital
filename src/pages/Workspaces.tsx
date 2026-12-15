import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Building2, Check, Link2, Lock, Plus, User, Users } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { useApp, type Workspace } from "@/state/app";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Input, PageHeader, cx } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { tx } from "@/i18n";

/** What the server reports about each workspace for this chooser. */
type Summary = Workspace & { members: number; items: number; projects: number; last_active: string | null };

const roleLabel = (r: Workspace["role"]) => ({ owner: tx("Owner"), admin: tx("Admin"), member: tx("Member"), viewer: tx("Viewer") })[r] ?? r;

/** Accepts a whole invite link (…/invite/<token>) or just the token. */
export function inviteToken(input: string) {
  const s = input.trim();
  const m = /\/invite\/([A-Za-z0-9_-]+)/.exec(s);
  return m ? m[1] : /^[A-Za-z0-9_-]{10,200}$/.test(s) ? s : "";
}

/**
 * Choose which space to work in: your private workspace, or a team workspace shared with others.
 * Everything you create belongs to the workspace you are in, so each team's work stays together.
 */
export function WorkspacesPage() {
  const { workspace, switchWorkspace, refreshWorkspaces } = useApp();
  const { data, loading } = useResource<Summary[]>("/workspaces");
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);

  const open = (id: string) => { switchWorkspace(id); navigate("/"); };
  const create = async () => {
    setBusy(true);
    try {
      const w = await api.post("/workspaces", { name: name.trim() });
      await refreshWorkspaces();
      invalidate("/workspaces");
      setCreating(false); setName("");
      switchWorkspace(w.id);
      toast(tx("Created {name}. Invite your team next.", { name: w.name }));
      navigate("/team");
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const join = async () => {
    const token = inviteToken(link);
    if (!token) return toast(tx("That doesn't look like an invite link."));
    setBusy(true);
    try {
      const w = await api.post("/invites/accept", { token });
      await refreshWorkspaces();
      invalidate("/workspaces");
      setLink("");
      switchWorkspace(w.id);
      toast(tx("You joined {name} as {role}", { name: w.name, role: w.role }));
      navigate("/");
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };

  const list = data ?? [];
  return (
    <div className="h-full overflow-y-auto pb-16">
      <PageHeader title={tx("Workspaces")} subtitle={tx("Choose where to work. Each workspace keeps its own knowledge, projects and research, so a team's work stays in one place.")} />
      <div className="mx-8 grid max-w-5xl gap-3 sm:grid-cols-2 xl:grid-cols-3" role="list" aria-busy={loading}>
        {loading && !list.length && [0, 1].map((i) => <div key={i} className="h-44 animate-pulse rounded-xl border border-line bg-white/[0.02]" />)}
        {list.map((w) => {
          const team = w.kind === "business";
          const current = w.id === workspace?.id;
          const Icon = team ? Building2 : User;
          return (
            <div role="listitem" key={w.id}>
              <button onClick={() => open(w.id)} aria-current={current ? "true" : undefined}
                className={cx("group flex h-full w-full flex-col rounded-xl border p-4 text-left transition-colors",
                  current ? "border-white/30 bg-white/[0.05]" : "border-line hover:border-line-strong hover:bg-white/[0.03]")}>
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-white/[0.03]"><Icon size={16} strokeWidth={1.6} className="text-mute-bright" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.95rem] text-white">{w.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-mute">
                      {team ? <><Users size={11} /> {w.members === 1 ? tx("Team · {n} member", { n: w.members }) : tx("Team · {n} members", { n: w.members })}</> : <><Lock size={11} /> {tx("Private · only you")}</>}
                    </span>
                  </span>
                  {current ? <Badge tone="ok"><Check size={11} />{tx("Current")}</Badge> : team && <Badge>{roleLabel(w.role)}</Badge>}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-[0.78rem]">
                  <div><dt className="text-mute">{tx("Knowledge")}</dt><dd className="text-white">{w.items === 1 ? tx("{n} item", { n: w.items }) : tx("{n} items", { n: w.items })}</dd></div>
                  <div><dt className="text-mute">{tx("Projects")}</dt><dd className="text-white">{w.projects}</dd></div>
                </dl>
                <div className="mt-auto flex items-center justify-between pt-4 text-[0.75rem] text-mute">
                  <span>{w.last_active ? tx("Active {when}", { when: timeAgo(w.last_active) }) : tx("Nothing here yet")}</span>
                  {!current && <span className="flex items-center gap-1 text-mute-bright group-hover:text-white">{tx("Open")} <ArrowRight size={12} /></span>}
                </div>
              </button>
            </div>
          );
        })}
        {!loading && (
          <div role="listitem" className="flex flex-col rounded-xl border border-dashed border-line-strong p-4">
            {creating ? (
              <>
                <span className="text-[0.95rem] text-white">{tx("New team workspace")}</span>
                <p className="mt-1 text-[0.78rem] leading-relaxed text-mute">{tx("Shared knowledge, projects and research for a company or team. Conversations stay private to each person.")}</p>
                <Input autoFocus className="mt-3" placeholder={tx("Company or team name")} value={name} onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) create(); if (e.key === "Escape") setCreating(false); }} aria-label={tx("Workspace name")} maxLength={80} />
                <div className="mt-3 flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>{tx("Cancel")}</Button>
                  <Button size="sm" variant="primary" disabled={!name.trim()} loading={busy} onClick={create}>{tx("Create workspace")}</Button>
                </div>
              </>
            ) : (
              <button onClick={() => setCreating(true)} className="flex h-full min-h-32 flex-col items-center justify-center gap-2 rounded-lg text-mute-bright hover:text-white">
                <Plus size={18} />
                <span className="text-[0.9rem]">{tx("New team workspace")}</span>
                <span className="text-center text-[0.75rem] text-mute">{tx("For working together with a company or team")}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <section className="mx-8 mt-8 max-w-5xl rounded-xl border border-line p-4" aria-labelledby="join-title">
        <h2 id="join-title" className="flex items-center gap-2 text-[0.9rem] text-white"><Link2 size={14} /> {tx("Join a team")}</h2>
        <p className="mt-1 text-[0.78rem] text-mute">{tx("Paste the invite link a teammate sent you. Invites are tied to the email they were sent to.")}</p>
        <div className="mt-3 flex gap-2">
          <Input className="flex-1" placeholder={tx("Invite link")} value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Enter" && link.trim() && join()} aria-label={tx("Invite link")} />
          <Button variant="primary" disabled={!link.trim()} loading={busy} onClick={join}>{tx("Join")}</Button>
        </div>
      </section>

      <section className="mx-8 mt-4 max-w-5xl text-[0.78rem] leading-relaxed text-mute" aria-label={tx("How workspaces work")}>
        <p>{tx("Your private workspace is never shared. In a team workspace, everyone sees the shared knowledge, projects and research; each person's conversations stay private. Owners and admins manage members and roles in Team.")}</p>
      </section>
    </div>
  );
}
