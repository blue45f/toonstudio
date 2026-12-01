/**
 * 데스크톱 자동 업데이트 피드를 만든다.
 *
 * electron-updater generic provider가 읽는 피드(latest.yml, latest-mac.yml)와
 * 사람이 확인할 결합본(latest.json)을 만든다. 설치 프로그램 파일(.exe/.zip)의
 * sha512( base64 )와 크기를 계산해 넣는다. .dmg는 업데이터가 쓰지 않으므로
 * 피드에 넣지 않는다.
 *
 * 사용법:
 *   node scripts/generate-desktop-update-manifest.mjs \
 *     --release-dir qa-results/desktop-installer \
 *     --version 0.1.0 \
 *     --output-dir qa-results/desktop-updates \
 *     [--channel latest] [--notes-url https://...] [--release-date 2026-12-01T00:00:00.000Z]
 *
 * 피드 게시: 출력 파일을 apps/web/public/desktop/updates/ 로 복사하고
 * 웹을 배포하면 https://www.toonstudio.cloud/desktop/updates/ 에서 읽힌다.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FEED_SCHEMA_VERSION = 1;

/** 업데이터가 설치 파일로 쓰는 확장자. */
export const DESKTOP_UPDATE_ARTIFACT_EXTENSIONS = {
  win32: ".exe",
  darwin: ".zip",
};

export function parseManifestArguments(argv) {
  const options = {
    releaseDir: "",
    version: "",
    outputDir: "",
    channel: "latest",
    notesUrl: "",
    releaseDate: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) {
        throw new TypeError(`${argument}에는 값이 필요합니다`);
      }
      index += 1;
      return next;
    };
    if (argument === "--release-dir") options.releaseDir = resolve(value());
    else if (argument === "--version") options.version = value();
    else if (argument === "--output-dir") options.outputDir = resolve(value());
    else if (argument === "--channel") options.channel = value();
    else if (argument === "--notes-url") options.notesUrl = value();
    else if (argument === "--release-date") options.releaseDate = value();
    else throw new TypeError(`알 수 없는 인자입니다: ${argument}`);
  }
  if (!options.releaseDir) throw new TypeError("--release-dir이 필요합니다");
  if (!options.version) throw new TypeError("--version이 필요합니다");
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(options.version)) {
    throw new TypeError(`버전 형식이 올바르지 않습니다: ${options.version}`);
  }
  if (!options.outputDir) {
    options.outputDir = join(options.releaseDir, "updates");
  }
  if (options.notesUrl && !options.notesUrl.startsWith("https://")) {
    throw new TypeError("--notes-url은 https만 허용합니다");
  }
  if (options.releaseDate && Number.isNaN(Date.parse(options.releaseDate))) {
    throw new TypeError("--release-date가 날짜가 아닙니다");
  }
  return options;
}

export async function sha512File(filePath) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("base64");
}

function yamlString(value) {
  return `"${value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"')}"`;
}

/** electron-updater generic provider가 읽는 latest.yml 형태를 만든다. */
export function formatLatestYaml({ version, file, releaseDate }) {
  const lines = [
    `version: ${yamlString(version)}`,
    "files:",
    `  - url: ${yamlString(file.url)}`,
    `    sha512: ${yamlString(file.sha512)}`,
    `    size: ${file.size}`,
    `path: ${yamlString(file.url)}`,
    `sha512: ${yamlString(file.sha512)}`,
    `releaseDate: ${yamlString(releaseDate)}`,
  ];
  return `${lines.join("\n")}\n`;
}

export async function collectUpdateArtifacts(releaseDir) {
  const entries = await readdir(releaseDir, { withFileTypes: true });
  const artifacts = { win32: null, darwin: null };
  const skipped = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const fullPath = join(releaseDir, name);
    const metadata = await stat(fullPath);
    if (name.toLowerCase().endsWith(".exe")) {
      artifacts.win32 = {
        url: name,
        sha512: await sha512File(fullPath),
        size: metadata.size,
        mtimeMs: metadata.mtimeMs,
      };
    } else if (name.toLowerCase().endsWith(".zip")) {
      artifacts.darwin = {
        url: name,
        sha512: await sha512File(fullPath),
        size: metadata.size,
        mtimeMs: metadata.mtimeMs,
      };
    } else {
      skipped.push(name);
    }
  }
  return { artifacts, skipped };
}

export async function generateDesktopUpdateManifest(optionsInput = {}) {
  const options = parseManifestArguments(optionsInput.argv ?? process.argv.slice(2));
  const { artifacts, skipped } = await collectUpdateArtifacts(options.releaseDir);
  if (!artifacts.win32 && !artifacts.darwin) {
    throw new Error(
      `업데이트 피드에 넣을 설치 파일(.exe 또는 .zip)이 없습니다: ${options.releaseDir}`,
    );
  }
  const newestMtime = Math.max(
    ...[artifacts.win32, artifacts.darwin]
      .filter(Boolean)
      .map((artifact) => artifact.mtimeMs),
  );
  const releaseDate =
    options.releaseDate || new Date(newestMtime).toISOString();
  await mkdir(options.outputDir, { recursive: true });
  const written = [];
  for (const [platform, fileName] of [
    ["win32", "latest.yml"],
    ["darwin", "latest-mac.yml"],
  ]) {
    const artifact = artifacts[platform];
    if (!artifact) continue;
    const file = {
      url: artifact.url,
      sha512: artifact.sha512,
      size: artifact.size,
    };
    const outputPath = join(options.outputDir, fileName);
    await writeFile(
      outputPath,
      formatLatestYaml({ version: options.version, file, releaseDate }),
      "utf8",
    );
    written.push(outputPath);
  }
  const combined = {
    schemaVersion: FEED_SCHEMA_VERSION,
    version: options.version,
    channel: options.channel,
    releaseDate,
    ...(options.notesUrl ? { notesUrl: options.notesUrl } : {}),
    files: {
      ...(artifacts.win32
        ? {
            win32: {
              url: artifacts.win32.url,
              sha512: artifacts.win32.sha512,
              size: artifacts.win32.size,
            },
          }
        : {}),
      ...(artifacts.darwin
        ? {
            darwin: {
              url: artifacts.darwin.url,
              sha512: artifacts.darwin.sha512,
              size: artifacts.darwin.size,
            },
          }
        : {}),
    },
  };
  const combinedPath = join(options.outputDir, "latest.json");
  await writeFile(combinedPath, `${JSON.stringify(combined, null, 2)}\n`, "utf8");
  written.push(combinedPath);
  return { written, combined, skipped };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await generateDesktopUpdateManifest();
  for (const path of result.written) console.log(`업데이트 피드 생성됨: ${path}`);
  if (result.skipped.length > 0) {
    console.log(`피드에 넣지 않은 파일: ${result.skipped.join(", ")}`);
  }
}
