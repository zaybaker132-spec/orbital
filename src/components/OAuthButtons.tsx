import { cx } from "@/components/ui";
import { tx } from "@/i18n";
import type { OAuthProvider } from "@/state/app";

/** Sign in with Google / Apple: the buttons, where they lead, and what a failed return means. */

export const PROVIDER_LABEL: Record<OAuthProvider, string> = { google: "Google", apple: "Apple" };

export function oauthStartUrl(provider: OAuthProvider, intent: "signin" | "link" | "reauth" = "signin", returnTo?: string) {
  const q = new URLSearchParams();
  if (intent !== "signin") q.set("intent", intent);
  if (returnTo) q.set("return", returnTo);
  const qs = q.toString();
  return `/api/auth/oauth/${provider}/start${qs ? `?${qs}` : ""}`;
}

export function ProviderIcon({ provider, size = 16 }: { provider: OAuthProvider; size?: number }) {
  if (provider === "google") {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12.15 6.9c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.46 2.2 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.16-1.69 1.64-3.33 1.66-3.42-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.68 1.09-4.62 1.09zm3.38-3.07c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.67.8-3.54 1.82-.78.9-1.45 2.34-1.27 3.71 1.34.1 2.72-.69 3.56-1.7z" />
    </svg>
  );
}

/** A full-width "Continue with …" link for each provider this server offers. */
export function OAuthButtons({ providers, className }: { providers: OAuthProvider[]; className?: string }) {
  if (!providers.length) return null;
  return (
    <div className={cx("space-y-2", className)}>
      {providers.map((p) => (
        <a key={p} href={oauthStartUrl(p)}
          className="inline-flex h-9 w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-white text-[0.88rem] text-black transition-colors duration-150 hover:bg-white/90">
          <ProviderIcon provider={p} />
          {p === "google" ? tx("Continue with Google") : tx("Continue with Apple")}
        </a>
      ))}
    </div>
  );
}

/** The message for ?oauth_error=… when someone comes back from Google/Apple without signing in. */
export function oauthErrorMessage(code: string | null): string | null {
  switch (code) {
    case null: case "": return null;
    case "cancelled": return tx("Sign-in was cancelled.");
    case "expired": return tx("That sign-in took too long or was opened in a different browser. Please try again.");
    case "account_exists": return tx("An Orbital account already uses that email. Sign in with your password, then connect Google or Apple in Settings.");
    case "signup_closed": return tx("Orbital is invite-only for now. Use the email you joined the waitlist with once you've been let in.");
    case "no_email": return tx("That account didn't share a verified email address, so Orbital can't sign you in with it.");
    case "identity_in_use": return tx("That account is already connected to a different Orbital account.");
    case "already_linked": return tx("You already have one connected. Disconnect it first to use a different one.");
    case "wrong_account": return tx("That's a different account from the one connected here.");
    case "oauth_unavailable": return tx("That sign-in method isn't available here.");
    case "sso_required": return tx("Your company requires signing in with your company account. Use Sign in with SSO.");
    case "domain_not_verified": return tx("Your company's sign-in vouched for an email address this workspace doesn't cover.");
    case "sso_off": return tx("Company sign-in is turned off for this workspace. Ask your IT team.");
    case "deactivated": return tx("Your company has turned off your access to this workspace.");
    case "bad_token": return tx("Your company's sign-in answer couldn't be verified. Please try again, or ask your IT team.");
    default: return tx("Signing in didn't work. Please try again in a moment.");
  }
}

type OAuthReturn = { error: string | null; twoFactor: boolean; connected: OAuthProvider | null; reauth: OAuthProvider | null; then: string | null };
let taken: OAuthReturn | null = null;
/**
 * Reads ?oauth_error / ?connected / ?reauth, then removes them from the address bar. Coming back from
 * Google/Apple is always a full page load, so this is read once per load (and survives React's double render).
 */
export function takeOAuthReturn(): OAuthReturn {
  if (taken) return taken;
  const q = new URLSearchParams(location.search);
  const out: OAuthReturn = { error: q.get("oauth_error") ?? q.get("sso_error"), twoFactor: q.get("twofactor") === "1", connected: q.get("connected") as OAuthProvider | null, reauth: q.get("reauth") as OAuthProvider | null, then: q.get("then") };
  if (out.error || out.connected || out.reauth || out.twoFactor) {
    for (const k of ["oauth_error", "sso_error", "twofactor", "connected", "reauth", "then"]) q.delete(k);
    const qs = q.toString();
    history.replaceState(history.state, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
  }
  taken = out;
  return out;
}
