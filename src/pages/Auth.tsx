import { useState } from "react";
import { motion } from "framer-motion";
import { NeuralCore } from "@/neural/NeuralCore";
import { api } from "@/lib/api";
import { useApp } from "@/state/app";
import { Button, ErrorNote, Input } from "@/components/ui";
import { OrbitalMark } from "@/components/Shell";
import { tx } from "@/i18n";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Wordmark } from "@/components/Wordmark";
import { OAuthButtons, oauthErrorMessage, takeOAuthReturn } from "@/components/OAuthButtons";

export function AuthPage() {
  const signupAllowed = useApp((s) => s.signupAllowed);
  const desktop = useApp((s) => s.desktop);
  const firstRun = useApp((s) => s.firstRun);
  const oauth = useApp((s) => s.oauth);
  // The desktop app can reset a password itself (no email or administrator on a single computer).
  const localReset = desktop && !!window.orbitalDesktop?.resetPassword;
  const load = useApp((s) => s.load);
  // /reset-password?token=… opens straight into choosing a new password.
  const resetToken = location.pathname === "/reset-password" ? new URLSearchParams(location.search).get("token") : null;
  const back = takeOAuthReturn();
  // "twofactor": the password (or Google/Apple, or a reset link) was right; now the code from the authenticator app.
  const [mode, setMode] = useState<"login" | "signup" | "forgot" | "reset" | "twofactor" | "sso">(resetToken ? "reset" : back.twoFactor ? "twofactor" : firstRun ? "signup" : "login");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Back from Google/Apple without signing in: say why.
  const [error, setError] = useState<string | null>(() => oauthErrorMessage(back.error));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (mode === "forgot" && localReset) {
        const r = await window.orbitalDesktop!.resetPassword!(email);
        if (r.error) setError(tx(r.error)); // on success the app opens "choose a new password"
      } else if (mode === "forgot") {
        await api.post("/auth/password/forgot", { email });
        setInfo(tx("If an account exists for that address, a reset link is on its way. It expires in an hour."));
      } else if (mode === "reset") {
        if (password !== password2) { setError(tx("The new passwords don't match.")); return; }
        const r = await api.post("/auth/password/reset", { token: resetToken, password });
        // signed in with the new password (a full load drops the token from the address), or on to the code
        location.assign(r?.twoFactor ? "/login?twofactor=1" : "/");
        return;
      } else if (mode === "twofactor") {
        const r = await api.post("/auth/login/2fa", { code });
        if (typeof r?.recoveryCodesLeft === "number") {
          try { sessionStorage.setItem("orbital.recoveryLeft", String(r.recoveryCodesLeft)); } catch { /* ignore */ }
        }
        location.assign("/");
        return;
      } else if (mode === "sso") {
        const r = await api.post("/auth/sso/start", { email });
        location.assign(r.url); // your company's sign-in page
        return;
      } else {
        const r = await api.post(`/auth/${mode}`, mode === "signup" ? { email, password, displayName: name || undefined } : { email, password });
        if (r?.twoFactor) { setMode("twofactor"); setPassword(""); return; }
        await load();
      }
    } catch (err: any) {
      if (err?.code === "sso_required") { setMode("sso"); setError(tx("Your company requires signing in with your company account. Use Sign in with SSO.")); return; }
      if (err?.code === "mfa_expired") { setMode("login"); setCode(""); }
      setError(tx(err.message));
    } finally { setBusy(false); }
  };
  const go = (m: typeof mode) => { setMode(m); setError(null); setInfo(null); };

  return (
    <div className="relative grid h-full grid-cols-1 bg-black lg:grid-cols-[1.25fr_1fr]">
      <div className="relative hidden lg:block">
        <NeuralCore framing="full" className="absolute inset-0" />
        <div className="pointer-events-none absolute bottom-10 left-12">
          <div><Wordmark className="text-[1.25rem]" /></div>
          <p className="mt-2 text-[1.5rem] font-light tracking-[-0.02em] text-white">{tx("Your intelligence. Compounding.")}</p>
          <p className="mt-1 text-[0.86rem] text-mute">{tx("The more you learn, the more valuable your Orbital becomes.")}</p>
        </div>
      </div>
      <div className="flex items-center justify-center border-l border-line px-8">
        <motion.form initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} onSubmit={submit} className="w-full max-w-[340px]" aria-label={mode === "signup" ? tx("Create account") : mode === "forgot" ? tx("Reset your password") : mode === "reset" ? tx("Choose a new password") : mode === "twofactor" ? tx("Two-factor sign-in") : mode === "sso" ? tx("Sign in with SSO") : tx("Sign in")}>
          <OrbitalMark size={26} />
          <h1 className="mt-6 text-[1.3rem] font-light tracking-[-0.015em]">{mode === "login" ? tx("Welcome back") : mode === "signup" ? tx("Create your Orbital") : mode === "forgot" ? tx("Reset your password") : mode === "twofactor" ? tx("Two-factor sign-in") : mode === "sso" ? tx("Sign in with SSO") : tx("Choose a new password")}</h1>
          <p className="mt-1 text-[0.85rem] text-mute">{mode === "twofactor" ? (useRecovery ? tx("Enter one of the recovery codes you saved when you turned on two-factor sign-in. Each works once.") : tx("Enter the 6-digit code from your authenticator app.")) : mode === "sso" ? tx("Use your work email. You'll continue on your company's sign-in page.") : mode === "login" ? tx("Sign in to continue.") : mode === "signup" ? tx("A private knowledge system that grows with you.") : mode === "forgot" ? (localReset ? tx("Everything is on this computer, so you can choose a new password right here.") : tx("We'll email you a link to choose a new password.")) : tx("Every device signed in to your account will be signed out.")}</p>
          {(mode === "login" || mode === "signup") && oauth.length > 0 && (
            <>
              <OAuthButtons providers={oauth} className="mt-7" />
              <div className="mt-5 flex items-center gap-3 text-[0.72rem] text-mute" aria-hidden="true"><span className="h-px flex-1 bg-line" />{tx("or with email")}<span className="h-px flex-1 bg-line" /></div>
            </>
          )}
          <div className={(mode === "login" || mode === "signup") && oauth.length > 0 ? "mt-5 space-y-3" : "mt-7 space-y-3"}>
            {mode === "signup" && <Input placeholder={tx("Name (optional)")} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-label={tx("Name")} />}
            {mode === "twofactor" && (
              <Input value={code} onChange={(e) => setCode(e.target.value)} required autoFocus aria-label={useRecovery ? tx("Recovery code") : tx("Authentication code")}
                placeholder={useRecovery ? "xxxx-xxxx-xxxx" : "123456"} autoComplete="one-time-code" inputMode={useRecovery ? "text" : "numeric"} maxLength={useRecovery ? 20 : 7} />
            )}
            {mode !== "reset" && mode !== "twofactor" && <Input type="email" placeholder={tx("Email")} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required aria-label={tx("Email")} autoFocus />}
            {mode !== "forgot" && mode !== "twofactor" && mode !== "sso" && <Input type="password" placeholder={mode === "login" ? tx("Password") : mode === "reset" ? tx("New password (at least 10 characters)") : tx("Password (10+ characters)")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "login" ? undefined : 10} aria-label={mode === "reset" ? tx("New password") : tx("Password")} autoFocus={mode === "reset"} />}
            {mode === "reset" && <Input type="password" placeholder={tx("Repeat new password")} value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" required minLength={10} aria-label={tx("Repeat new password")} />}
            <ErrorNote error={error} />
            {info && <p className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-[0.82rem] text-emerald-100" role="status">{info}</p>}
            <Button type="submit" variant="primary" className="w-full" loading={busy}>{mode === "twofactor" ? tx("Verify") : mode === "sso" ? tx("Continue") : mode === "login" ? tx("Sign in") : mode === "signup" ? tx("Create account") : mode === "forgot" ? (localReset ? tx("Choose a new password") : tx("Send reset link")) : tx("Save and sign in")}</Button>
            {mode === "login" && <button type="button" className="w-full text-center text-[0.78rem] text-mute hover:text-white" onClick={() => go("forgot")}>{tx("Forgot your password?")}</button>}
            {mode === "login" && !desktop && <button type="button" className="w-full text-center text-[0.78rem] text-mute hover:text-white" onClick={() => go("sso")}>{tx("Sign in with SSO")}</button>}
            {mode === "twofactor" && <button type="button" className="w-full text-center text-[0.78rem] text-mute hover:text-white" onClick={() => { setUseRecovery(!useRecovery); setCode(""); setError(null); }}>{useRecovery ? tx("Use your authenticator app") : tx("Lost your phone? Use a recovery code")}</button>}
          </div>
          {mode === "signup" && !signupAllowed && <p className="mt-3 text-[0.76rem] leading-relaxed text-mute">{tx("Orbital is invite-only for now. Use the email you joined the waitlist with once you've been let in.")}</p>}
          <p className="mt-6 text-center text-[0.82rem] text-mute">
            {mode === "login" ? tx("New to Orbital? ") : mode === "twofactor" ? "" : tx("Already have an account? ")}
            <button type="button" className="text-white underline decoration-white/30 underline-offset-2 hover:decoration-white" onClick={() => go(mode === "login" ? "signup" : "login")}>
              {mode === "login" ? tx("Create an account") : mode === "twofactor" ? tx("Back to sign in") : tx("Sign in")}
            </button>
          </p>
          {!desktop && <p className="mt-6 text-center text-[0.8rem] text-mute"><a href="/waitlist" className="text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">{tx("Join the waitlist")}</a> {tx("for early access")}</p>}
          <p className="mt-10 text-center text-[0.72rem] leading-relaxed text-mute-soft">{desktop ? tx("Everything stays on this computer, in Orbital's own private database.") : tx("Your data stays on this server and is never used to answer anyone else's questions.")}</p>
          <div className="mt-4 flex justify-center"><LanguagePicker /></div>
        </motion.form>
      </div>
    </div>
  );
}
