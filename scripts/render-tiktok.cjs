// Renders marketing/brand/tiktok.html frame by frame (1080×1920, 30 fps) and lays the audio under it:
//   node scripts/render-tiktok.cjs <audio file> [output.mp4]
// Optional: TIKTOK_PAGE=tiktok-aura.html renders another page in marketing/brand/.
// Optional: TIKTOK_QUERY=track=song adds query options for the page.
// Optional: TIKTOK_STILLS="1,3,5" saves only those moments as JPGs next to the output (for a quick look).
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const FPS = 30;
const root = path.join(__dirname, "..");
const audio = process.argv[2];
const out = path.resolve(process.argv[3] || path.join(root, "marketing", "brand", "orbital-tiktok.mp4"));
if (!audio) { console.error("usage: node scripts/render-tiktok.cjs <audio file> [output.mp4]"); process.exit(1); }

// Loudness per video frame (0..1), so the Core's voice state can follow the music.
function envelope(file, seconds) {
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-t", String(seconds), "-ac", "1", "-ar", "48000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  const samples = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), per = 48000 / FPS, env = [];
  for (let f = 0; f * per < samples.length; f++) {
    let s = 0; const a = Math.floor(f * per), b = Math.min(samples.length, Math.floor((f + 1) * per));
    for (let i = a; i < b; i++) s += (samples[i] / 32768) ** 2;
    env.push(Math.sqrt(s / Math.max(1, b - a)));
  }
  const max = Math.max(...env) || 1;
  return env.map((v) => +(v / max).toFixed(3));
}

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto("file://" + path.join(root, "marketing", "brand", process.env.TIKTOK_PAGE || "tiktok.html") + "?render=1" + (process.env.TIKTOK_QUERY ? "&" + process.env.TIKTOK_QUERY : ""));
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  const duration = await page.evaluate(() => window.DURATION);
  await page.evaluate((e) => { window.ENVELOPE = e; }, envelope(audio, duration));
  const stage = await page.$("#stage");
  const total = Math.ceil(duration * FPS);
  const want = process.env.TIKTOK_STILLS ? new Set(process.env.TIKTOK_STILLS.split(",").map((s) => Math.round(Number(s) * FPS))) : null;
  const last = want ? Math.max(...want) : total - 1;
  const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), "orbital-tiktok-"));
  // Every frame is stepped in order (the Core's motion depends on the frames before it).
  for (let f = 0; f <= last; f++) {
    await page.evaluate((t) => window.seek(t), f / FPS);
    if (want && !want.has(f)) continue;
    const file = want ? path.join(path.dirname(out), `tiktok-still-${(f / FPS).toFixed(2)}.jpg`) : path.join(framesDir, `${String(f).padStart(5, "0")}.jpg`);
    await stage.screenshot({ path: file, type: "jpeg", quality: 93 });
    if (want) console.log(file); else if (f % 60 === 0) console.log(`frame ${f}/${total}`);
  }
  await b.close();
  if (want) return;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(framesDir, "%05d.jpg"), "-i", audio,
    "-map", "0:v", "-map", "1:a", "-t", String(duration),
    "-af", `afade=t=out:st=${(duration - 0.6).toFixed(2)}:d=0.6`,
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(FPS),
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], { stdio: "inherit" });
  fs.rmSync(framesDir, { recursive: true, force: true });
  console.log(out);
})();
