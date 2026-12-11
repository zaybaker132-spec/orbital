#!/bin/bash
# Orbital for Mac, installed from Terminal:
#   curl -fsSL https://orbitalai.us/install.sh | bash
# Downloads the newest Orbital for this Mac's chip from GitHub, puts it in Applications and opens it.
# Files downloaded with curl aren't marked "from the internet", so macOS opens Orbital without the
# "can't be verified" warning. Nothing else on the Mac is changed. Read it first: it's short.
set -euo pipefail

msg() { printf '%s\n' "$*"; }
fail() { printf 'Orbital install stopped: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "this installer is for Mac. Get Orbital for Windows or Linux at https://orbitalai.us/#download"

case "$(uname -m)" in
  arm64) file="Orbital-Mac-AppleChip.dmg"; chip="Apple chip" ;;
  x86_64)
    # An Intel copy running under Rosetta on an Apple chip still wants the Apple chip build.
    if [ "$(sysctl -in hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then file="Orbital-Mac-AppleChip.dmg"; chip="Apple chip"
    else file="Orbital-Mac-Intel.dmg"; chip="Intel"; fi ;;
  *) fail "unrecognised processor $(uname -m)." ;;
esac
url="https://github.com/zaybaker132-spec/orbital/releases/latest/download/$file"

tmp="$(mktemp -d "${TMPDIR:-/tmp}/orbital-install.XXXXXX")"
mnt="$tmp/mnt"
cleanup() { hdiutil detach "$mnt" -quiet >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT

msg "Downloading Orbital for Mac ($chip)…"
curl -fL --progress-bar -o "$tmp/Orbital.dmg" "$url" || fail "the download didn't work. Check your internet connection and try again."

mkdir -p "$mnt"
hdiutil attach "$tmp/Orbital.dmg" -nobrowse -readonly -quiet -mountpoint "$mnt" || fail "couldn't open the downloaded file."
[ -d "$mnt/Orbital.app" ] || fail "the download doesn't contain Orbital.app."

# /Applications when we can write there (most Macs), otherwise the Applications folder in your home folder.
dest="/Applications"
if [ ! -w "$dest" ]; then dest="$HOME/Applications"; mkdir -p "$dest"; fi

# Close a running Orbital first, so it can be replaced.
if pgrep -xq Orbital; then
  msg "Closing Orbital to update it…"
  osascript -e 'quit app "Orbital"' >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -xq Orbital || break; sleep 1; done
fi

msg "Installing into $dest…"
rm -rf "$dest/Orbital.app.new"
ditto "$mnt/Orbital.app" "$dest/Orbital.app.new"
rm -rf "$dest/Orbital.app"
mv "$dest/Orbital.app.new" "$dest/Orbital.app"
xattr -dr com.apple.quarantine "$dest/Orbital.app" 2>/dev/null || true

msg "Done. Opening Orbital…"
open "$dest/Orbital.app"
