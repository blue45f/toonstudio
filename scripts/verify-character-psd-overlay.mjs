/** Real headless Chromium, production scene capture and PSD worker, independent decoded layer composition. */
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeCanvas, readPsd } from "ag-psd";
import { chromium } from "playwright";
import { createServer } from "vite";
import { compositeCharacterPsdLayers } from "./lib/character-psd-reference-compositor.mjs";
import { REPO_ROOT, WEB_VITE_ALIASES } from "./lib/repo-paths.mjs";

const output = process.env.TOONSPECTRUM_VERIFY_DIR ?? join(tmpdir(), "character-psd-overlay");
mkdirSync(output, { recursive: true });
const server = await createServer({ root: REPO_ROOT, configFile: false, envFile: false, publicDir: false,
  cacheDir: join(output, "vite-cache"), appType: "custom", logLevel: "error", resolve: { alias: [...WEB_VITE_ALIASES] },
  optimizeDeps: { noDiscovery: true, include: ["three", "ag-psd", "react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "zustand", "@pixiv/three-vrm"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [REPO_ROOT, realpathSync(join(REPO_ROOT, "node_modules"))] } },
  plugins: [{ name: "character-psd-overlay-verifier", configureServer(vite) { vite.middlewares.use((req, res, next) => {
    if (req.url !== "/__character_psd_overlay__") { next(); return; }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end('<!doctype html><html><body><script type="module" src="/apps/web/tools/browser-harnesses/character-psd-overlay.ts"></script></body></html>');
  }); } }],
});
function invariant(value, message) { if (!value) throw new Error(message); }
function compare(actual, reference) {
  const pixels = reference.length / 4; let alphaSum = 0, maxAlpha = 0;
  const black = { sum: 0, overFour: 0 }, white = { sum: 0, overFour: 0 };
  invariant(actual.length === reference.length, "PSD dimensions changed");
  for (let i = 0; i < reference.length; i += 4) {
    const a = actual[i+3], b = reference[i+3], delta = Math.abs(a-b); alphaSum += delta; maxAlpha = Math.max(maxAlpha, delta);
    for (let c = 0; c < 3; c += 1) {
      const x = actual[i+c]*a/255, y = reference[i+c]*b/255, d0 = Math.abs(x-y), d1 = Math.abs(x+255-a-y-255+b);
      black.sum += d0; black.overFour += Number(d0 > 4); white.sum += d1; white.overFour += Number(d1 > 4);
    }
  }
  const metric = value => ({ meanComposite: value.sum/(pixels*3), overFourShare: value.overFour/(pixels*3) });
  return { pixels, meanAlpha: alphaSum/pixels, maxAlpha, black: metric(black), white: metric(white) };
}
initializeCanvas(() => { throw new Error("PSD must decode to raw pixels"); }, (width,height) => ({ width,height,colorSpace:"srgb",data:new Uint8ClampedArray(width*height*4) }));
let browser;
try {
  await server.listen(); const address = server.httpServer.address(); invariant(address && typeof address !== "string", "Verifier port unavailable");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${address.port}/__character_psd_overlay__`);
  await page.waitForFunction(() => Boolean(window.characterPsdOverlayResult), undefined, { timeout: 60_000 });
  const result = await page.evaluate(() => window.characterPsdOverlayResult);
  const evidence = [];
  for (const run of result) {
    const stem = run.split ? "split-pen" : "single-pen", reference = Buffer.from(run.reference, "base64"), psdBytes = Buffer.from(run.psd, "base64");
    const psd = readPsd(psdBytes, { useImageData: true, skipThumbnail: true });
    const stack = compare(compositeCharacterPsdLayers(psd), reference);
    const character = psd.children.find(layer => layer.name === "캐릭터"), lines = psd.children.find(layer => layer.name === "선화");
    const eye = character?.children?.find(layer => layer.name === "눈 하이라이트"), pen = lines?.children?.find(layer => layer.name === "3D 펜선");
    invariant(eye?.imageData && (run.split ? pen?.children?.length === 2 : pen?.imageData), "Editable eye/pen layer missing");
    if (run.split) {
      invariant(pen.children.map(layer => layer.name).join(",") === "아래 펜선,위 펜선", "Pen layer order changed");
      invariant(Math.abs(pen.children[0].opacity - .7) <= 1/255 && Math.abs(pen.children[1].opacity - .5) <= 1/255,
        "Pen layer opacity changed");
    }
    invariant(run.fractional > 0 && /swiftshader|llvmpipe|software/iu.test(run.renderer), "Actual software WebGL required");
    writeFileSync(join(output, `${stem}.png`), Buffer.from(run.png, "base64")); writeFileSync(join(output, `${stem}.psd`), psdBytes);
    evidence.push({ split: run.split, fractional: run.fractional, renderer: run.renderer, inkLayers: run.inkLayers, stack });
  }
  writeFileSync(join(output, "result.json"), JSON.stringify({ browser: browser.version(), errors, evidence }, null, 2));
  invariant(errors.length === 0, errors.join("; "));
  for (const { stack } of evidence) invariant(stack.meanAlpha <= .1 && [stack.black, stack.white].every(bg => bg.meanComposite <= .5 && bg.overFourShare <= .001),
    `Editable PSD exceeded existing tolerance: ${JSON.stringify(stack)}`);
  console.log(JSON.stringify(evidence, null, 2));
} finally { await browser?.close(); await server.close(); }
