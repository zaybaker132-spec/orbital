// Renders marketing/brand/wallpaper.html (the white lockup on black) at each screen's native resolution into marketing/brand/wallpapers/.
//   node scripts/render-wallpapers.cjs            (all sizes)
//   node scripts/render-wallpapers.cjs 2560x1664  (one size)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const SIZES = {
  "macbook-air-13": [2560, 1664], "macbook-air-15": [2880, 1864], "macbook-pro-14": [3024, 1964], "macbook-pro-16": [3456, 2234],
  "imac-24": [4480, 2520], "studio-display-5k": [5120, 2880], "4k": [3840, 2160], "1440p": [2560, 1440], "1080p": [1920, 1080],
  "ultrawide": [3440, 1440], "iphone-pro-max": [1320, 2868], "iphone-pro": [1206, 2622],
};
const root = path.join(__dirname, "..");
const outDir = path.join(root, "marketing", "brand", "wallpapers");
fs.mkdirSync(outDir, { recursive: true });
const only = process.argv[2];
(async () => {
  const b = await chromium.launch();
  for (const [name, [w, h]] of Object.entries(SIZES)) {
    if (only && only !== `${w}x${h}` && only !== name) continue;
    const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(`file://${path.join(root, "marketing", "brand", "wallpaper.html")}?w=${w}&h=${h}`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
    const file = path.join(outDir, `orbital-wallpaper-${name}-${w}x${h}.png`);
    await (await page.$("#stage")).screenshot({ path: file });
    await page.close();
    console.log(file);
  }
  await b.close();
})();
