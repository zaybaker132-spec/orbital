import { useState, type ReactNode } from "react";
import { Copy, KeyRound, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { invalidate, useResource } from "@/lib/resource";
import { useApp, useCan } from "@/state/app";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Dialog, IconButton, Input, Select, Textarea } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { locale, tx } from "@/i18n";

const Section = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <section className="max-w-[820px]">
    <h2 className="text-[0.95rem] text-white">{title}</h2>
    {description && <p className="mt-1 text-[0.8rem] leading-relaxed text-mute">{description}</p>}
    <div className="mt-4 space-y-3">{children}</div>
  </section>
);
const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: string }) => (
  <div className="rounded-xl border border-line px-4 py-3">
    <div className="text-[0.74rem] text-mute">{label}</div>
    <div className="mt-1 text-[1.25rem] font-light text-white">{value}</div>
    {note && <div className="mt-0.5 text-[0.72rem] text-mute">{note}</div>}
  </div>
);
const Toggle = ({ checked, onChange, label, disabled, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; hint?: string }) => (
  <label className={`flex items-start gap-3 text-[0.86rem] ${disabled ? "opacity-50" : "cursor-pointer"}`}>
    <input type="checkbox" className="mt-1 accent-white" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span><span className="text-white">{label}</span>{hint && <span className="block text-[0.76rem] text-mute">{hint}</span>}</span>
  </label>
);

// ── Overview ─────────────────────────────────────────────────────────────────────────────────────
export function Overview() {
  const { data: o } = useResource<any>("/workspace/overview");
  if (!o) return <p className="text-[0.84rem] text-mute">…</p>;
  const pct = (n: number) => (o.people.total ? Math.round((n / o.people.total) * 100) : 0);
  return (
    <div className="space-y-10">
      <div className="grid max-w-[820px] grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={tx("People")} value={o.people.total} note={tx("{a} admins · {v} viewers", { a: String(o.people.owners + o.people.admins), v: String(o.people.viewers) })} />
        <Stat label={tx("Active in 30 days")} value={o.people.active_30d} />
        <Stat label={tx("Two-factor sign-in")} value={`${pct(o.people.two_factor)}%`} note={tx("{n} of {t}", { n: String(o.people.two_factor), t: String(o.people.total) })} />
        <Stat label={tx("AI this month")} value={`$${o.ai.costUsd.toFixed(2)}`} note={tx("{n} requests", { n: String(o.ai.requests) })} />
      </div>
      <div className="grid max-w-[820px] grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={tx("Documents")} value={o.content.documents} />
        <Stat label={tx("Projects")} value={o.content.projects} />
        <Stat label={tx("Knowledge items")} value={o.content.items} />
        <Stat label={tx("Departments")} value={o.departments} />
      </div>
      <Section title={tx("Security at a glance")}>
        <ul className="space-y-1.5 text-[0.86rem]">
          <li>{o.domains.some((d: any) => d.verified) ? <Badge tone="ok">{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>} <span className="ml-2 text-white">{tx("Verified domains")}</span> <span className="text-mute">{o.domains.filter((d: any) => d.verified).map((d: any) => d.domain).join(", ")}</span></li>
          <li>{o.sso.enabled ? <Badge tone="ok">{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>} <span className="ml-2 text-white">{tx("Company sign-in (SSO)")}</span> <span className="text-mute">{o.sso.protocol?.toUpperCase() ?? ""}</span></li>
          <li>{o.scimTokens > 0 ? <Badge tone="ok">{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>} <span className="ml-2 text-white">{tx("Automatic provisioning (SCIM)")}</span></li>
          <li>{o.policies.effective.require2fa ? <Badge tone="ok">{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>} <span className="ml-2 text-white">{tx("Two-factor required")}</span></li>
          <li>{o.policies.effective.legalHold ? <Badge tone="warn">{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>} <span className="ml-2 text-white">{tx("Legal hold")}</span></li>
        </ul>
        {o.without2fa.length > 0 && (
          <details className="text-[0.82rem]">
            <summary className="cursor-pointer text-mute-bright">{tx("Without two-factor sign-in ({n})", { n: String(o.without2fa.length) })}</summary>
            <ul className="mt-2 space-y-0.5 text-mute">{o.without2fa.map((p: any) => <li key={p.email}>{p.email} <span className="text-mute-soft">· {p.role}</span></li>)}</ul>
          </details>
        )}
      </Section>
      <Section title={tx("Recent activity")}>
        <ul className="divide-y divide-line text-[0.82rem]">
          {o.recentActivity.map((e: any, i: number) => (
            <li key={i} className="flex gap-3 py-1.5"><span className="w-28 shrink-0 text-mute">{timeAgo(e.created_at)}</span><span className="font-mono text-[0.76rem] text-white">{e.action}</span><span className="truncate text-mute">{e.actor_label}</span></li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

// ── Security & sign-in ───────────────────────────────────────────────────────────────────────────
export function SecurityAdmin() {
  const ws = useApp((s) => s.workspace)!;
  const isDepartment = !!ws.parent_id;
  return (
    <div className="space-y-12">
      <Policies />
      {!isDepartment && <Domains />}
      {!isDepartment && <Sso />}
      {!isDepartment && <Scim />}
      {isDepartment && <p className="max-w-[720px] text-[0.84rem] text-mute">{tx("Domains, company sign-in and provisioning are set on the company workspace; this department follows them.")}</p>}
    </div>
  );
}

function Policies() {
  const can = useCan();
  const twoFactor = useApp((s) => s.twoFactor);
  const { data: p } = useResource<any>("/workspace/policies");
  const [days, setDays] = useState<string | null>(null);
  const [cap, setCap] = useState<string | null>(null);
  if (!p) return null;
  const save = async (patch: any) => {
    try { await api.patch("/workspace/policies", patch); invalidate("/workspace/policies"); invalidate("/workspace/overview"); toast(tx("Saved")); } catch (e) { toastError(e); }
  };
  const inherited = (k: "require2fa" | "legalHold" | "enforceSso") => p.inherited?.[k] && !p[k];
  return (
    <Section title={tx("Policies")} description={tx("Rules for everyone in this workspace. A company's rules also apply to its departments.")}>
      <Toggle checked={p.require2fa || inherited("require2fa")} disabled={!can.admin || inherited("require2fa")} onChange={(v) => save({ require2fa: v })} label={tx("Require two-factor sign-in")}
        hint={inherited("require2fa") ? tx("Required by the company workspace.") : twoFactor ? tx("People without it are asked to turn it on before they can open this workspace.") : tx("Turn on two-factor sign-in for your own account first (Settings → Security).")} />
      <Toggle checked={p.enforceSso || inherited("enforceSso")} disabled={!can.admin || inherited("enforceSso")} onChange={(v) => save({ enforceSso: v })} label={tx("Require company sign-in (SSO)")}
        hint={tx("People with a verified-domain email must sign in through your identity provider. Owners can still use their password, so a broken provider never locks you out.")} />
      <Toggle checked={p.legalHold || inherited("legalHold")} disabled={!can.owner || inherited("legalHold")} onChange={(v) => save({ legalHold: v })} label={tx("Legal hold")}
        hint={tx("Nothing in the workspace can be deleted, and retention rules pause, until an owner lifts the hold.")} />
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[0.86rem]">
        <span className="w-56 text-white">{tx("Delete conversations after")}</span>
        <Input type="number" min={7} max={3650} className="w-24" aria-label={tx("Days")} disabled={!can.admin} value={days ?? (p.retention.conversationsDays ?? "")} placeholder="—" onChange={(e) => setDays(e.target.value)} />
        <span className="text-mute">{tx("days")}</span>
        {can.admin && days !== null && <Button size="sm" onClick={() => { save({ retention: { conversationsDays: days ? Number(days) : null } }); setDays(null); }}>{tx("Save")}</Button>}
        <span className="w-full text-[0.76rem] text-mute">{tx("Leave empty to keep them. At least 7 days. Checked every 6 hours.")}</span>
      </div>
      <div className="space-y-3 border-t border-line pt-3">
        <h3 className="text-[0.86rem] text-white">{tx("AI")}</h3>
        <Toggle checked={p.ai.enabled} disabled={!can.admin} onChange={(v) => save({ ai: { enabled: v } })} label={tx("AI features are on")} hint={tx("When off, nobody here can ask Orbital, research or summarise. Notes, projects and search keep working.")} />
        <Toggle checked={p.ai.redactPii} disabled={!can.admin} onChange={(v) => save({ ai: { redactPii: v } })} label={tx("Hide personal data from the AI provider")}
          hint={tx("Email addresses, phone numbers, card numbers, US Social Security numbers and IBANs are replaced before anything is sent. Names in ordinary text and attached images or PDFs aren't changed.")} />
        <div className="flex flex-wrap items-center gap-2 text-[0.86rem]">
          <span className="w-56 text-white">{tx("Monthly AI allowance")}</span>
          <Input type="number" min={1000} className="w-36" aria-label={tx("Tokens per month")} disabled={!can.admin} value={cap ?? (p.ai.monthlyTokens ?? "")} placeholder={p.serverMonthlyTokens ? String(p.serverMonthlyTokens) : tx("no limit")} onChange={(e) => setCap(e.target.value)} />
          <span className="text-mute">{tx("tokens")}</span>
          {can.admin && cap !== null && <Button size="sm" onClick={() => { save({ ai: { monthlyTokens: cap ? Number(cap) : null } }); setCap(null); }}>{tx("Save")}</Button>}
        </div>
      </div>
    </Section>
  );
}

function Domains() {
  const can = useCan();
  const { data } = useResource<any[]>("/workspace/domains");
  const [domain, setDomain] = useState("");
  const [checking, setChecking] = useState<string | null>(null);
  const refresh = () => { invalidate("/workspace/domains"); invalidate("/workspace/sso"); };
  const add = async () => { try { await api.post("/workspace/domains", { domain }); setDomain(""); refresh(); } catch (e) { toastError(e); } };
  const verify = async (id: string) => {
    setChecking(id);
    try { await api.post(`/workspace/domains/${id}/verify`); toast(tx("Domain verified")); refresh(); } catch (e) { toastError(e); } finally { setChecking(null); }
  };
  const patch = async (id: string, b: any) => { try { await api.patch(`/workspace/domains/${id}`, b); refresh(); } catch (e) { toastError(e); } };
  const remove = async (d: any) => {
    if (!confirm(tx("Remove {domain}? Company sign-in and provisioning stop covering it.", { domain: d.domain }))) return;
    try { await api.del(`/workspace/domains/${d.id}`); refresh(); } catch (e) { toastError(e); }
  };
  return (
    <Section title={tx("Email domains")} description={tx("Prove your company owns its email domain with a DNS record. Then people with a confirmed address there can join, and company sign-in and provisioning cover them.")}>
      {can.admin && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input className="w-64" placeholder="yourcompany.com" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label={tx("Domain")} />
          <Button type="submit" icon={<Plus size={13} />} disabled={!domain.includes(".")}>{tx("Add domain")}</Button>
        </form>
      )}
      <ul className="divide-y divide-line">
        {data?.map((d) => (
          <li key={d.id} className="space-y-2 py-3 text-[0.86rem]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-white">{d.domain}</span>
              {d.verified ? <Badge tone="ok"><ShieldCheck size={12} />{tx("verified")}</Badge> : <Badge tone="warn">{tx("waiting for DNS")}</Badge>}
              <span className="flex-1" />
              {!d.verified && can.admin && <Button size="sm" loading={checking === d.id} onClick={() => verify(d.id)}>{tx("Check now")}</Button>}
              {can.admin && <IconButton label={tx("Remove")} onClick={() => remove(d)}><Trash2 size={13} /></IconButton>}
            </div>
            {d.record && (
              <div className="rounded-lg border border-line bg-white/[0.03] p-3 text-[0.78rem] text-mute">
                <p>{tx("Add this TXT record at your DNS provider, then choose Check now:")}</p>
                <dl className="mt-2 grid grid-cols-[60px_1fr] gap-1 font-mono text-[0.76rem]">
                  <dt>{tx("Name")}</dt><dd className="break-all text-white">{d.record.name}</dd>
                  <dt>{tx("Value")}</dt><dd className="break-all text-white">{d.record.value}</dd>
                </dl>
              </div>
            )}
            {d.verified && (
              <div className="flex flex-wrap items-center gap-3">
                <Toggle checked={d.autoJoin} disabled={!can.admin} onChange={(v) => patch(d.id, { autoJoin: v })} label={tx("Let people with this domain join")} hint={tx("They need a confirmed email. They'll find the workspace in Settings → Security.")} />
                {d.autoJoin && <Select label={tx("Role when joining")} value={d.joinRole} onChange={(v) => patch(d.id, { joinRole: v })} className="h-8 w-32 text-[0.8rem]" options={[{ value: "member", label: tx("member") }, { value: "viewer", label: tx("viewer") }]} />}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[150px_1fr_auto] items-center gap-2 text-[0.78rem]">
      <span className="text-mute">{label}</span>
      <span className="break-all font-mono text-white">{value}</span>
      <IconButton label={tx("Copy")} onClick={() => navigator.clipboard.writeText(value).then(() => toast(tx("Copied")), toastError)}><Copy size={12} /></IconButton>
    </div>
  );
}

function Sso() {
  const can = useCan();
  const { data: s } = useResource<any>("/workspace/sso");
  const [editing, setEditing] = useState(false);
  if (!s) return null;
  const toggle = async (enabled: boolean) => {
    try {
      await api.put("/workspace/sso", s.protocol === "oidc" ? { protocol: "oidc", issuer: s.issuer, clientId: s.clientId, enabled, defaultRole: s.defaultRole } : { protocol: "saml", idpEntityId: s.idpEntityId ?? undefined, idpSsoUrl: s.idpSsoUrl, enabled, defaultRole: s.defaultRole });
      invalidate("/workspace/sso"); toast(enabled ? tx("Company sign-in is on") : tx("Company sign-in is off"));
    } catch (e) { toastError(e); }
  };
  const remove = async () => {
    if (!confirm(tx("Remove company sign-in? People will sign in with their password or Google/Apple again."))) return;
    try { await api.del("/workspace/sso"); invalidate("/workspace/sso"); } catch (e) { toastError(e); }
  };
  return (
    <Section title={tx("Company sign-in (SSO)")} description={tx("Connect Okta, Microsoft Entra ID, Google Workspace, OneLogin or any identity provider that speaks OpenID Connect or SAML 2.0. It covers your verified domains only.")}>
      {!s.sp ? <p className="text-[0.84rem] text-mute">{tx("This server needs ORBITAL_PUBLIC_URL set before company sign-in can be used.")}</p> : (
        <>
          {s.configured ? (
            <div className="space-y-2 text-[0.86rem]">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={s.enabled ? "ok" : "default"}>{s.enabled ? tx("on") : tx("off")}</Badge>
                <span className="text-white">{s.protocol === "oidc" ? "OpenID Connect" : "SAML 2.0"}</span>
                <span className="truncate text-mute">{s.protocol === "oidc" ? s.issuer : s.idpSsoUrl}</span>
              </div>
              {s.certificate && <p className="text-[0.76rem] text-mute">{tx("Certificate valid until {date}", { date: new Date(s.certificate.validTo).toLocaleDateString(locale()) })}</p>}
              {can.owner && (
                <div className="flex flex-wrap gap-2">
                  {<Button size="sm" onClick={() => toggle(!s.enabled)}>{s.enabled ? tx("Turn off") : tx("Turn on")}</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{tx("Change")}</Button>
                  <Button size="sm" variant="ghost" onClick={remove}>{tx("Remove")}</Button>
                </div>
              )}
            </div>
          ) : can.owner ? <Button icon={<KeyRound size={13} />} onClick={() => setEditing(true)}>{tx("Set up company sign-in")}</Button> : <p className="text-[0.84rem] text-mute">{tx("Not set up. An owner can set it up.")}</p>}
          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-[0.82rem] text-mute-bright">{tx("What your identity provider needs from Orbital")}</summary>
            <div className="mt-3 space-y-2">
              <p className="text-[0.76rem] text-mute">OpenID Connect</p>
              <Copyable label={tx("Redirect URI")} value={s.sp.oidcRedirectUri} />
              <p className="pt-2 text-[0.76rem] text-mute">SAML 2.0</p>
              <Copyable label={tx("Entity ID")} value={s.sp.samlEntityId} />
              <Copyable label={tx("ACS URL")} value={s.sp.samlAcsUrl} />
              <Copyable label={tx("Metadata URL")} value={s.sp.samlMetadataUrl} />
              <p className="text-[0.76rem] text-mute">{tx("Send the email address as the NameID (or an email attribute). Assertions must be signed.")}</p>
            </div>
          </details>
          <SsoDialog open={editing} onClose={() => setEditing(false)} current={s} />
        </>
      )}
    </Section>
  );
}

function SsoDialog({ open, onClose, current }: { open: boolean; onClose: () => void; current: any }) {
  const [protocol, setProtocol] = useState<"oidc" | "saml">(current.protocol ?? "oidc");
  const [f, setF] = useState({ issuer: current.issuer ?? "", clientId: current.clientId ?? "", clientSecret: "", idpEntityId: current.idpEntityId ?? "", idpSsoUrl: current.idpSsoUrl ?? "", certificate: "", defaultRole: current.defaultRole ?? "member", enabled: current.enabled ?? true });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/workspace/sso", protocol === "oidc"
        ? { protocol, issuer: f.issuer.trim(), clientId: f.clientId.trim(), ...(f.clientSecret ? { clientSecret: f.clientSecret } : {}), enabled: f.enabled, defaultRole: f.defaultRole }
        : { protocol, idpEntityId: f.idpEntityId.trim() || undefined, idpSsoUrl: f.idpSsoUrl.trim(), ...(f.certificate.trim() ? { certificate: f.certificate } : {}), enabled: f.enabled, defaultRole: f.defaultRole });
      invalidate("/workspace/sso"); invalidate("/workspace/overview"); toast(tx("Saved")); onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onClose={onClose} title={tx("Company sign-in")} width="max-w-xl">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Select label={tx("Protocol")} value={protocol} onChange={(v) => setProtocol(v as any)} options={[{ value: "oidc", label: "OpenID Connect" }, { value: "saml", label: "SAML 2.0" }]} />
        {protocol === "oidc" ? (
          <>
            <Input placeholder={tx("Issuer URL, e.g. https://yourcompany.okta.com")} value={f.issuer} onChange={set("issuer")} aria-label={tx("Issuer URL")} />
            <Input placeholder={tx("Client ID")} value={f.clientId} onChange={set("clientId")} aria-label={tx("Client ID")} />
            <Input type="password" placeholder={current.hasClientSecret ? tx("Client secret (leave empty to keep the saved one)") : tx("Client secret")} value={f.clientSecret} onChange={set("clientSecret")} aria-label={tx("Client secret")} autoComplete="off" />
          </>
        ) : (
          <>
            <Input placeholder={tx("Sign-in URL (SSO URL) from your identity provider")} value={f.idpSsoUrl} onChange={set("idpSsoUrl")} aria-label={tx("Sign-in URL")} />
            <Input placeholder={tx("Identity provider entity ID (issuer), optional")} value={f.idpEntityId} onChange={set("idpEntityId")} aria-label={tx("Entity ID")} />
            <Textarea rows={6} placeholder={current.certificate ? tx("Signing certificate (leave empty to keep the saved one)") : "-----BEGIN CERTIFICATE-----"} value={f.certificate} onChange={set("certificate")} aria-label={tx("Signing certificate")} className="font-mono text-[0.74rem]" />
          </>
        )}
        <Select label={tx("Role for new people")} value={f.defaultRole} onChange={(v) => setF({ ...f, defaultRole: v })} options={[{ value: "member", label: tx("New people join as members") }, { value: "viewer", label: tx("New people join as viewers") }]} />
        <Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={tx("Turn on now")} hint={tx("Needs a verified domain.")} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button type="submit" variant="primary" loading={busy}>{tx("Save")}</Button></div>
      </form>
    </Dialog>
  );
}

function Scim() {
  const can = useCan();
  const { data } = useResource<any[]>("/workspace/scim-tokens");
  const [shown, setShown] = useState<{ token: string; baseUrl: string } | null>(null);
  const create = async () => { try { const r = await api.post("/workspace/scim-tokens"); setShown(r); invalidate("/workspace/scim-tokens"); } catch (e) { toastError(e); } };
  const revoke = async (id: string) => {
    if (!confirm(tx("Revoke this token? Your identity provider stops syncing people immediately."))) return;
    try { await api.del(`/workspace/scim-tokens/${id}`); invalidate("/workspace/scim-tokens"); } catch (e) { toastError(e); }
  };
  return (
    <Section title={tx("Automatic provisioning (SCIM)")} description={tx("Your identity provider adds people when they're assigned to Orbital and removes them when they leave. Removing someone takes away their access here and signs them out; their own Orbital account and personal workspace stay.")}>
      {can.owner && <Button icon={<KeyRound size={13} />} onClick={create}>{tx("Create SCIM token")}</Button>}
      <ul className="divide-y divide-line">
        {data?.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2 text-[0.84rem]">
            <span className="font-mono text-[0.78rem] text-mute">{t.prefix}…</span>
            <span className="flex-1 text-mute">{t.revoked_at ? tx("revoked") : t.last_used_at ? tx("used {v0}", { v0: timeAgo(t.last_used_at) }) : tx("never used")}</span>
            {!t.revoked_at && can.owner && <Button size="sm" variant="ghost" onClick={() => revoke(t.id)}>{tx("Revoke")}</Button>}
          </li>
        ))}
      </ul>
      <Dialog open={!!shown} onClose={() => setShown(null)} title={tx("Copy your SCIM token now")}>
        <p className="text-[0.84rem] text-mute-bright">{tx("This is the only time it's shown. Paste both into your identity provider's provisioning settings.")}</p>
        {shown && <div className="mt-3 space-y-2"><Copyable label={tx("SCIM base URL")} value={shown.baseUrl} /><Copyable label={tx("Token")} value={shown.token} /></div>}
        <div className="mt-4 flex justify-end"><Button variant="primary" onClick={() => setShown(null)}>{tx("Done")}</Button></div>
      </Dialog>
    </Section>
  );
}

// ── Departments ──────────────────────────────────────────────────────────────────────────────────
export function Departments() {
  const can = useCan();
  const { data, reload } = useResource<any[]>("/workspace/departments");
  const [name, setName] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const { refreshWorkspaces, switchWorkspace } = useApp();
  const create = async () => {
    try { await api.post("/workspace/departments", { name }); setName(""); reload(); await refreshWorkspaces(); } catch (e) { toastError(e); }
  };
  const open = async (d: any) => {
    try {
      if (!d.my_role) {
        // Company admins manage departments; to work inside one they join it as an admin.
        const r = await fetch("/api/workspace/department-members", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-orbital-request": "1", "x-orbital-workspace": d.id }, body: JSON.stringify({ userId: useApp.getState().user!.id, role: "admin" }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText);
      }
      await refreshWorkspaces();
      switchWorkspace(d.id);
    } catch (e) { toastError(e); }
  };
  return (
    <Section title={tx("Departments")} description={tx("Separate workspaces inside the company for groups like Finance, HR or Legal. Only their members and the company's admins can open them, and the company's policies apply.")}>
      {can.admin && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <Input className="w-64" placeholder={tx("Department name, e.g. Finance")} value={name} onChange={(e) => setName(e.target.value)} aria-label={tx("Department name")} maxLength={80} />
          <Button type="submit" icon={<Plus size={13} />} disabled={!name.trim()}>{tx("Create department")}</Button>
        </form>
      )}
      {data?.length === 0 && <p className="text-[0.84rem] text-mute">{tx("No departments yet.")}</p>}
      <ul className="divide-y divide-line">
        {data?.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[0.86rem]">
            <span className="text-white">{d.name}</span>
            <span className="text-[0.76rem] text-mute">{d.members === 1 ? tx("1 member") : tx("{n} members", { n: String(d.members) })}</span>
            <span className="flex-1" />
            {can.admin && <Button size="sm" variant="ghost" onClick={() => setAdding(d.id)}>{tx("Add people")}</Button>}
            <Button size="sm" onClick={() => open(d)}>{tx("Open")}</Button>
          </li>
        ))}
      </ul>
      {adding && <AddToDepartment departmentId={adding} onClose={() => { setAdding(null); reload(); }} />}
    </Section>
  );
}

function AddToDepartment({ departmentId, onClose }: { departmentId: string; onClose: () => void }) {
  const { data: people } = useResource<any[]>("/workspace/company-members");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("member");
  const add = async () => {
    const r = await fetch("/api/workspace/department-members", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-orbital-request": "1", "x-orbital-workspace": departmentId }, body: JSON.stringify({ userId, role }) });
    if (r.ok) { toast(tx("Added")); onClose(); } else toastError(new Error((await r.json().catch(() => ({}))).error ?? r.statusText));
  };
  return (
    <Dialog open onClose={onClose} title={tx("Add people to the department")}>
      <div className="space-y-3">
        <Select label={tx("Person")} value={userId} onChange={setUserId} options={[{ value: "", label: tx("Choose someone from the company…") }, ...(people ?? []).map((p) => ({ value: p.id, label: p.display_name ? `${p.display_name} (${p.email})` : p.email }))]} />
        <Select label={tx("Role")} value={role} onChange={setRole} options={[{ value: "admin", label: tx("admin") }, { value: "member", label: tx("member") }, { value: "viewer", label: tx("viewer") }]} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button variant="primary" disabled={!userId} onClick={add}>{tx("Add")}</Button></div>
      </div>
    </Dialog>
  );
}
