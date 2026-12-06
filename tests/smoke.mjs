// Quick visual smoke test against live data: node tests/smoke.mjs [url]
import {chromium, devices} from "@playwright/test";
const url = process.argv[2] || "http://localhost:4173/";
const proxy = process.env.HTTPS_PROXY ? {server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1"} : undefined;
const b = await chromium.launch({proxy, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]});
for (const [name, opts] of [["desktop", {viewport: {width: 1280, height: 800}}], ["phone", {...devices["iPhone 13"]}]]) {
  const ctx = await b.newContext({...opts, locale: "de-DE", timezoneId: "Europe/Berlin"});
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", e => errs.push("pageerror: " + e.message));
  p.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 200)); });
  await p.goto(url, {waitUntil: "load"});
  await p.waitForFunction(() => document.getElementById("st").textContent.startsWith("Live"), null, {timeout: 40000}).catch(() => errs.push("no live status"));
  await p.waitForTimeout(4000);
  const info = await p.evaluate(() => ({st: document.getElementById("st").textContent, n: document.getElementById("sN").textContent,
    layers: window.ptl.map.getStyle().layers.length}));
  console.log(name, JSON.stringify(info));
  await p.screenshot({path: `tests/out/${name}.png`});
  if (name === "desktop") {
    // click the vehicle closest to the centre
    const pt = await p.evaluate(() => {
      const m = window.ptl.map, c = m.getCenter(); let best = null, bd = 1e9;
      for (const it of document.__items || []) {}
      return null;
    });
  }
  console.log(name, "errors:", errs.length ? errs : "none");
  await ctx.close();
}
await b.close();
