# The website's download system (saved copy)

orbitalai.us used to let people download Orbital straight from the site. That system was taken off the site and
replaced by a "Join the beta" sign-up form. Everything it was made of is kept here, so it can be looked at or put back.

Open **download-system.html** in a browser to see the download section as it looked, with its buttons and scripts.

## What is in this folder

| File | What it was |
|---|---|
| `download-system.html` | The download section, hero buttons, "download started" popup and their scripts, on one page you can open |
| `site-index-with-downloads.html` | The whole `site/index.html` exactly as it was before the change |
| `download/mac/index.html`, `download/mac-intel/index.html`, `download/windows/index.html`, `download/linux/index.html` | The `/download/...` pages that sent people to the latest GitHub release file |
| `install.sh` | The one-line installer and updater served at `orbitalai.us/install.sh` |

## What was removed from the site

- The `/download/mac/`, `/download/mac-intel/`, `/download/windows/` and `/download/linux/` pages, and `/install.sh`.
  These addresses now show the site's 404 page.
- On the home page: the Download section (`#download`) with its install commands and copy buttons, the "Download for
  Mac" hero button and Mac chip detection, the "download started" popup, the script that read the latest release
  number from GitHub, the "Release notes" footer link, and `downloadUrl` in the page's structured data.

The desktop app's own update check (it reads GitHub Releases) is not affected. People who installed with the old
one-line command can no longer update with it, because `/install.sh` is gone.

## How to put it back

1. Copy the pages back: `cp -r docs/download-system/download site/` and `cp docs/download-system/install.sh site/`.
2. Restore the home page. Either replace `site/index.html` with `site-index-with-downloads.html` (this also drops any
   later edits to the home page), or copy just the removed parts from it back into the current `site/index.html`:
   the `#download` section, the hero buttons, the popup, their CSS, and the scripts listed above.
3. Change the "Join the beta" links (nav, hero, Why section, footer, and `site/404.html`) back to `#download`, and the
   `b0`/`bm` lines in `site/why.js`.
4. Pushing `site/` to `main` publishes the site, so only push once you mean it to go live.
