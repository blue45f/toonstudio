import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";

import {
  formatLatestYaml,
  generateDesktopUpdateManifest,
  parseManifestArguments,
} from "./generate-desktop-update-manifest.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function sha512Base64(text) {
  return createHash("sha512").update(text).digest("base64");
}

async function makeReleaseDir(files) {
  const dir = await mkdtemp(join(os.tmpdir(), "desktop-update-"));
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content, "utf8");
  }
  return dir;
}

test("인자를 검증한다", () => {
  assert.throws(
    () => parseManifestArguments([]),
    /--release-dir이 필요합니다/,
  );
  assert.throws(
    () => parseManifestArguments(["--release-dir", "/tmp/x"]),
    /--version이 필요합니다/,
  );
  assert.throws(
    () =>
      parseManifestArguments([
        "--release-dir",
        "/tmp/x",
        "--version",
        "0.1",
      ]),
    /버전 형식/,
  );
  assert.throws(
    () =>
      parseManifestArguments([
        "--release-dir",
        "/tmp/x",
        "--version",
        "0.1.0",
        "--notes-url",
        "http://example.com",
      ]),
    /notes-url은 https/,
  );
  assert.throws(
    () =>
      parseManifestArguments([
        "--release-dir",
        "/tmp/x",
        "--version",
        "0.1.0",
        "--unknown",
        "x",
      ]),
    /알 수 없는 인자/,
  );
});

test("latest.yml 형태를 만든다", () => {
  const yaml = formatLatestYaml({
    version: "0.2.0",
    file: { url: "ToonStudio-0.2.0-setup-x64.exe", sha512: "aGVsbG8=", size: 42 },
    releaseDate: "2026-12-01T00:00:00.000Z",
  });
  assert.match(yaml, /version: "0\.2\.0"/);
  assert.match(yaml, /url: "ToonStudio-0\.2\.0-setup-x64\.exe"/);
  assert.match(yaml, /sha512: "aGVsbG8="/);
  assert.match(yaml, /size: 42/);
  assert.match(yaml, /path: "ToonStudio-0\.2\.0-setup-x64\.exe"/);
  assert.match(yaml, /releaseDate: "2026-12-01T00:00:00\.000Z"/);
});

test("설치 파일에서 피드를 만들고 해시를 검증한다", async () => {
  const releaseDir = await makeReleaseDir({
    "ToonStudio-0.2.0-setup-x64.exe": "windows-installer-bytes",
    "ToonStudio-0.2.0-mac.zip": "mac-installer-bytes",
    "ToonStudio-0.2.0.dmg": "dmg-is-not-in-feed",
  });
  const outputDir = join(releaseDir, "updates");
  try {
    const result = await generateDesktopUpdateManifest({
      argv: [
        "--release-dir",
        releaseDir,
        "--version",
        "0.2.0",
        "--output-dir",
        outputDir,
        "--release-date",
        "2026-12-01T00:00:00.000Z",
      ],
    });
    assert.deepEqual(result.skipped, ["ToonStudio-0.2.0.dmg"]);
    const windowsFeed = await readFile(join(outputDir, "latest.yml"), "utf8");
    assert.match(windowsFeed, /version: "0\.2\.0"/);
    assert.match(windowsFeed, /ToonStudio-0\.2\.0-setup-x64\.exe/);
    assert.ok(windowsFeed.includes(sha512Base64("windows-installer-bytes")));
    const macFeed = await readFile(join(outputDir, "latest-mac.yml"), "utf8");
    assert.match(macFeed, /ToonStudio-0\.2\.0-mac\.zip/);
    assert.ok(macFeed.includes(sha512Base64("mac-installer-bytes")));
    const combined = JSON.parse(
      await readFile(join(outputDir, "latest.json"), "utf8"),
    );
    assert.equal(combined.version, "0.2.0");
    assert.equal(combined.channel, "latest");
    assert.equal(combined.files.win32.size, "windows-installer-bytes".length);
    assert.equal(combined.files.darwin.size, "mac-installer-bytes".length);
    assert.equal(
      combined.files.win32.sha512,
      sha512Base64("windows-installer-bytes"),
    );
  } finally {
    await rm(releaseDir, { recursive: true, force: true });
  }
});

test("설치 파일이 하나만 있어도 그 플랫폼 피드만 만든다", async () => {
  const releaseDir = await makeReleaseDir({
    "ToonStudio-0.2.0-setup-x64.exe": "windows-only",
  });
  const outputDir = join(releaseDir, "updates");
  try {
    const result = await generateDesktopUpdateManifest({
      argv: [
        "--release-dir",
        releaseDir,
        "--version",
        "0.2.0",
        "--output-dir",
        outputDir,
        "--release-date",
        "2026-12-01T00:00:00.000Z",
      ],
    });
    assert.equal(result.written.length, 2);
    const combined = JSON.parse(
      await readFile(join(outputDir, "latest.json"), "utf8"),
    );
    assert.equal(combined.files.win32.url, "ToonStudio-0.2.0-setup-x64.exe");
    assert.equal(combined.files.darwin, undefined);
  } finally {
    await rm(releaseDir, { recursive: true, force: true });
  }
});

test("설치 파일이 없으면 실패한다", async () => {
  const releaseDir = await makeReleaseDir({
    "README.txt": "no-installer-here",
  });
  try {
    await assert.rejects(
      () =>
        generateDesktopUpdateManifest({
          argv: ["--release-dir", releaseDir, "--version", "0.2.0"],
        }),
      /설치 파일\(.exe 또는 .zip\)이 없습니다/,
    );
  } finally {
    await rm(releaseDir, { recursive: true, force: true });
  }
});
