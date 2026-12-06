// Interaction test against live data: select a vehicle, close it, zoom out, pitch, other region.
import {chromium, devices} from "@playwright/test";
const url = process.argv[2] || "http://localhost:4173/";
const proxy = process.env.HTTPS_PROXY ? {server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1"} : undefined;
const b = await chromium.launch({proxy, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]});
const fails = [];
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) fails.push(msg); };
for (const [name, opts] of [["desktop", {viewport: {width: 1280, height: 800}}], ["phone", {...devices["iPhone 13"]}]]) {
  const ctx = await b.newContext({...opts, locale: "de-DE", timezoneId: "Europe/Berlin"});
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => document.getElementById("st").textContent.startsWith("Live") && window.ptl.vehicles?.items.length > 5, null, {timeout: 40000});
  await p.waitForTimeout(1500);
  // pick a moving S/U vehicle near the centre and click on it
  const target = await p.evaluate(() => {
    const {map, vehicles} = window.ptl; const c = map.getCanvas().getBoundingClientRect();
    const cand = vehicles.items.map(it => ({it, pt: map.project(it.pos)}))
      .filter(o => o.pt.x > 360 * (innerWidth > 700) + 40 && o.pt.x < c.width - 80 && o.pt.y > 150 && o.pt.y < c.height - 120)
      .filter((o, _, all) => all.every(q => q === o || Math.hypot(q.pt.x - o.pt.x, q.pt.y - o.pt.y) > 40))
      .sort((a, b) => (b.it.v.moving - a.it.v.moving));
    const o = cand[0]; return o && {x: o.pt.x, y: o.pt.y, line: o.it.t.line, id: o.it.t.id};
  });
  check(!!target, `${name}: found a vehicle on screen (${target?.line})`);
  if (target) {
    await p.mouse.click(target.x, target.y);
    await p.waitForTimeout(300);
    const big = await p.$eval("#info .big", e => e.textContent).catch(() => null);
    check(big === target.line, `${name}: info panel opens for ${target.line} (got ${big})`);
    await p.waitForFunction(() => document.querySelectorAll("#stops li").length > 1 || /konnte nicht/.test(document.getElementById("info").textContent), null, {timeout: 15000}).catch(() => {});
    const stops = await p.$$eval("#stops li", l => l.length).catch(() => 0);
    check(stops > 1, `${name}: stop list loaded (${stops} stops)`);
    const route = await p.evaluate(() => window.ptl.map.querySourceFeatures("route").length);
    check(route > 0, `${name}: route drawn`);
    await p.screenshot({path: `tests/out/${name}-selected.png`});
    await p.click("#iClose");
    check(await p.$eval("#info", e => e.hidden), `${name}: X closes the panel`);
    await p.mouse.click(target.x, target.y); await p.waitForTimeout(300);
    await p.keyboard.press("Escape");
    check(await p.$eval("#info", e => e.hidden), `${name}: Escape closes the panel`);
  }
  // zoomed out: compact dots
  await p.evaluate(() => window.ptl.map.jumpTo({zoom: 11}));
  await p.waitForTimeout(800);
  const layerIds = await p.evaluate(() => window.ptl.vehicles.overlay._deck.props.layers.map(l => l.id));
  check(layerIds.includes("veh-dots"), `${name}: dots at zoom 11`);
  await p.screenshot({path: `tests/out/${name}-z11.png`});
  if (name === "desktop") {
    await p.evaluate(() => window.ptl.map.jumpTo({zoom: 14.5, pitch: 55, bearing: -30, center: [8.6705, 50.1072]}));
    await p.waitForTimeout(5000);
    await p.screenshot({path: `tests/out/${name}-pitch.png`});
    // delay colouring
    await p.evaluate(() => window.ptl.map.jumpTo({pitch: 0, bearing: 0, zoom: 13}));
    await p.click("#cmDelay"); await p.waitForTimeout(800);
    await p.screenshot({path: `tests/out/${name}-delay.png`});
    await p.click("#cmLine");
    // line filter
    await p.fill("#q", "S8"); await p.waitForTimeout(1200);
    const lines = await p.evaluate(() => [...new Set(window.ptl.vehicles.items.map(i => i.t.line))]);
    check(lines.every(l => l === "S8"), `${name}: filter S8 shows only S8 (${lines.join(",")})`);
    await p.fill("#q", "");
    // other region: self-drawing network
    await p.evaluate(() => window.ptl.map.jumpTo({center: [13.40, 52.52], zoom: 13}));
    await p.waitForFunction(() => document.getElementById("dynCount").textContent.startsWith("Selbst"), null, {timeout: 30000}).catch(() => {});
    await p.waitForTimeout(2500);
    check((await p.$eval("#dynCount", e => e.textContent)).startsWith("Selbst"), `${name}: Berlin network draws itself`);
    await p.screenshot({path: `tests/out/${name}-berlin.png`});
  }
  check(errs.length === 0, `${name}: no page errors ${errs.join(" | ")}`);
  await ctx.close();
}
await b.close();
process.exit(fails.length ? 1 : 0);
