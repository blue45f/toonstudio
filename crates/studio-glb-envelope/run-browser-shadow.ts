// After `cargo build --manifest-path crates/studio-glb-envelope/Cargo.toml
// --release --target wasm32-unknown-unknown --example browser_shadow`:
// pnpm exec tsx crates/studio-glb-envelope/run-browser-shadow.ts <wasm-path> [chrome-path]
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { chromium } from "playwright";
import { createServer } from "vite";

async function main() {
  const wasmPath = process.argv[2];
  assert.ok(wasmPath, "Provide the built WASM path.");
  const wasm = await readFile(wasmPath);
  const gzipBytes = gzipSync(wasm).byteLength;
  assert.ok(wasm.byteLength <= 96 * 1024 && gzipBytes <= 32 * 1024, "Lab WASM exceeds byte budget");

  const temp = await mkdtemp(join(tmpdir(), "toon-glb-shadow-"));
  const server = await createServer({
    configFile: false,
    cacheDir: temp,
    envDir: false,
    server: { host: "127.0.0.1", port: 0, ws: false },
    plugins: [{
      name: "glb-shadow-lab-home",
      configureServer(devServer) {
        devServer.middlewares.use("/__glb_shadow", (_req, res) => {
          res.setHeader("Content-Type", "text/html");
          res.end("<!doctype html><title>GLB envelope shadow lab</title>");
        });
      },
    }],
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    assert.ok(address && typeof address !== "string");
    const browser = await chromium.launch({ executablePath: process.argv[3] });
    try {
      const page = await browser.newPage();
      const origin = `http://127.0.0.1:${address.port}`;
      await page.route("**/*", (route) => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      await page.goto(`${origin}/__glb_shadow`, { timeout: 15_000 });
      const report = await page.evaluate(async ({ modulePath, bytes }) => {
        const lab = await import(modulePath) as typeof import("./browser-shadow");
        return lab.runBrowserShadow(Uint8Array.from(bytes));
      }, { modulePath: "/crates/studio-glb-envelope/browser-shadow.ts", bytes: [...wasm] });
      assert.ok(report.matched > 0);
      console.log({ ...report, wasmBytes: wasm.byteLength, gzipBytes });
    } finally {
      await browser.close();
    }
  } finally {
    try {
      await server.close();
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
}
void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
