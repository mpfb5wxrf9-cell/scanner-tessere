// Genera le icone PNG dall'SVG con Chromium (Playwright). Uso: node scripts/icons.cjs
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, "icon.svg"), "utf8");
  const b = await chromium.launch();
  const p = await b.newPage();
  // [file, lato, margine (icona "maskable" con area di sicurezza), angoli arrotondati]
  for (const [name, size, pad, radius] of [["icon-512.png", 512, 0, 0], ["icon-192.png", 192, 0, 0], ["icon-180.png", 180, 0, 0], ["favicon-64.png", 64, 0, 0.22]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;border-radius:${radius * size}px;overflow:hidden;padding:${pad}px;box-sizing:border-box">${svg.replace("<svg ", `<svg width="${size - 2 * pad}" height="${size - 2 * pad}" `)}</div></body></html>`);
    await p.screenshot({ path: path.join(__dirname, "..", "public", name), omitBackground: true });
  }
  await b.close();
})();
