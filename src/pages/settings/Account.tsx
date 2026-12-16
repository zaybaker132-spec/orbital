import { useEffect, useState } from "react";
import { KeyRound, LogOut } from "lucide-react";
import { useApp } from "@/state/app";
import { useResource, invalidate } from "@/lib/resource";
import { api } from "@/lib/api";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Dialog, Input } from "@/components/ui";
import { locale, tn, tx } from "@/i18n";
import { oauthErrorMessage, oauthStartUrl, PROVIDER_LABEL, ProviderIcon, takeOAuthReturn } from "@/components/OAuthButtons";
import type { OAuthProvider } from "@/state/app";
import { Group, Row } from "./layout";

/** Account: email, sign-in methods, password, deleting the account. */
export function AccountGroup() {
  const user = useApp((s) => s.user);
  const setUser = useApp((s) => s.setUser);
  const [name, setName] = useState(user?.displayName ?? "");
  const hasPassword = useApp((s) => s.hasPassword);
  const oauth = useApp((s) => s.oauth);
  const [pw, setPw] = useState(() => { const r = takeOAuthReturn(); return !!r.reauth && r.then === "password"; });
  useEffect(() => {
    const r = takeOAuthReturn();
    if (r.connected) toast(r.connected === "google" ? tx("Google connected: you can sign in with it now") : tx("Apple connected: you can sign in with it now"));
    if (r.error) toast(oauthErrorMessage(r.error)!, { tone: "error" });
  }, []);
  const { data: sessions } = useResource<any[]>("/auth/sessions");
  const others = sessions?.filter((s) => !s.current).length ?? 0;
  const saveName = async () => {
    if (name.trim() === (user?.displayName ?? "")) return;
    try { await api.patch("/auth/me", { displayName: name.trim() }); setUser({ displayName: name.trim() }); toast(tx("Name saved")); } catch (e) { toastError(e); }
  };
  return (
    <Group id="account" title={tx("Account")}>
      <Row label={tx("Email")}>{user?.email}</Row>
      <Row label={tx("Name")}>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} placeholder={tx("How Orbital greets you")} aria-label={tx("Name")} className="max-w-xs" maxLength={80} />
        </form>
      </Row>
      <Row label={tx("Password")}><Button size="sm" icon={<KeyRound size={13} />} onClick={() => setPw(true)}>{hasPassword ? tx("Change password") : tx("Set a password")}</Button></Row>
      {oauth.length > 0 && <Row label={tx("Sign-in methods")}><SignInMethods /></Row>}
      <Row label={tx("Signed in")}>
        {!sessions ? <span className="text-mute">…</span> : (
          <div className="space-y-1.5">
            <ul className="space-y-0.5 text-[0.84rem]">{sessions.map((s, i) => (
              <li key={i} className="flex items-center gap-2"><span className={s.current ? "text-white" : "text-mute-bright"}>{s.device}</span>{s.current && <Badge tone="ok">{tx("this device")}</Badge>}<span className="text-[0.72rem] text-mute">{tx("since")} {new Date(s.created_at).toLocaleDateString(locale())}</span></li>
            ))}</ul>
            <div className="flex gap-2 pt-1">
              {others > 0 && <Button size="sm" variant="ghost" onClick={async () => { try { const r = await api.post("/auth/sessions/revoke-others"); invalidate("/auth/sessions"); toast(tn(r.signedOut, "Signed out {n} other device", "Signed out {n} other devices")); } catch (e) { toastError(e); } }}>{tx("Sign out other devices")}</Button>}
              <Button size="sm" variant="ghost" icon={<LogOut size={13} />} onClick={async () => { await api.post("/auth/logout").catch(() => {}); location.href = "/login"; }}>{tx("Sign out")}</Button>
            </div>
          </div>
        )}
      </Row>
      <ChangePassword open={pw} onClose={() => setPw(false)} />
    </Group>
  );
}

/** Google / Apple accounts connected to this one: connect, or disconnect when another way in remains. */

function SignInMethods() {
  const { data, reload } = useResource<{ available: OAuthProvider[]; hasPassword: boolean; identities: { provider: OAuthProvider; email: string }[] }>("/auth/oauth/identities");
  if (!data) return <span className="text-mute">…</span>;
  const disconnect = async (p: OAuthProvider) => {
    try { await api.del(`/auth/oauth/identities/${p}`); toast(tx("Disconnected")); reload(); } catch (e) { toastError(e); }
  };
  return (
    <ul className="space-y-2 text-[0.84rem]">
      {data.available.map((p) => {
        const id = data.identities.find((i) => i.provider === p);
        const onlyWay = !!id && !data.hasPassword && data.identities.length === 1;
        return (
          <li key={p} className="flex flex-wrap items-center gap-2">
            <ProviderIcon provider={p} size={14} />
            <span className="text-white">{PROVIDER_LABEL[p]}</span>
            {id ? <><Badge tone="ok">{tx("connected")}</Badge><span className="text-[0.76rem] text-mute">{id.email}</span>
              <Button size="sm" variant="ghost" disabled={onlyWay} title={onlyWay ? tx("Set a password first, so you can still sign in after disconnecting.") : undefined} onClick={() => disconnect(p)}>{tx("Disconnect")}</Button></>
              : <a className="text-[0.8rem] text-mute-bright underline decoration-white/20 underline-offset-2 hover:text-white" href={oauthStartUrl(p, "link", "/settings")}>{tx("Connect")}</a>}
          </li>
        );
      })}
    </ul>
  );
}

/** Without a password, Orbital asks to confirm with a connected Google/Apple account first. */

export function ConfirmWithProvider({ then, reason }: { then: "password" | "delete"; reason: string }) {
  const { data } = useResource<{ identities: { provider: OAuthProvider }[] }>("/auth/oauth/identities");
  const providers = data?.identities.map((i) => i.provider) ?? [];
  return (
    <div className="space-y-2 rounded-lg border border-line bg-white/[0.03] p-3">
      <p className="text-[0.8rem] leading-relaxed text-mute-bright">{reason}</p>
      <div className="flex flex-wrap gap-2">{providers.map((p) => (
        <a key={p} href={oauthStartUrl(p, "reauth", `/settings?then=${then}`)} className="inline-flex h-7 items-center gap-2 rounded-lg border border-line bg-white px-2.5 text-[0.8rem] text-black hover:bg-white/90">
          <ProviderIcon provider={p} size={13} />{p === "google" ? tx("Confirm with Google") : tx("Confirm with Apple")}
        </a>
      ))}</div>
    </div>
  );
}

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hasPassword = useApp((s) => s.hasPassword);
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const mismatch = f.again.length > 0 && f.next !== f.again;
  const submit = async () => {
    setBusy(true);
    try {
      await api.post("/auth/password", hasPassword ? { current: f.current, next: f.next } : { next: f.next });
      toast(hasPassword ? tx("Password changed: other devices were signed out") : tx("Password set: you can now sign in with your email too"));
      setF({ current: "", next: "", again: "" }); invalidate("/auth/sessions");
      if (!hasPassword) useApp.setState({ hasPassword: true });
      onClose();
    } catch (e: any) { if (e?.code === "reauth_required") setNeedsConfirm(true); else toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={hasPassword ? tx("Change password") : tx("Set a password")}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {!hasPassword && needsConfirm && <ConfirmWithProvider then="password" reason={tx("For your security, confirm it's you with the account you sign in with, then choose your password.")} />}
        {hasPassword && <Input type="password" autoComplete="current-password" placeholder={tx("Current password")} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} aria-label={tx("Current password")} />}
        <Input type="password" autoComplete="new-password" placeholder={tx("New password (at least 10 characters)")} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} aria-label={tx("New password")} />
        <Input type="password" autoComplete="new-password" placeholder={tx("New password again")} value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} aria-label={tx("Repeat new password")} />
        {mismatch && <p className="text-[0.8rem] text-red-300">{tx("The new passwords don't match.")}</p>}
        <p className="text-[0.76rem] text-mute">{tx("Every other device signed in to your account will be signed out.")}</p>
        <div className="flex justify-end gap-2"><Button variant="ghost" type="button" onClick={onClose}>{tx("Cancel")}</Button>
          <Button variant="primary" type="submit" loading={busy} disabled={(hasPassword && !f.current) || f.next.length < 10 || f.next !== f.again}>{hasPassword ? tx("Change password") : tx("Set password")}</Button></div>
      </form>
    </Dialog>
  );
}

export function DeleteAccount({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hasPassword = useApp((s) => s.hasPassword);
  const [text, setText] = useState("");
  const [password, setPassword] = useState("");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={tx("Delete account")}>
      <p className="text-[0.86rem] leading-relaxed text-mute-bright">{tx("This permanently deletes your account and everything in it — conversations, memories, notes, research, projects and opportunities. It cannot be undone.")}</p>
      <Input className="mt-4" placeholder={tx("Type \"DELETE\" to confirm")} value={text} onChange={(e) => setText(e.target.value)} aria-label={tx("Confirmation")} />
      {hasPassword
        ? <Input className="mt-3" type="password" placeholder={tx("Your password")} value={password} onChange={(e) => setPassword(e.target.value)} aria-label={tx("Your password")} autoComplete="current-password" />
        : needsConfirm && <div className="mt-3"><ConfirmWithProvider then="delete" reason={tx("Your account has no password, so confirm it's you with the account you sign in with. You'll come back here to finish.")} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>{tx("Cancel")}</Button>
        <Button variant="danger" disabled={text !== "DELETE" || (hasPassword && !password)} onClick={async () => {
          try { await api.post("/account/delete", hasPassword ? { confirm: "DELETE", password } : { confirm: "DELETE" }); location.href = "/"; }
          catch (e: any) { if (e?.code === "reauth_required") setNeedsConfirm(true); else toastError(e); }
        }}>{tx("Delete everything")}</Button>
      </div>
    </Dialog>
  );
}

declare global {
  interface OrbitalDesktopSettings { background: boolean; openAtLogin: boolean; loginSupported: boolean }
  interface Window { orbitalDesktop?: {
    isDesktop: true; status(): Promise<{ version: string; platform: string; hasApiKey: boolean; secureStorage: boolean; dataDir: string }>; setApiKey(key: string | null): Promise<{ ok: boolean }>; openDataFolder(): Promise<void>;
    notify?(n: { title: string; body?: string; link?: string }): Promise<boolean>; setBadge?(count: number): Promise<void>; onNavigate?(cb: (pathname: string) => void): () => void;
    getSettings?(): Promise<OrbitalDesktopSettings>; resetPassword?(email: string): Promise<{ ok?: true; error?: string }>;
    getUpdate?(): Promise<{ state: "available" | "ready"; version: string } | null>; onUpdate?(cb: (u: { state: "available" | "ready"; version: string }) => void): () => void; installUpdate?(): Promise<boolean>; setSettings?(patch: Partial<Pick<OrbitalDesktopSettings, "background" | "openAtLogin">>): Promise<OrbitalDesktopSettings>;
  } }
}

/** Desktop app: your own Anthropic API key, kept in the OS keychain-backed store, with how to get one. */
