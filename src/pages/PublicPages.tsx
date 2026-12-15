import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { tx } from "@/i18n";
import { OrbitalMark } from "@/components/Shell";
import { Pulse } from "@/components/ui";

/** A small centered page with no app shell (works signed in or out). */
function Frame({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <main className="flex min-h-full items-center justify-center bg-black px-4 py-12">
      <div className="w-full max-w-[440px]">
        <OrbitalMark size={26} />
        <h1 className="mt-6 text-[1.3rem] font-light tracking-[-0.015em] text-white">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** /verify-email?token=… from the confirmation email. */
export function VerifyEmailPage() {
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(location.search).get("token");
    history.replaceState(history.state, "", "/verify-email"); // the token isn't left in the address bar or history
    if (!token) { setState("failed"); setMessage(tx("This link is incomplete. Open it again from the email.")); return; }
    api.post("/auth/verify-email", { token }).then(() => setState("done")).catch((e) => { setState("failed"); setMessage(tx(e.message)); });
  }, []);
  return (
    <Frame title={state === "done" ? tx("Email confirmed") : state === "failed" ? tx("We couldn't confirm your email") : tx("Confirming your email…")}>
      {state === "working" && <div className="mt-6"><Pulse /></div>}
      {state === "done" && <p className="mt-2 text-[0.9rem] text-mute">{tx("Thanks. If your company uses Orbital, you can now join its workspace from the workspace menu.")}</p>}
      {state === "failed" && <p className="mt-2 text-[0.9rem] text-mute" role="alert">{message}</p>}
      {state !== "working" && <a href="/" className="mt-8 inline-block text-[0.86rem] text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">{tx("Continue to Orbital")}</a>}
    </Frame>
  );
}

type Component = { id: string; name: string; status: "operational" | "degraded" | "outage" | "not_configured"; ms?: number };
const LABEL: Record<Component["status"], () => string> = {
  operational: () => tx("Working"), degraded: () => tx("Slow or partly working"), outage: () => tx("Not working"), not_configured: () => tx("Not set up on this server"),
};
const NAME: Record<string, () => string> = {
  app: () => tx("App and API"), database: () => tx("Database"), ai: () => tx("AI features"), email: () => tx("Email delivery"),
};
const DOT: Record<Component["status"], string> = { operational: "bg-emerald-400", degraded: "bg-amber-400", outage: "bg-red-500", not_configured: "bg-white/30" };

/** /status: is each part of this Orbital server working right now. Public; refreshes every minute. */
export function StatusPage() {
  const [data, setData] = useState<{ status: Component["status"]; checkedAt: string; version: string; components: Component[] } | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => api.get("/public/status").then((d) => { if (alive) { setData(d); setDown(false); } }).catch(() => alive && setDown(true));
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const overall = down ? "outage" : data?.status;
  return (
    <Frame title={tx("Orbital status")}>
      {!data && !down ? <div className="mt-6"><Pulse /></div> : (
        <>
          <p className="mt-2 flex items-center gap-2 text-[0.95rem] text-white" role="status">
            <span className={`h-2.5 w-2.5 rounded-full ${DOT[overall ?? "outage"]}`} aria-hidden="true" />
            {overall === "operational" ? tx("Everything is working.") : overall === "degraded" ? tx("Some things are slow or partly working.") : tx("Orbital isn't reachable right now.")}
          </p>
          {data && (
            <ul className="mt-6 divide-y divide-line rounded-xl border border-line">
              {data.components.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[0.88rem]">
                  <span className="text-white">{(NAME[c.id] ?? (() => c.name))()}</span>
                  <span className="flex items-center gap-2 text-mute"><span className={`h-2 w-2 rounded-full ${DOT[c.status]}`} aria-hidden="true" />{LABEL[c.status]()}</span>
                </li>
              ))}
            </ul>
          )}
          {data && <p className="mt-4 text-[0.75rem] text-mute-soft">{tx("Checked")} {new Date(data.checkedAt).toLocaleTimeString()} · v{data.version}</p>}
        </>
      )}
    </Frame>
  );
}
