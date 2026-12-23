/**
 * 로컬 Vite에서 원본 VRM의 포즈·표정, 손 또는 헤어 격자를 한 모델씩 촬영한다. 기본 실행은 검증만 한다.
 * pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm --write
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium } from "playwright";

import { CHARACTER_HAIR_SHEETS } from "../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-hair-sheets";
import {
  CHARACTER_PERFORMANCE_SHEETS,
  characterPerformanceStem,
} from "../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-performance-sheets";
import { listCharacterSlotEntries } from "../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-catalog";
import { SAMPLE_VRM_ENTRIES, SAMPLE_VRM_ID, selectableSampleVrmUrl } from "../apps/web/src/domains/creator/vrm/vrm-library";

import type { renderCharacterHairGallery } from "../apps/web/tools/browser-harnesses/character-hair-gallery";
import type { renderCharacterPerformanceGallery } from "../apps/web/tools/browser-harnesses/character-performance-gallery";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = resolve(root, "apps/web/public");
const output = resolve(publicRoot, "assets/3d/characters/thumbnails/performance");
const usage = "pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm [--hands | --hair] [--write] [--json]";
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// public/vrm/LICENSES.md와 배포 파일을 대조한 원본만 허용한다. 교체 시 출처·이용조건부터 다시 확인한다.
// 루미는 pixiv Inc. VRM1_Constraint_Twist_Sample (VRM Public License 1.0).
// 나머지는 CC0 샘플과 자체 제작 CC0 모델이다. 별도 고지가 필요한 모델과 퇴역 모델은 포함하지 않는다.
const approvedSources = new Map([
  ["sample-vrm", "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2"],
  ["shion", "d5f5b72236b5e3225d452c2bdb6d3b63f09263fb377400f18fa451b2091fe82d"],
  ["shino", "ef8f05c5e0c718a07ad6f455b3f302cd4d76c4e526aec68ae362a3c3569d1832"],
  ["fumi", "55c936af29b1b533276a89fe327783eb377be637512302f2375e4c3442ac3418"],
  ["kage", "dd2904a46c019e614e17561145a389587e32e475b199246e8bb62bffc81de93b"],
  ["vivi", "17b5c9dc2a5c8f0ce68e2e6f220688c4b2a6842a45b9a9917875e5923cc9cb56"],
  ["vita", "77d4494fac38d1e8177746a28b8c5951b92742341c689de0844de96b3e56748d"],
  ["rubin", "a6cdd81f10fa710303903851b7cf94aea6694fc0f2d63bc695e9df9673b22fed"],
  ["ts-vrm-hero-v1-academy-female-blazer", "733b0cf6c28f95ba5763b605ee1acbf37e2450c07bdaf5c6833630b79859a7e3"],
  ["ts-vrm-hero-v1-academy-male", "951576dd3911fbcb008ecbcd161b903dd2fd993df8bfd12e8ed61a93687bdcbe"],
  ["ts-vrm-hero-v1-action-hunter", "465d6f0db7e5df98faef868c4cad390d46ce2fc27aac55c30ad231e0c4c69dc3"],
  ["ts-vrm-hero-v1-chibi-mascot", "c5dca262b8e638ae685178904032ff06c935152be3a7629eb47137c7b8d9dee9"],
  ["ts-vrm-hero-v1-rofan-duke", "23d60b6daeed3db5e980592295f3a7de024fc36868e2e5989e1e7e4cf5249f07"],
  ["ts-vrm-hero-v1-rofan-empress", "9b02a08a7323dadd901eba7f348a3a5b3703c7169450be6e75b717ca7bad44d4"],
  ["ts-vrm-hero-v1-romance-female", "5d6279f2748b8b23f69989023a603908ffc61b6563dc5b225fa4459044d85e5c"],
  ["ts-vrm-hero-v1-romance-male", "da0fda1a3eda886e85cb1e3ef9c4911f36b1e15cbe3242bbd8e6425ea0cb83b7"],
]);

// 치마를 입은 모델. 다리를 들거나 벌리는 자세를 앞에서 찍으면 속옷이 보이므로 그 칸은 새로 찍지 않고 지금 그림을 둔다.
const skirted = new Set([
  "shion", "shino", "kage", "vivi", "vita", "rubin",
  "ts-vrm-hero-v1-academy-female-blazer", "ts-vrm-hero-v1-rofan-empress", "ts-vrm-hero-v1-romance-female",
]);

type CaptureWindow = Window & {
  capturePerformance?: (url: string, hands: boolean, keepLifted: string | null) =>
    ReturnType<typeof renderCharacterPerformanceGallery> | ReturnType<typeof renderCharacterHairGallery>;
};

async function capture(origin: string, url: string, source: Buffer, hands: boolean, hair: boolean, keepLifted: string | null) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    // 실제 로컬 문서에서 시작해야 Chromium이 개발 서버의 모듈 연결을 같은 네트워크로 인식한다.
    const entry = origin + "/tools/browser-harnesses/character-performance-gallery.html" + (hair ? "?hair" : "");
    let errors = 0;
    let reads = 0;
    page.on("pageerror", () => { errors++; });
    page.on("requestfailed", () => { errors++; });
    page.on("console", (message) => { if (message.type() === "error") errors++; });
    await page.route("**/*", async (route) => {
      const request = new URL(route.request().url());
      if (request.origin !== origin || route.request().method() !== "GET") return route.abort("blockedbyclient");
      // 디스크에서 해시를 확인한 바로 그 바이트만 제공한다. VRM의 외부 모델 요청은 허용하지 않는다.
      if (request.href === origin + url) {
        reads++;
        return route.fulfill({ contentType: "model/gltf-binary", body: source });
      }
      if (request.pathname.startsWith("/vrm/")) return route.abort("blockedbyclient");
      return route.continue();
    });
    const response = await page.goto(entry, { waitUntil: "domcontentloaded", timeout: 120_000 });
    assert.ok(response?.ok() && page.url() === entry, "로컬 촬영 페이지를 불러올 수 없습니다.");
    await page.waitForFunction(() => typeof (window as CaptureWindow).capturePerformance === "function", undefined, { timeout: 120_000 });
    const sheets = await page.evaluate(async ({ path, portraits, kept }) => {
      const render = (window as CaptureWindow).capturePerformance;
      if (!render) throw new Error("작업실 카드 촬영기를 불러오지 못했어요.");
      return render(path, portraits, kept);
    }, { path: url, portraits: hands, kept: keepLifted });
    assert.equal(reads, 1, "승인된 원본을 한 번만 불러와야 합니다.");
    assert.equal(errors, 0, "콘솔·네트워크 오류가 발생했습니다. 로컬 Vite 상태를 확인하세요.");
    return sheets;
  } finally {
    await browser.close();
  }
}

async function writeSheets(files: readonly { name: string; bytes: Buffer }[]) {
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".gallery-"));
  try {
    for (const { name, bytes } of files) await writeFile(join(staging, name), bytes);
    for (const { name } of files) await rename(join(staging, name), join(output, name));
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: "string", default: SAMPLE_VRM_ID },
      hands: { type: "boolean" },
      hair: { type: "boolean" },
      write: { type: "boolean" },
      "dry-run": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const [address] = positionals;
  assert.ok(positionals.length === 1 && /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/?$/u.test(address),
    "실행 중인 로컬 Vite 주소 한 개를 지정하세요.");
  assert.ok(!(values.write && values["dry-run"]), "저장과 읽기 전용 검증 중 하나만 선택하세요.");
  assert.ok(!(values.hands && values.hair), "손 또는 헤어 한 종류만 선택하세요.");
  const { origin } = new URL(address);
  const id = values.model;
  const url = selectableSampleVrmUrl(id);
  const approved = approvedSources.get(id);
  assert.ok(approved && SAMPLE_VRM_ENTRIES.some((entry) => entry.id === id)
    && url && /^\/vrm\/[\w/-]+\.vrm$/u.test(url), "현재 작업실에서 촬영을 허용한 모델만 선택할 수 있습니다.");
  const source = await readFile(resolve(publicRoot, url.slice(1)));
  assert.ok(sha256(source) === approved, "캐릭터 원본이 변경됐습니다. 이용 조건과 파일 해시를 다시 확인하세요.");
  const stem = characterPerformanceStem(id);
  assert.ok(stem, "작업실에서 승인한 모델과 촬영 대상이 다릅니다.");
  const keepLifted = skirted.has(id) && !values.hands && !values.hair
    ? `/${relative(publicRoot, output).replaceAll("\\", "/")}/${stem}-pose.webp` : null;
  const gallery = await capture(origin, url, source, Boolean(values.hands), Boolean(values.hair), keepLifted);
  const expected = values.hair ? Object.keys(CHARACTER_HAIR_SHEETS)
    : values.hands ? ["hand-left", "hand-right"] : ["pose", "expression"];
  assert.deepEqual(gallery.map(sheet => sheet.kind), expected);
  const files = gallery.map(sheet => {
    const { kind, webp, cells, width, height, columns, rows } = sheet;
    const slot = kind === "hand-left" || kind === "hand-right" ? "hand-pose"
      : kind === "expression" || kind === "pose" ? kind : "hair";
    const name = `${stem}-${kind}.webp`;
    assert.deepEqual(cells.map((cell) => cell.id), listCharacterSlotEntries(slot).map((entry) => entry.id),
      "작업실과 촬영기의 카드 순서가 다릅니다. 현재 작업본의 Vite를 다시 실행하세요.");
    const spec = { ...CHARACTER_PERFORMANCE_SHEETS, ...CHARACTER_HAIR_SHEETS }[kind];
    assert.equal(width, 160 * spec.columns);
    assert.equal(height, 200 * spec.rows);
    assert.ok(webp.startsWith("data:image/webp;base64,"), "촬영 결과가 WebP 형식이 아닙니다.");
    assert.deepEqual({ columns, rows, ids: cells.map((cell) => cell.id) }, spec,
      "카드 구성이 달라졌습니다. 촬영 순서와 모든 모델의 미리보기를 함께 갱신하세요.");
    const bytes = Buffer.from(webp.slice(webp.indexOf(",") + 1), "base64");
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    assert.equal(bytes.readUInt32LE(4) + 8, bytes.length, "WebP 데이터가 잘렸습니다.");
    const report = {
      name, width, height, columns, rows, byteLength: bytes.length, sha256: sha256(bytes),
      ...("originalHairColors" in sheet ? { originalHairColors: sheet.originalHairColors } : {}),
      cells: cells.map(({ id: entryId, margins, missing }) => ({
        id: entryId, margins, status: margins === null ? "kept" : missing.length ? "partial" : "supported", missing,
      })),
    };
    return { name, bytes, report };
  });
  if (values.write) await writeSheets(files);
  if (values.json) {
    console.log(JSON.stringify({ id, sourceSha256: approved, written: Boolean(values.write), sheets: files.map(({ report }) => report) }));
  } else {
    for (const { name, report } of files) {
      console.log(`${name} · ${report.cells.length}칸 · ${report.width}×${report.height} · ${report.byteLength}바이트 · ${values.write ? "저장" : "검증"} 완료`);
      const kept = report.cells.filter((cell) => cell.status === "kept").length;
      if (kept) console.log(`다리를 들거나 벌리는 ${kept}칸은 지금 그림 유지`);
      for (const cell of report.cells) {
        if (cell.missing.length) console.log(`${cell.id} 일부 적용 · 미지원 항목 ${cell.missing.join(", ")}`);
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "캐릭터 카드를 생성하지 못했습니다.");
  console.error(`로컬 Vite와 Chromium을 확인한 뒤 다시 실행하세요.\n${usage}`);
  process.exitCode = 1;
});
