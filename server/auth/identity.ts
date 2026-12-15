import crypto from "node:crypto";
import type { Request, Response } from "express";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto.js";
import { HttpError } from "../lib/http.js";
import { createSession } from "./auth.js";
import { layout, sendEmail, type EmailResult } from "../lib/email.js";

// ── Two-factor sign-in: TOTP (RFC 6238, the codes authenticator apps show) ─────────────────────────────
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function fromBase32(s: string) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const STEP = 30;
export function totpAt(secret: string, step: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", fromBase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}
/** The time step a code belongs to (allowing one step of clock drift either way), or null. */
export function matchTotp(secret: string, code: string, now = Date.now()) {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const step = Math.floor(now / 1000 / STEP);
  for (const s of [step, step - 1, step + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(totpAt(secret, s)), Buffer.from(c))) return s;
  }
  return null;
}
export const newTotpSecret = () => base32(crypto.randomBytes(20));
export const otpauthUri = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`Orbital:${email}`)}?secret=${secret}&issuer=Orbital&algorithm=SHA1&digits=6&period=30`;

/** Ten one-time recovery codes like "k3f9-2mqx-8w7d"; only their hashes are kept. */
export async function newRecoveryCodes(userId: string) {
  const codes = Array.from({ length: 10 }, () => randomToken(9).toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 12).replace(/(.{4})(.{4})(.{4})/, "$1-$2-$3"));
  await db().tx(async (q) => {
    await q.query("DELETE FROM recovery_codes WHERE user_id=$1", [userId]);
    for (const c of codes) await q.query("INSERT INTO recovery_codes(user_id, code_hash) VALUES ($1,$2)", [userId, sha256(c)]);
  });
  return codes;
}

/**
 * Checks a code from the authenticator app (each code works once) or an unused recovery code.
 * Returns how the person proved it, or null.
 */
export async function checkSecondFactor(userId: string, code: string): Promise<"totp" | "recovery" | null> {
  const u = (await db().query<{ totp_secret: string | null; totp_last_step: string }>("SELECT totp_secret, totp_last_step FROM users WHERE id=$1", [userId])).rows[0];
  if (!u?.totp_secret) return null;
  const step = matchTotp(decrypt(u.totp_secret), code);
  if (step !== null) {
    // Atomic: a code (or an earlier one) that was already used can't be used again.
    const r = await db().query("UPDATE users SET totp_last_step=$2 WHERE id=$1 AND totp_last_step < $2 RETURNING id", [userId, step]);
    return r.rows.length ? "totp" : null;
  }
  const rc = code.trim().toLowerCase();
  if (!/^[a-z0-9-]{12,16}$/.test(rc)) return null;
  const r = await db().query("UPDATE recovery_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL RETURNING user_id", [userId, sha256(rc)]);
  return r.rows.length ? "recovery" : null;
}

export const hasTwoFactor = async (userId: string) =>
  !!(await db().query("SELECT 1 FROM users WHERE id=$1 AND totp_enabled_at IS NOT NULL", [userId])).rows.length;

// ── The one way every sign-in ends (password, reset link, Google/Apple, company SSO) ─────────────────
export const MFA_COOKIE = "orbital_mfa";
const MFA_TTL_MS = 5 * 60_000;

/**
 * Signs the person in, unless their account has two-factor sign-in: then it only remembers, for five
 * minutes and in this browser, that the first step passed; POST /auth/login/2fa finishes it.
 */
export async function startSession(req: Request, res: Response, userId: string): Promise<{ twoFactor: boolean }> {
  if (await hasTwoFactor(userId)) {
    const ticket = encrypt(JSON.stringify({ k: "mfa", uid: userId, exp: Date.now() + MFA_TTL_MS }));
    res.cookie(MFA_COOKIE, ticket, { httpOnly: true, sameSite: "lax", secure: config.cookieSecure, maxAge: MFA_TTL_MS, path: "/api/auth" });
    return { twoFactor: true };
  }
  await createSession(res, userId, req.get("user-agent"));
  return { twoFactor: false };
}

/** The user waiting for their second step in this browser, if any. */
export function pendingSecondStep(req: Request): string | null {
  const raw = req.cookies?.[MFA_COOKIE];
  if (typeof raw !== "string" || raw.length > 2000) return null;
  try {
    const t = JSON.parse(decrypt(raw));
    return t?.k === "mfa" && typeof t.uid === "string" && typeof t.exp === "number" && t.exp > Date.now() ? t.uid : null;
  } catch { return null; }
}

// ── Email verification ─────────────────────────────────────────────────────────────────────────────
const VERIFY_TTL_H = 48;
export async function sendVerification(userId: string, email: string, base: string): Promise<EmailResult> {
  const token = randomToken();
  await db().query("DELETE FROM email_verifications WHERE user_id=$1", [userId]);
  await db().query("INSERT INTO email_verifications(token_hash, user_id, email, expires_at) VALUES ($1,$2,$3,$4)", [sha256(token), userId, email, new Date(Date.now() + VERIFY_TTL_H * 3600_000)]);
  const url = `${base.replace(/\/$/, "")}/verify-email?token=${token}`;
  return sendEmail("verify_email", email, {
    subject: "Confirm your email for Orbital",
    ...layout({ heading: "Confirm your email", paragraphs: [`Confirm that ${email} is yours. Teams use this to let people from their company join, and to sign in with company single sign-on.`, `The link expires in ${VERIFY_TTL_H} hours. If you didn't create an Orbital account, ignore this email.`], button: { label: "Confirm email", url } }),
  });
}

/** Confirms a link; it only counts for the address it was sent to (an email changed since then doesn't). */
export async function confirmVerification(token: string) {
  return db().tx(async (q) => {
    const r = (await q.query<{ user_id: string; email: string }>("DELETE FROM email_verifications WHERE token_hash=$1 AND expires_at > now() RETURNING user_id, email", [sha256(token)])).rows[0];
    if (!r) return null;
    const u = await q.query<{ id: string }>("UPDATE users SET email_verified_at=now() WHERE id=$1 AND email=$2 RETURNING id", [r.user_id, r.email]);
    return u.rows.length ? r.user_id : null;
  });
}

export const isVerified = async (userId: string) =>
  !!(await db().query("SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL", [userId])).rows.length;

// ── Company domains ────────────────────────────────────────────────────────────────────────────────
/** Free email providers: nobody can claim these as a company domain. */
export const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.de", "gmx.net", "web.de", "mail.com", "yandex.com", "yandex.ru", "zoho.com",
  "fastmail.com", "hey.com", "qq.com", "163.com", "126.com", "naver.com", "orange.fr", "free.fr", "laposte.net", "libero.it", "t-online.de", "tutanota.com", "duck.com",
]);
export const domainOf = (email: string) => email.trim().toLowerCase().split("@")[1] ?? "";
export const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The workspace that has verified this email's domain, with its single sign-on settings. */
export async function companyFor(email: string) {
  const d = domainOf(email);
  if (!d) return null;
  return (await db().query<{ workspace_id: string; name: string; auto_join: boolean; join_role: string; sso_enabled: boolean | null; enforce_sso: boolean }>(
    `SELECT d.workspace_id, w.name, d.auto_join, d.join_role, s.enabled AS sso_enabled, COALESCE((w.settings->>'enforceSso')::boolean, false) AS enforce_sso
     FROM workspace_domains d JOIN workspaces w ON w.id=d.workspace_id LEFT JOIN workspace_sso s ON s.workspace_id=d.workspace_id
     WHERE d.domain=$1 AND d.verified_at IS NOT NULL`, [d])).rows[0] ?? null;
}

/**
 * When a company requires its single sign-on, people with its email domain can't sign in another way.
 * The workspace's owners can (so a broken identity provider never locks the company out).
 */
export async function assertSsoNotRequired(email: string, userId: string | null) {
  const c = await companyFor(email);
  if (!c || !c.enforce_sso || !c.sso_enabled) return;
  if (userId && (await db().query("SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2 AND role='owner'", [c.workspace_id, userId])).rows.length) return;
  throw new HttpError(403, `${c.name} requires signing in with your company account. Use "Sign in with SSO".`, "sso_required");
}
