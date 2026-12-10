import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";

import {
  pngSize,
  verifyDesktopRelease,
} from "./verify-desktop-release.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

/** IHDR만 있는 최소 PNG 바이트를 만든다(크기 검사만 통과하면 된다). */
function minimalPng(width, height) {
  const buffer = Buffer.alloc(24, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

const CAPSULES = [
  { file: "header-capsule.png", width: 920, height: 430 },
  { file: "small-capsule.png", width: 462, height: 174 },
  { file: "main-capsule.png", width: 1232, height: 706 },
  { file: "vertical-capsule.png", width: 748, height: 896 },
  { file: "library-capsule.png", width: 600, height: 900 },
  { file: "library-hero.png", width: 3840, height: 1240 },
  { file: "library-logo.png", width: 1280, height: 720 },
  { file: "community-icon.png", width: 184, height: 184 },
];

/** 검사에 필요한 최소 데스크톱 트리를 임시 디렉터리에 만든다. */
async function makeDesktopTree(overrides = {}) {
  const root = await mkdtemp(join(os.tmpdir(), "desktop-verify-"));
  const desktop = join(root, "apps", "desktop");
  const steamAssets = join(desktop, "steam", "assets");
  await mkdir(join(desktop, "src", "update"), { recursive: true });
  await mkdir(join(desktop, "src", "steam"), { recursive: true });
  await mkdir(join(desktop, "assets"), { recursive: true });
  await mkdir(steamAssets, { recursive: true });
  await mkdir(join(root, "apps", "mobile"), { recursive: true });
  await mkdir(join(root, "scripts"), { recursive: true });

  const writeJson = (path, value) =>
    writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await writeJson(join(root, "package.json"), { version: "0.1.0" });
  await writeJson(join(root, "apps", "mobile", "package.json"), {
    version: "0.1.0",
  });
  await writeJson(join(desktop, "package.json"), { version: "0.1.0" });
  await writeFile(
    join(desktop, "electron-builder.yml"),
    [
      "appId: cloud.toonstudio.desktop",
      "productName: 툰스튜디오",
      "win:",
      "  target: nsis",
      "  target: portable",
      "  icon: assets/icon.ico",
      "mac:",
      "  target: dmg",
      "  target: zip",
      "  icon: assets/icon.icns",
      "protocols:",
      "  - name: ToonStudio",
      "    schemes:",
      "      - toonstudio",
      "publish:",
      "  provider: generic",
      "  url: https://www.toonstudio.cloud/desktop/updates/",
      "",
    ].join("\n"),
    "utf8",
  );
  await writeFile(
    join(desktop, "src", "main.ts"),
    'app.setAsDefaultProtocolClient(DESKTOP_PROTOCOL);\n' +
      "autoUpdater.checkForUpdates();\n" +
      "contextIsolation: true,\n" +
      "nodeIntegration: false,\n" +
      'sandbox: true, preload: path.join(__dirname, "preload.cjs"),\n' +
      "detectSteamRuntime();\n",
    "utf8",
  );
  await writeFile(
    join(desktop, "src", "preload.cts"),
    "contextBridge.exposeInMainWorld(\"toonstudioDesktop\", api);\n",
    "utf8",
  );
  await writeFile(
    join(desktop, "src", "config.ts"),
    "export const DESKTOP_UPDATE_FEED_URL = \"https://www.toonstudio.cloud/desktop/updates/\";\n",
    "utf8",
  );
  await writeFile(join(desktop, "src", "update", "check-update.ts"), "", "utf8");
  await writeFile(
    join(desktop, "src", "steam", "steamworks.ts"),
    "// Steamworks SDK 미연동\n",
    "utf8",
  );
  await writeFile(join(desktop, "assets", "offline.html"), "<html></html>", "utf8");
  await writeFile(
    join(desktop, "assets", "icon.ico"),
    Buffer.from([0x00, 0x00, 0x01, 0x00]),
  );
  await writeFile(join(desktop, "assets", "icon.icns"), Buffer.from("icns", "ascii"));
  await writeJson(join(desktop, "steam", "steam-store-page.json"), {
    appName: "툰스튜디오",
    shortDescription: { ko: "웹툰 창작 스튜디오", en: "Webtoon creation studio" },
    systemRequirements: {
      windows: { minimum: { os: "Windows 10 64비트" } },
      macos: { minimum: { os: "macOS 13" } },
    },
    steamworks: { status: "not-integrated" },
    capsules: CAPSULES.map((capsule) => ({ ...capsule, status: "draft" })),
  });
  for (const capsule of CAPSULES) {
    await writeFile(
      join(steamAssets, capsule.file),
      minimalPng(capsule.width, capsule.height),
    );
  }
  for (const template of ["app-build.template.vdf", "depot-build.template.vdf"]) {
    await writeFile(
      join(desktop, "steam", template),
      '"AppID" "__STEAM_APP_ID__"\n"DepotID" "__STEAM_DEPOT_ID__"\n',
      "utf8",
    );
  }
  // 실제 생성기를 그대로 가져와 구문 검사가 실제 파일을 보게 한다.
  const realGenerator = new URL(
    "./generate-desktop-update-manifest.mjs",
    import.meta.url,
  );
  await copyFile(realGenerator, join(root, "scripts", "generate-desktop-update-manifest.mjs"));

  for (const [relativePath, content] of Object.entries(overrides)) {
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

test("pngSize가 IHDR 크기를 읽는다", async () => {
  const dir = await mkdtemp(join(os.tmpdir(), "desktop-png-"));
  try {
    const path = join(dir, "a.png");
    await writeFile(path, minimalPng(920, 430));
    assert.deepEqual(pngSize(path), { width: 920, height: 430 });
    await writeFile(path, Buffer.from("not-a-png"));
    assert.equal(pngSize(path), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("올바른 데스크톱 트리는 검사를 통과한다", async () => {
  const root = await makeDesktopTree();
  try {
    const result = verifyDesktopRelease(root);
    assert.deepEqual(result.failures, []);
    assert.equal(result.manual.length, 9);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("버전 불일치와 캡슐 크기 오류를 잡는다", async () => {
  const root = await makeDesktopTree({
    "apps/desktop/package.json": JSON.stringify({ version: "0.2.0" }),
    "apps/desktop/steam/assets/header-capsule.png": minimalPng(460, 215),
  });
  try {
    const result = verifyDesktopRelease(root);
    assert.ok(
      result.failures.some((failure) => failure.includes("데스크톱 버전")),
      result.failures.join("\n"),
    );
    assert.ok(
      result.failures.some((failure) => failure.includes("header-capsule.png")),
      result.failures.join("\n"),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("sandbox 창이 ESM preload를 지정하면 실패한다", async () => {
  const root = await makeDesktopTree();
  try {
    const mainPath = join(root, "apps", "desktop", "src", "main.ts");
    const source = await readFile(mainPath, "utf8");
    await writeFile(mainPath, source.replace("preload.cjs", "preload.js"), "utf8");
    assert.equal(verifyDesktopRelease(root).failures.filter((failure) => failure.includes("CommonJS preload")).length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("실제 숫자 App ID와 비밀 파일을 잡는다", async () => {
  const root = await makeDesktopTree({
    "apps/desktop/steam/app-build.template.vdf":
      '"AppID" "480"\n"DepotID" "__STEAM_DEPOT_ID__"\n',
    "apps/desktop/steam_appid.txt": "480\n",
  });
  try {
    const result = verifyDesktopRelease(root);
    assert.ok(
      result.failures.some((failure) => failure.includes("실제 숫자 App ID")),
      result.failures.join("\n"),
    );
    assert.ok(
      result.failures.some((failure) => failure.includes("steam_appid.txt")),
      result.failures.join("\n"),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("실제 저장소도 검사를 통과한다", async () => {
  const realRoot = new URL("..", import.meta.url).pathname;
  const result = verifyDesktopRelease(realRoot);
  assert.deepEqual(result.failures, []);
});
