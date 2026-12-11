# Where we left off (11 December 2026)

This file is the bookmark for picking Orbital back up. Start a new Claude Code session on this repository and say:

> "Read docs/WHERE_WE_LEFT_OFF.md and let's continue."

---

## Where things stand

| | Status |
|---|---|
| **App version in the code** | **0.4.1** (on `main`): Read aloud, Flux handoff features removed |
| **Newest published release** | **0.4.0**. **0.4.1 is ready but not published yet** |
| **Updates** | From 0.4.0 on, the app asks "Update now / Later". Windows and Linux install by themselves; Macs download by hand until Apple signing |
| **Website** | **orbitalai.us** (GitHub Pages): Terms page, one-line Mac installer (`curl -fsSL https://orbitalai.us/install.sh \| bash`) |
| **Website pricing section** | Ready on the branch **`site-pricing`**, not live yet. It waits for payments to be set up |
| **Payments (Orbital Pro)** | Built, switched **off** (`PRO_ENABLED = false`). **Needs your Stripe account and the Cloudflare license service** |
| **AI** | Users add their own Anthropic key in **Settings → AI & research** (no built-in AI) |
| **Tests** | 107 automated tests passing, also on real PostgreSQL |

## Your to-do list, in order

### 1. Now (about 5 minutes)
- [ ] **Publish 0.4.1:** github.com/zaybaker132-spec/orbital/releases/new → tag `v0.4.1` (Create new tag, target `main`) → title `Orbital 0.4.1` → paste `.github/release-notes.md` → Publish. The download buttons stay on 0.4.0 until 0.4.1's files are ready (about 20 minutes).
- [ ] **Try the Mac installer** once on your Mac: Terminal → `curl -fsSL https://orbitalai.us/install.sh | bash`.

### 2. Security (before launching)
- [ ] Delete the **Anthropic** key you pasted into the chat (console.anthropic.com → API Keys).
- [ ] Replace the **Supabase** secret key you pasted (supabase.com → Project Settings → API Keys), or delete that project.

### 3. Check the domain
- [ ] github.com/zaybaker132-spec/orbital/settings/pages → **Custom domain** says exactly `orbitalai.us`, and **Enforce HTTPS** is ticked.

### 4. Getting found
- [ ] Google Search Console → Add property → "Domain" → `orbitalai.us` → add the TXT record in Cloudflare DNS → Verify → Sitemaps → submit `sitemap.xml`.
- [ ] Bing Webmaster Tools → "Import from Google Search Console".
- [ ] GitHub repo **About** (⚙️): add the website, a description and topics (productivity, notes, ai, desktop-app).
- [ ] Launch posts: Product Hunt, Reddit (r/macapps, r/productivity, r/SideProject), Hacker News "Show HN", AlternativeTo.

### 5. Payments, when you want to charge (about 30 minutes). Full steps in `docs/BILLING.md`
- [ ] **Stripe:** account, product **Orbital Pro** at $10/month and $96/year, customer portal, secret key (only into Cloudflare, never a chat).
- [ ] **Cloudflare license service:** Worker `orbital-license` from `license-server/worker.js`, its secrets and variables, domain `license.orbitalai.us`.
- [ ] **Test** in Stripe test mode with card `4242 4242 4242 4242`, then ask Claude to switch Pro on and merge `site-pricing`.
- [ ] Have someone review the Terms page (`site/terms.html`) before charging money.

### Optional, later
- [ ] **Contact email:** Cloudflare → Email Routing → `hello@orbitalai.us` → your Gmail. Then ask Claude to add it to the Terms and Privacy pages.
- [ ] **Apple Developer Program** ($99/year): removes the Mac warning and lets Macs update by themselves.
- [ ] **Windows signing** (Microsoft Trusted Signing about $10/month, or a certificate about $200–400/year): removes the "isn't commonly downloaded" and "Windows protected your PC" warnings.
- [ ] **Google Classroom Takeout import:** send Claude a real export file to build it against.

## What was built in this stretch

**Releases 0.3.4 to 0.3.6 (published)**
- Custom dashboards and widgets.
- Your environment: layout, accent colour, orb colours, background, text size.
- Card glow.
- Sidebar clock and weather, with automatic location.
- Recently viewed and favorites.
- Media library and meeting recording.

**Website**
- **Hero:** "Download for Mac" / "Download for Windows" buttons. They start the download directly, with no GitHub page, and always give the newest version.
- **Mac chip:** Apple-chip vs Intel detection.
- **After clicking:** a "Your download has started" box.
- **Short share links:** `/download/mac`, `/download/mac-intel`, `/download/windows`, `/download/linux`.
- **Domain:** moved to orbitalai.us.

**0.3.6: reminders**
- Orbital keeps running in the menu bar / tray when the window is closed, so reminders arrive as system notifications.
- Dock/taskbar badge.
- Open at login.
- Repeating reminders (daily, weekdays, chosen days, every N weeks/months/years, end date; time-zone and daylight-saving safe).
- Typed reminders in plain English ("call Sam friday at 3", "pay rent every month on the 1st") on the Reminders page, in chat ("remind me to…") and in ⌘K, with no AI needed.

**0.3.7: voice in the desktop app**
- Speech recognition runs privately on the computer (Whisper).
- Free and offline after a one-time download of about 80 MB.
- Works for voice chat, voice typing in Papers, and "Transcribe" in Media.

**0.3.8: fixes from a new-user walkthrough**
- Forgot password can be reset right in the desktop app.
- A new install opens on "Create your Orbital".
- Chat without an AI key points to Settings → AI & research, where the key box now lives with 3 steps to get a key.
- Removed the wrong "notifications blocked" note on the Reminders page.
- Removed the waitlist link from the desktop sign-in screen, and it now says "on this computer".
- Fixed the Focus page layout.
- The orb now fills its space on computers without 3D graphics.

**0.3.9: Orbital Pro**
- 14-day trial of everything, then the core stays free forever.
- Pro costs $10/month or $96/year and unlocks deep research and hypotheses, meetings and recordings, the Media library, opportunity discovery, automations and knowledge health scans.
- Past work always stays readable.
- In the app:
  - Settings → Plan.
  - An upgrade window when a Pro feature is used after the trial.
  - A sidebar trial badge.
  - "Activate in Orbital" links after purchase.
  - Stripe's own page for managing or cancelling.
- License service in `license-server/` (Cloudflare Worker + Stripe). See `docs/BILLING.md`.

## Decisions made (so they don't need re-asking)
- **AI:** bring your own key. Built-in paid AI was considered and declined.
- **Payments:** Stripe; Pro unlocks features (not AI); free 14-day trial; $10/month or $96/year.
- **Distribution:** downloads from the website (not the App Store). Files are hosted on GitHub Releases, but visitors never see GitHub.
- **Domain:** orbitalai.us, bought on Cloudflare.

## Where things are in the code
- `docs/BILLING.md`: payments setup and how Pro works
- `docs/EVERYDAY.md`: reminders, voice and the other everyday features
- `docs/DESKTOP.md`: desktop app, tray/background, building installers
- `docs/DEPLOY.md`: hosting a web version (only needed for a future web/sync product)
- `.github/release-notes.md`: notes to paste into the next release
- `license-server/`: the Cloudflare Worker for payments
- `site/`: the website (orbitalai.us). The `site-pricing` branch adds the Pricing section
