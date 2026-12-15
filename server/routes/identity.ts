import { Router } from "express";
import * as z from "zod/v4";
import { db } from "../db/client.js";
import { ah, HttpError, parse } from "../lib/http.js";
import { rateLimit } from "../lib/rateLimit.js";
import { createSession, requireUser, verifyPassword } from "../auth/auth.js";
import { hasPassword, recentlyReauthenticated } from "../auth/oauth.js";
import { authEvent, linkBase } from "../lib/authEvents.js";
import { decrypt, encrypt } from "../lib/crypto.js";
import { emailConfigured } from "../lib/email.js";
import {
  checkSecondFactor, confirmVerification, matchTotp, MFA_COOKIE, newRecoveryCodes, newTotpSecret, otpauthUri, pendingSecondStep, sendVerification,
} from "../auth/identity.js";

/** Account security: two-factor sign-in and email confirmation (mounted under /api/auth). */
export const identityRouter = Router();
const codeLimit = rateLimit({ windowMs: 15 * 60_000, max: 10, key: "ip", name: "2fa" });
const sendLimit = rateLimit({ windowMs: 60 * 60_000, max: 5, key: "user", name: "verify-send" });
const Code = z.object({ code: z.string().trim().min(6).max(20) });

/** The second step of signing in: a code from the authenticator app, or a recovery code. */
identityRouter.post("/login/2fa", codeLimit, ah(async (req, res) => {
  const userId = pendingSecondStep(req);
  if (!userId) throw new HttpError(401, "Your sign-in timed out. Enter your email and password again.", "mfa_expired");
  const { code } = parse(Code, req.body);
  const how = await checkSecondFactor(userId, code);
  if (!how) {
    await authEvent("2fa_failed", { req, userId });
    throw new HttpError(401, "That code isn't right. Check your authenticator app and try again.", "bad_code");
  }
  res.clearCookie(MFA_COOKIE, { path: "/api/auth" });
  await createSession(res, userId, req.get("user-agent"));
  await authEvent(how === "recovery" ? "login_recovery_code" : "login", { req, userId });
  const left = how === "recovery" ? Number((await db().query<{ n: number }>("SELECT count(*)::int AS n FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL", [userId])).rows[0].n) : undefined;
  res.json({ ok: true, recoveryCodesLeft: left });
}));

/** Sensitive changes need the password (or, for Google/Apple-only accounts, a fresh confirmation). */
async function confirmIdentity(req: any, password?: string) {
  if (await hasPassword(req.user.id)) {
    const u = (await db().query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1", [req.user.id])).rows[0];
    if (!password || !u || !(await verifyPassword(password, u.password_hash))) throw new HttpError(401, "Your password is incorrect", "bad_credentials");
  } else if (!(await recentlyReauthenticated(req))) {
    throw new HttpError(401, "Confirm with Google or Apple first.", "reauth_required");
  }
}

identityRouter.get("/2fa", requireUser, ah(async (req, res) => {
  const u = (await db().query<{ totp_enabled_at: string | null }>("SELECT totp_enabled_at FROM users WHERE id=$1", [req.user!.id])).rows[0];
  const left = (await db().query<{ n: number }>("SELECT count(*)::int AS n FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL", [req.user!.id])).rows[0].n;
  res.json({ enabled: !!u?.totp_enabled_at, enabledAt: u?.totp_enabled_at ?? null, recoveryCodesLeft: left });
}));

/** Start setting up: a new secret for the authenticator app (shown once, as a QR code and as text). */
identityRouter.post("/2fa/setup", requireUser, codeLimit, ah(async (req, res) => {
  const b = parse(z.object({ password: z.string().max(200).optional() }), req.body ?? {});
  await confirmIdentity(req, b.password);
  const secret = newTotpSecret();
  await db().query("UPDATE users SET totp_pending=$2 WHERE id=$1", [req.user!.id, encrypt(secret)]);
  res.json({ secret, uri: otpauthUri(secret, req.user!.email) });
}));

/** Finish setting up with the first code the app shows; returns the recovery codes (shown only now). */
identityRouter.post("/2fa/enable", requireUser, codeLimit, ah(async (req, res) => {
  const { code } = parse(Code, req.body);
  const u = (await db().query<{ totp_pending: string | null }>("SELECT totp_pending FROM users WHERE id=$1", [req.user!.id])).rows[0];
  if (!u?.totp_pending) throw new HttpError(400, "Start the setup again.", "no_setup");
  const step = matchTotp(decrypt(u.totp_pending), code);
  if (step === null) throw new HttpError(400, "That code isn't right. Make sure your phone's time is set automatically, then try the newest code.", "bad_code");
  await db().query("UPDATE users SET totp_secret=totp_pending, totp_pending=NULL, totp_enabled_at=now(), totp_last_step=$2 WHERE id=$1", [req.user!.id, step]);
  const codes = await newRecoveryCodes(req.user!.id);
  await authEvent("2fa_enabled", { req, userId: req.user!.id });
  res.json({ ok: true, recoveryCodes: codes });
}));

identityRouter.post("/2fa/recovery-codes", requireUser, codeLimit, ah(async (req, res) => {
  const { code } = parse(Code, req.body);
  if ((await checkSecondFactor(req.user!.id, code)) !== "totp") throw new HttpError(400, "Enter a current code from your authenticator app.", "bad_code");
  res.json({ recoveryCodes: await newRecoveryCodes(req.user!.id) });
}));

identityRouter.post("/2fa/disable", requireUser, codeLimit, ah(async (req, res) => {
  const b = parse(Code.extend({ password: z.string().max(200).optional() }), req.body);
  await confirmIdentity(req, b.password);
  if (!(await checkSecondFactor(req.user!.id, b.code))) throw new HttpError(400, "That code isn't right.", "bad_code");
  await db().query("UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_enabled_at=NULL WHERE id=$1", [req.user!.id]);
  await db().query("DELETE FROM recovery_codes WHERE user_id=$1", [req.user!.id]);
  await authEvent("2fa_disabled", { req, userId: req.user!.id });
  res.json({ ok: true });
}));

// ── Email confirmation ─────────────────────────────────────────────────────────────────────────────
identityRouter.post("/verify-email/send", requireUser, sendLimit, ah(async (req, res) => {
  if ((await db().query("SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL", [req.user!.id])).rows.length) return res.json({ status: "already_verified" });
  if (!emailConfigured()) throw new HttpError(503, "This server can't send email yet, so addresses can't be confirmed. Ask the person who runs it to set up email.", "email_unavailable");
  const base = linkBase(req);
  if (!base) throw new HttpError(503, "Confirmation links need ORBITAL_PUBLIC_URL to be set on the server.", "email_unavailable");
  const r = await sendVerification(req.user!.id, req.user!.email, base);
  if (r.status !== "sent") throw new HttpError(502, "We couldn't send the email right now. Please try again in a few minutes.", "email_failed");
  res.json({ status: "sent" });
}));

identityRouter.post("/verify-email", codeLimit, ah(async (req, res) => {
  const { token } = parse(z.object({ token: z.string().min(20).max(200) }), req.body);
  const userId = await confirmVerification(token);
  if (!userId) throw new HttpError(400, "This link has expired or was already used. Send a new one from Settings.", "invalid_token");
  await authEvent("email_verified", { req, userId });
  res.json({ ok: true });
}));
