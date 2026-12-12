# Sign in with Google and Apple

People can sign in to the hosted web version of Orbital with Google or Apple as well as with an email and password. The buttons appear on the sign-in screen only once a provider's keys are set on the server. The desktop app never shows them: both providers need a fixed public `https` return address, and the desktop app runs on a local address that changes.

## What people see

- **Sign-in screen:** "Continue with Google" and "Continue with Apple" above the email form. A first sign-in creates an Orbital account with that email and name. The invite-only gate applies here too, so the email must have been let in from the waitlist while sign-up is closed.
- **An email that already has an Orbital account isn't joined automatically.** Orbital doesn't confirm email addresses at sign-up, so someone could have registered another person's address first. The owner signs in with their password, then connects Google or Apple in Settings → Account → Sign-in methods.
- **Settings → Account → Sign-in methods:** connect or disconnect Google and Apple. Orbital won't disconnect the last way in: an account made with Google or Apple sets a password first.
- **No password yet:** setting a password or deleting the account asks the person to confirm with Google or Apple first. The confirmation lasts ten minutes, for that browser only.

## How it works

The code is in `server/auth/oauth.ts`, and the tests in `server/test/oauth.test.ts` use fake providers with real signatures.

- It's the standard OpenID Connect authorization code flow. Each sign-in gets a random `state` and `nonce`, plus a PKCE verifier for Google.
  - These are stored on the server (`oauth_flows`) for ten minutes and used once.
  - They're tied to the browser that started the sign-in by a short-lived cookie. A code or link that someone else obtained can't sign a person into the wrong account.
- The `id_token` comes straight from the provider, server to server. Orbital checks:
  - its signature against the provider's published keys;
  - its issuer, audience, expiry and nonce;
  - that the email address is verified. Unverified addresses are refused.
- Apple returns with a form POST from appleid.apple.com, which can't carry Orbital's usual request header. That one route is exempt from the header check: the flow cookie and `state` protect it instead.
  - Because the POST is cross-site, the flow cookie is `SameSite=None; Secure` for Apple. That needs `https`, so Sign in with Apple doesn't work on plain `http`.
- Identities are stored in `oauth_identities`: provider, the provider's stable account id, email and dates. A person can have at most one of each provider. Deleting an account removes its identities.
- An account made with Google or Apple stores no password: its `password_hash` is `!oauth`, which no password can match. Password sign-in and password reset by email still work once a password is set.
- Security events record each sign-in, sign-up, connection and disconnection, such as `oauth_login_google` and `oauth_linked_apple`.

## Setting it up (server owner)

Set `ORBITAL_PUBLIC_URL` to the site's public `https` address first, for example `https://app.example.com`. The return addresses below are built from it.

### Google

1. In the Google Cloud console, open **APIs & Services → OAuth consent screen**.
   - Set up the app name, support email and the authorized domain.
   - The scopes are `openid`, `email` and `profile`, which need no Google review.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**.
   - Authorized redirect URI: `<ORBITAL_PUBLIC_URL>/api/auth/oauth/google/callback`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the server and restart.
4. While the consent screen is in "Testing", only the test users you list can sign in. Publish it to open it to everyone.

### Apple

This needs a paid Apple Developer Program membership.

1. **Certificates, Identifiers & Profiles → Identifiers:**
   - Turn on **Sign in with Apple** for your App ID, or make an App ID for it.
   - Then create a **Services ID** (for example `com.example.orbital.web`). This is `APPLE_CLIENT_ID`.
2. Configure the Services ID for Sign in with Apple:
   - Primary App ID: the one from step 1.
   - Domain: your site's domain.
   - Return URL: `<ORBITAL_PUBLIC_URL>/api/auth/oauth/apple/callback`
3. **Keys → Create a key** with Sign in with Apple enabled. Download the `.p8` file; Apple lets you download it only once.
   - The key's ID is `APPLE_KEY_ID`.
   - Your Team ID (top right of the developer site) is `APPLE_TEAM_ID`.
4. Set `APPLE_PRIVATE_KEY` to the `.p8` file's contents.
   - In a one-line environment variable, write each line break as `\n`.
   - Keep it in your host's secret settings, never in the repository.
5. People can choose "Hide My Email": Orbital then gets an `@privaterelay.appleid.com` address. Emails Orbital sends there reach the person only if your sending domain is registered.
   - Register it under **Services → Sign in with Apple for Email Communication**.
   - Your sending domain is the one in `ORBITAL_EMAIL_FROM`.

### Check it

Restart the server, open the sign-in screen and try each button with a test account.

- `/api/auth/me` lists the providers that are switched on under `oauth`.
- When a sign-in fails, the screen shows why, and the server log has a `oauth sign-in failed` line with a short code. Codes include `expired`, `bad_token`, `no_email`, `account_exists` and `provider_error`. The log line never includes tokens or keys.
