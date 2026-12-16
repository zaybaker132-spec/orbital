import { Download } from "lucide-react";
import { useApp } from "@/state/app";
import { useResource, invalidate } from "@/lib/resource";
import { api } from "@/lib/api";
import { toast, toastError } from "@/state/ui";
import { Button } from "@/components/ui";
import { locale, tx } from "@/i18n";
import { Group, Row } from "./layout";

/** Server admins only: the waitlist and the server's health. */
export function WaitlistGroup() {
  const serverAdmin = useApp((s) => s.serverAdmin);
  const { data } = useResource<any>(serverAdmin ? "/admin/waitlist" : null);
  const admit = async (r: any, on: boolean) => {
    try {
      const res = await api.post(`/admin/waitlist/${r.id}/admit`, { admit: on });
      invalidate("/admin/waitlist");
      if (!on) return;
      // Say exactly what happened with the "you're in" email.
      const note = res.notification === "sent" ? tx("We emailed them to say they're in.")
        : res.notification === "unsubscribed" ? tx("They unsubscribed, so no email was sent: let them know yourself.")
        : res.notification === "failed" ? tx("The email couldn't be sent: let them know yourself.")
        : tx("Email isn't set up on this server, so no email was sent: let them know yourself.");
      toast(`${tx("{email} can now create an account", { email: r.email })} ${note}`, { tone: res.notification === "sent" ? undefined : "error" });
    } catch (e) { toastError(e); }
  };
  if (!serverAdmin) return null;
  const tally = (rows: { k: string; n: number }[]) => rows.map((r) => `${r.k || "—"} ${r.n}`).join(" · ") || "—";
  return (
    <Group id="waitlist" title={tx("Waitlist")} description={tx("People who joined from the public waitlist page (/waitlist).")}>
      {!data ? <p className="text-[0.84rem] text-mute">{tx("Loading…")}</p> : (
        <>
          <Row label={tx("Signups")}>{data.total} {tx("total ·")} {data.last7} {tx("in the last 7 days")}</Row>
          <Row label={tx("Who")}>{tally(data.personas)}</Row>
          <Row label={tx("Main computer")}>{tally(data.computers)}</Row>
          <Row label={tx("Heard from")}>{tally(data.sources)}</Row>
          {!data.signupOpen && <p className="text-[0.78rem] leading-relaxed text-mute">{tx("Sign-up is invite-only. Let people in below; they create their account with the email they joined with, on the sign-in page. Set ORBITAL_ALLOW_SIGNUP=true to open sign-up to everyone.")}</p>}
          <a href="/api/admin/waitlist.csv"><Button icon={<Download size={14} />}>{tx("Export CSV")}</Button></a>
          {data.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[0.8rem]">
                <thead className="text-mute"><tr><th className="py-2 pr-4 font-normal">{tx("Email")}</th><th className="py-2 pr-4 font-normal">{tx("Is")}</th><th className="py-2 pr-4 font-normal">{tx("Wants Orbital for")}</th><th className="py-2 pr-4 font-normal">{tx("Joined")}</th><th className="py-2 pr-4 font-normal">{tx("Email")}</th><th className="py-2 font-normal" /></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.rows.slice(0, 50).map((r: any) => (
                    <tr key={r.email}><td className="py-2 pr-4 text-white">{r.email}</td><td className="py-2 pr-4 text-mute-bright">{r.persona}</td><td className="py-2 pr-4 text-mute-bright">{[...r.remember, r.remember_other].filter(Boolean).join("; ")}</td><td className="whitespace-nowrap py-2 pr-4 text-mute">{new Date(r.created_at).toLocaleDateString(locale())}</td>
                      <td className="whitespace-nowrap py-2 pr-4 text-[0.74rem]">{r.unsubscribed_at ? <span className="text-amber-200/80">{tx("unsubscribed")}</span> : r.confirmed_at ? <span className="text-emerald-300/80">{tx("confirmed")}</span> : <span className="text-mute">{tx("not confirmed")}</span>}</td>
                      <td className="whitespace-nowrap py-2 text-right">{r.admitted_at
                        ? <button onClick={() => admit(r, false)} title={tx("Take back the invitation")} className="text-[0.76rem] text-emerald-300 hover:text-red-300">{tx("Let in ✓")}</button>
                        : <Button size="sm" onClick={() => admit(r, true)}>{tx("Let in")}</Button>}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Group>
  );
}

export function ServerStatus() {
  const serverAdmin = useApp((s) => s.serverAdmin);
  const { data: st } = useResource<any>(serverAdmin ? "/admin/status" : null);
  const { data: failed } = useResource<any[]>(serverAdmin ? "/admin/jobs/failed" : null);
  if (!serverAdmin || !st) return null;
  const retry = async (id: string) => { try { await api.post(`/admin/jobs/${id}/retry`); invalidate("/admin/jobs/failed", "/admin/status"); toast(tx("Queued to run again")); } catch (e) { toastError(e); } };
  const ok = (b: boolean) => <span className={b ? "text-emerald-300/90" : "text-amber-200/90"}>{b ? tx("ok") : tx("needs attention")}</span>;
  return (
    <Group id="server" title={tx("Server status")} description={tx("Only server admins see this.")}>
      <Row label={tx("Database")}>{st.database.kind} · {st.database.pingMs} ms</Row>
      <Row label={tx("Background jobs")}>{tx("{q} waiting · {r} running · {f} failed in 24 h", { q: st.jobs.queued, r: st.jobs.running, f: st.jobs.failed_24h })} {ok(st.jobs.failed_24h === 0 && (st.jobs.oldest_queued_s ?? 0) < 600)}</Row>
      <Row label={tx("Email")}>{st.email.configured ? tx("Resend configured") : tx("Not set up: password reset and waitlist emails aren't sent")} {ok(st.email.configured)}</Row>
      <Row label={tx("AI")}>{st.ai.provider === "none" ? tx("Not configured") : `${st.ai.provider} · ${st.ai.model}`}{st.ai.monthlyTokenCap ? ` · ${tx("cap {n} tokens per workspace a month", { n: st.ai.monthlyTokenCap.toLocaleString(locale()) })}` : ""}</Row>
      <Row label={tx("Security")}>{st.security.forceHttps ? tx("HTTPS enforced") : tx("HTTPS not enforced")} · {st.security.signupOpen ? tx("sign-up open") : tx("invite-only")} · {st.security.alertsConfigured ? tx("alerts on") : tx("no alert webhook")}</Row>
      <Row label={tx("Process")}>{tx("up {h} h · {mb} MB memory", { h: Math.floor(st.uptimeS / 3600), mb: st.process.rssMb })}</Row>
      {failed && failed.length > 0 && (
        <div className="rounded-lg border border-line px-4 py-3">
          <div className="label mb-2">{tx("Failed jobs")}</div>
          <ul className="space-y-1.5 text-[0.8rem]">
            {failed.slice(0, 10).map((j) => (
              <li key={j.id} className="flex items-start gap-3"><span className="w-40 shrink-0 font-mono text-[0.74rem] text-mute-bright">{j.type}</span><span className="min-w-0 flex-1 truncate text-mute" title={j.error ?? ""}>{j.error}</span><Button size="sm" variant="ghost" onClick={() => retry(j.id)}>{tx("Retry")}</Button></li>
            ))}
          </ul>
        </div>
      )}
    </Group>
  );
}

/** Your environment: what Orbital opens to, the sidebar, and its colours and size. */
