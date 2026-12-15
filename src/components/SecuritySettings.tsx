import { useRef, useState, type ReactNode } from "react";
import { ShieldCheck, Upload, Copy, Download } from "lucide-react";
import { useApp } from "@/state/app";
import { useResource } from "@/lib/resource";
import { api } from "@/lib/api";
import { toast, toastError } from "@/state/ui";
import { Badge, Button, Dialog, Input } from "@/components/ui";
import { tx } from "@/i18n";

type GroupT = (p: { id?: string; title: string; description?: string; children: ReactNode }) => JSX.Element;
type RowT = (p: { label: string; children: ReactNode }) => JSX.Element;

/** Settings → Security: email confirmation, two-factor sign-in, recovery codes, company workspaces to join. */
export function SecurityGroup({ Group, Row }: { Group: GroupT; Row: RowT }) {
  const desktop = useApp((s) => s.desktop);
  const emailVerified = useApp((s) => s.emailVerified);
  const twoFactor = useApp((s) => s.twoFactor);
  const { data: tf, reload } = useResource<{ enabled: boolean; recoveryCodesLeft: number }>("/auth/2fa");
  const [dialog, setDialog] = useState<null | "enable" | "disable" | "codes">(null);
  const [sending, setSending] = useState(false);
  const sendLink = async () => {
    setSending(true);
    try { await api.post("/auth/verify-email/send"); toast(tx("Confirmation link sent. Check your inbox.")); } catch (e) { toastError(e); } finally { setSending(false); }
  };
  const done = async () => { setDialog(null); reload(); await useApp.getState().load(); };
  return (
    <Group id="security" title={tx("Security")} description={tx("Protect your account with a second step when you sign in.")}>
      {!desktop && (
        <Row label={tx("Email")}>
          {emailVerified ? <Badge tone="ok">{tx("confirmed")}</Badge> : (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="warn">{tx("not confirmed")}</Badge>
              <Button size="sm" variant="ghost" loading={sending} onClick={sendLink}>{tx("Send confirmation link")}</Button>
            </div>
          )}
        </Row>
      )}
      <Row label={tx("Two-factor sign-in")}>
        <div className="flex flex-wrap items-center gap-2">
          {twoFactor ? <Badge tone="ok"><ShieldCheck size={12} />{tx("on")}</Badge> : <Badge>{tx("off")}</Badge>}
          {twoFactor ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDialog("codes")}>{tx("New recovery codes")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog("disable")}>{tx("Turn off")}</Button>
            </>
          ) : <Button size="sm" onClick={() => setDialog("enable")}>{tx("Turn on")}</Button>}
        </div>
        {twoFactor && tf && (
          <p className={`mt-1 text-[0.76rem] ${tf.recoveryCodesLeft <= 3 ? "text-amber-300" : "text-mute"}`}>
            {tx("{n} unused recovery codes", { n: String(tf.recoveryCodesLeft) })}{tf.recoveryCodesLeft <= 3 ? ` · ${tx("make new ones soon")}` : ""}
          </p>
        )}
      </Row>
      <JoinableRow Row={Row} />
      <EnableTwoFactor open={dialog === "enable"} onClose={() => setDialog(null)} onDone={done} />
      <DisableTwoFactor open={dialog === "disable"} onClose={() => setDialog(null)} onDone={done} />
      <NewRecoveryCodes open={dialog === "codes"} onClose={() => { setDialog(null); reload(); }} />
    </Group>
  );
}

/** Company workspaces this person can join because of their confirmed work email. */
function JoinableRow({ Row }: { Row: RowT }) {
  const { data, reload } = useResource<{ verified: boolean; workspaces: { id: string; name: string; role: string; members: number }[] }>("/workspaces/joinable");
  if (!data?.workspaces.length) return null;
  const join = async (id: string) => {
    try {
      const w = await api.post(`/workspaces/${id}/join`);
      await useApp.getState().refreshWorkspaces();
      useApp.getState().switchWorkspace(w.id);
      toast(tx("You joined {name}", { name: w.name }));
      reload();
    } catch (e) { toastError(e); }
  };
  return (
    <Row label={tx("Your company")}>
      <ul className="space-y-1.5">
        {data.workspaces.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-2 text-[0.84rem]">
            <span className="text-white">{w.name}</span>
            <span className="text-[0.76rem] text-mute">{w.members === 1 ? tx("1 member") : tx("{n} members", { n: String(w.members) })}</span>
            <Button size="sm" onClick={() => join(w.id)}>{tx("Join")}</Button>
          </li>
        ))}
      </ul>
    </Row>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const text = codes.join("\n");
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`Orbital recovery codes\n\n${text}\n`], { type: "text/plain" }));
    a.download = "orbital-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-2">
      <p className="text-[0.8rem] leading-relaxed text-mute-bright">{tx("Save these somewhere safe, like a password manager. If you lose your phone, each code signs you in once. They won't be shown again.")}</p>
      <ul className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-white/[0.03] p-3 font-mono text-[0.84rem] text-white" aria-label={tx("Recovery codes")}>
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" icon={<Copy size={13} />} onClick={() => navigator.clipboard.writeText(text).then(() => toast(tx("Copied")), toastError)}>{tx("Copy")}</Button>
        <Button size="sm" variant="ghost" icon={<Download size={13} />} onClick={download}>{tx("Download")}</Button>
      </div>
    </div>
  );
}

function EnableTwoFactor({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const hasPassword = useApp((s) => s.hasPassword);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setPassword(""); setSetup(null); setCode(""); setCodes(null); codes ? onDone() : onClose(); };
  const start = async () => {
    setBusy(true);
    try {
      const r = await api.post("/auth/2fa/setup", hasPassword ? { password } : {});
      const QR = await import("qrcode");
      setSetup({ ...r, qr: await QR.toDataURL(r.uri, { margin: 1, width: 200 }) });
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const enable = async () => {
    setBusy(true);
    try { setCodes((await api.post("/auth/2fa/enable", { code })).recoveryCodes); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={close} title={tx("Turn on two-factor sign-in")}>
      {codes ? (
        <div className="space-y-4">
          <p className="text-[0.86rem] text-white">{tx("Two-factor sign-in is on.")}</p>
          <RecoveryCodes codes={codes} />
          <div className="flex justify-end"><Button variant="primary" onClick={close}>{tx("I've saved them")}</Button></div>
        </div>
      ) : !setup ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(); }}>
          <p className="text-[0.84rem] leading-relaxed text-mute-bright">{tx("After your password, Orbital will ask for a code from an authenticator app on your phone (such as 1Password, Google Authenticator or Microsoft Authenticator).")}</p>
          {hasPassword && <Input type="password" autoComplete="current-password" placeholder={tx("Your password")} value={password} onChange={(e) => setPassword(e.target.value)} aria-label={tx("Your password")} autoFocus />}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={close}>{tx("Cancel")}</Button><Button type="submit" variant="primary" loading={busy} disabled={hasPassword && !password}>{tx("Continue")}</Button></div>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enable(); }}>
          <p className="text-[0.84rem] text-mute-bright">{tx("Scan this with your authenticator app, then enter the 6-digit code it shows.")}</p>
          <div className="flex flex-wrap items-center gap-4">
            <img src={setup.qr} width={160} height={160} alt={tx("QR code for your authenticator app")} className="rounded-lg bg-white p-1" />
            <div className="min-w-0 text-[0.76rem] text-mute">
              <p>{tx("Can't scan it? Enter this key instead:")}</p>
              <p className="mt-1 break-all font-mono text-[0.8rem] text-white">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</p>
            </div>
          </div>
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-label={tx("Authentication code")} autoFocus />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={close}>{tx("Cancel")}</Button><Button type="submit" variant="primary" loading={busy} disabled={code.replace(/\s/g, "").length !== 6}>{tx("Turn on")}</Button></div>
        </form>
      )}
    </Dialog>
  );
}

function DisableTwoFactor({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const hasPassword = useApp((s) => s.hasPassword);
  const [f, setF] = useState({ password: "", code: "" });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await api.post("/auth/2fa/disable", f); toast(tx("Two-factor sign-in is off")); setF({ password: "", code: "" }); onDone(); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={tx("Turn off two-factor sign-in")}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="text-[0.84rem] text-mute-bright">{tx("Your account will be protected by your password alone.")}</p>
        {hasPassword && <Input type="password" autoComplete="current-password" placeholder={tx("Your password")} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} aria-label={tx("Your password")} />}
        <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder={tx("Code from your app, or a recovery code")} autoComplete="one-time-code" aria-label={tx("Authentication code")} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{tx("Cancel")}</Button><Button type="submit" variant="danger" loading={busy} disabled={!f.code || (hasPassword && !f.password)}>{tx("Turn off")}</Button></div>
      </form>
    </Dialog>
  );
}

function NewRecoveryCodes({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setCode(""); setCodes(null); onClose(); };
  const submit = async () => {
    setBusy(true);
    try { setCodes((await api.post("/auth/2fa/recovery-codes", { code })).recoveryCodes); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={close} title={tx("New recovery codes")}>
      {codes ? (
        <div className="space-y-4"><RecoveryCodes codes={codes} /><div className="flex justify-end"><Button variant="primary" onClick={close}>{tx("I've saved them")}</Button></div></div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <p className="text-[0.84rem] text-mute-bright">{tx("Your old recovery codes stop working. Enter a code from your authenticator app to continue.")}</p>
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" aria-label={tx("Authentication code")} autoFocus />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={close}>{tx("Cancel")}</Button><Button type="submit" variant="primary" loading={busy} disabled={code.length < 6}>{tx("Make new codes")}</Button></div>
        </form>
      )}
    </Dialog>
  );
}

/** Restore an export into the current workspace (adds copies). */
export function ImportButton() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await api.upload<{ added: Record<string, number>; documentsQueued: number }>("/import", form);
      const n = Object.values(r.added).reduce((a, b) => a + b, 0);
      toast(n === 1 ? tx("Restored 1 item") : tx("Restored {n} items", { n: String(n) }));
    } catch (e) { toastError(e); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  return (
    <>
      <input ref={input} type="file" accept="application/json,.json" className="hidden" onChange={(e) => pick(e.target.files?.[0])} aria-label={tx("Orbital export file")} />
      <Button icon={<Upload size={14} />} loading={busy} onClick={() => input.current?.click()}>{tx("Import an export…")}</Button>
    </>
  );
}
