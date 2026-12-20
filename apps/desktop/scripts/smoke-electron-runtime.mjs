import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electron from "electron";
import { _electron } from "playwright";

const profile = await mkdtemp(join(tmpdir(), "toonstudio-electron-smoke-"));
const server = createServer((_request, response) => {
  response.writeHead(200, { "Content-Type": "text/html" });
  response.end("<title>ToonStudio Electron smoke</title>");
});
let electronApp;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const entrypoint = new URL("../dist/main.js", import.meta.url).href;
  const bootstrap = join(profile, "bootstrap.mjs");
  // Development launch disables updates; avoid modifying host protocol/shortcut registrations.
  await writeFile(bootstrap, `
    import { app, globalShortcut } from "electron";
    app.setAsDefaultProtocolClient = () => true;
    globalShortcut.register = () => true;
    try { await import(${JSON.stringify(entrypoint)}); }
    catch (error) { console.error(error); app.exit(18); }
  `);
  electronApp = await _electron.launch({
    executablePath: electron,
    args: [`--user-data-dir=${profile}`, bootstrap],
    env: { ...process.env, TOONSTUDIO_DESKTOP_URL: url },
    timeout: 15_000,
  });
  const window = await electronApp.firstWindow({ timeout: 10_000 });
  await window.waitForURL(url, { timeout: 10_000 });
  assert.equal(await window.title(), "ToonStudio Electron smoke");
  const actualVersion = await window.evaluate(() => globalThis.toonstudioDesktop?.getAppVersion());
  assert.match(actualVersion ?? "", /^\d+\.\d+\.\d+/u);
  console.log(`Electron loaded the loopback test page and preload IPC returned app version ${actualVersion}.`);
} finally {
  try { await electronApp?.close(); }
  finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(profile, { force: true, recursive: true });
  }
}
