/**
 * 로컬 Vite와 Chromium에서 웹툰 장면 한 개의 카드·큰 그림·배역을 함께 검증한다.
 * pnpm exec tsx scripts/generate-studio-scene-illustrations.mts http://127.0.0.1:5199 --scene last-bus --json
 * 장르 묶음은 --bundle palace-pets, 한 장소는 --location tripo-stage-detective-office를 지정한다.
 * 배역별 표정은 --expressions seoyun, 전체 배역은 --expressions all을 지정한다.
 * 투명 포즈 8칸은 --poses seoyun, 공방 인물은 --poses workshop, 전체는 --poses all을 지정한다.
 * 저장은 --write로만 실행한다. 카메라나 배역이 바뀌면 그 장면의 모든 그림을 함께 교체한다.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium } from "playwright";

import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, STUDIO_BG3D_GLB_MAX_BYTES, validateStudioBg3dGlb,
} from "../apps/web/src/domains/creator/bg3d/studio-bg3d-glb-validation";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-meshopt";
import { WEBTOON_STAGE_FOLDER } from "../apps/web/src/domains/creator/bg3d/studio-stage-illustrated-models";
import {
  resolveGenreStarterBundleSpawnPlan, selectableStageLocations, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  type StudioStageGenreStarterBundle, type StudioStageVerifiedMcpAssetEntry,
} from "../apps/web/src/domains/creator/bg3d/studio-stage-mcp-asset-packs";
import {
  WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, webtoonStageModel,
  type StudioWebtoonScene,
} from "../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes";
import { WORKSHOP_CAST } from "../apps/web/src/domains/creator/bg3d/studio-stage-workshop";
import {
  PORTRAIT_EDGE, PORTRAIT_SHEET_BYTES, selectStudioPortraitGallery,
} from "../apps/web/tools/browser-harnesses/studio-portrait-illustrations";
import {
  POSE_SHEET_BYTES, POSE_TILE_HEIGHT, POSE_TILE_WIDTH, selectStudioPoseGallery,
} from "../apps/web/tools/browser-harnesses/studio-pose-illustrations";

import type { StudioStageActorCatalogEntry } from "../apps/web/src/domains/creator/bg3d/studio-stage-actor-catalog";
import type { renderStudioSceneIllustrations } from "../apps/web/tools/browser-harnesses/studio-scene-illustrations";

const publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/web/public");
const folder = join(publicRoot, WEBTOON_STAGE_FOLDER);
const usage = "pnpm exec tsx scripts/generate-studio-scene-illustrations.mts http://127.0.0.1:5199 [--scene last-bus | --bundle palace-pets | --location tripo-stage-detective-office | --poses seoyun | --poses workshop | --poses all | --expressions all] [--dry-run | --write] [--json]";
type Subject = StudioWebtoonScene | StudioStageGenreStarterBundle | StudioStageVerifiedMcpAssetEntry | ReturnType<typeof selectStudioPoseGallery> | ReturnType<typeof selectStudioPortraitGallery>;
type CaptureWindow = Window & { captureStudioScene?: typeof renderStudioSceneIllustrations };
type Capture = Awaited<ReturnType<typeof renderStudioSceneIllustrations>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function workshopTriangles(model: string, entry: StudioStageActorCatalogEntry) {
  const asset = WORKSHOP_CAST.find(actor => actor.id === model);
  assert.ok(asset === entry && asset.kind === "rigged-character" && asset.rightsLicenseTier === "CC BY 4.0"
    && asset.assetUrl === `/assets/3d/toonstudio-props/workshop/${model}.glb`
    && asset.attribution && asset.licenseUrl === "https://creativecommons.org/licenses/by/4.0/",
    "배포 목록에 등록된 공방 인물과 저작자 표시를 확인하세요.");
  const receipt: unknown = JSON.parse(await readFile(join(publicRoot, asset.assetUrl.replace(/\.glb$/u, ".json")), "utf8"));
  assert.ok(isRecord(receipt) && isRecord(receipt.asset) && isRecord(receipt.checks) && isRecord(receipt.checks.Blender),
    "공방 인물의 원본과 Blender 검사 내역을 확인하세요.");
  assert.equal(receipt.asset.id, model);
  assert.equal(receipt.asset.sha256, "sha256:" + asset.sha256);
  assert.equal(receipt.asset.bytes, asset.byteLength);
  assert.equal(receipt.license, asset.rightsLicenseTier);
  const count = receipt.checks.Blender.triangles;
  assert.ok(typeof count === "number" && Number.isSafeInteger(count) && count > 0, "공방 인물의 삼각형 수를 확인하세요.");
  return count;
}

async function verifyModels(scene: Subject) {
  const sources = new Map<string, Buffer>();
  const verified = [];
  for (const profile of ["desktop", "mobile"] as const) {
    let usedBytes = 0;
    const members = "poses" in scene ? selectStudioPoseGallery(scene.id, profile).actors
      : "members" in scene || "actors" in scene
      ? ("actors" in scene ? scene.actors.map(({ model }) => model)
        : [...new Set([...scene.members.map(member => member.model), ...WEBTOON_STAGE_CAST])])
        .map(model => ({ model, entry: webtoonStageModel(model, profile) }))
      : ("assetIds" in scene ? resolveGenreStarterBundleSpawnPlan(scene.id, [], profile)
        : selectableStageLocations(profile).filter(entry => entry.id === scene.id))
        .map(entry => ({ model: entry.id, entry }));
    if ("assetUrl" in scene) assert.equal(members.length, 1, "촬영할 장소의 기기별 원본을 확인하세요.");
    if ("assetIds" in scene) assert.deepEqual(members.map(member => member.model), scene.assetIds);
    for (const { model, entry } of members) {
      const { assetUrl, byteLength, sha256 } = entry;
      let triangles: number;
      if ("triangles" in entry) {
        assert.ok(/^\/(?:assets\/3d\/webtoon-scenes|models\/(?:tripo3d|meshy)-mcp)\/[\w-]+\.glb$/u.test(assetUrl)
          && entry.rightsLicenseTier === "paid-api-commercial", "촬영이 허용된 내부 장면 모델만 사용할 수 있습니다.");
        assert.ok(typeof entry.triangles === "number" && Number.isSafeInteger(entry.triangles) && entry.triangles > 0,
          "장면 모델의 삼각형 수를 확인하세요.");
        triangles = entry.triangles;
      } else {
        assert.ok("poses" in scene, "공방 배역은 개별 포즈로 촬영하세요.");
        triangles = await workshopTriangles(model, entry);
      }
      const result = await validateStudioBg3dGlb(await readFile(join(publicRoot, assetUrl)), {
        declared: { byteSize: byteLength, mimeType: "model/gltf-binary", sha256: "sha256:" + sha256 },
        budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, profile,
        cumulative: { usedBytes, maximumBytes: STUDIO_BG3D_GLB_MAX_BYTES },
        supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
      });
      if (!result.ok) throw new Error(`${profile} ${model} GLB 검사 실패 (${result.code}).`);
      assert.ok(result.verifiedSha256 === "sha256:" + sha256 && result.metrics.triangles === triangles,
        `${profile} ${model} 원본 정보가 달라졌습니다.`);
      usedBytes = result.cumulativeBytesAfter;
      verified.push({ model, profile, byteLength, triangles, sha256 });
      if (profile === "desktop") sources.set(assetUrl, Buffer.from(result.verifiedBytes));
    }
  }
  return { sources, verified };
}

async function capture(origin: string, scene: Subject, sources: ReadonlyMap<string, Buffer>) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const entry = origin + "/__studio-scene-illustrations";
    const pending = new Set(sources.keys());
    let errors = 0;
    page.on("pageerror", () => { errors++; });
    page.on("requestfailed", () => { errors++; });
    page.on("console", message => { if (message.type() === "error") errors++; });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") return route.abort("blockedbyclient");
      if (url.href === entry) return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="module">
          import { renderStudioSceneIllustrations } from "/tools/browser-harnesses/studio-scene-illustrations.ts";
          window.captureStudioScene = renderStudioSceneIllustrations;
        </script>`,
      });
      const bytes = sources.get(url.pathname);
      if (bytes && !url.search && pending.delete(url.pathname)) {
        return route.fulfill({ contentType: "model/gltf-binary", body: bytes });
      }
      if (/\.(?:glb|gltf|vrm)$/iu.test(url.pathname)) return route.abort("blockedbyclient");
      return route.continue();
    });
    await page.goto(entry, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForFunction(() => typeof (window as CaptureWindow).captureStudioScene === "function", undefined, { timeout: 120_000 });
    const kind = "portraits" in scene ? "expressions" : "actors" in scene ? "poses" : "members" in scene ? "scene" : "assetIds" in scene ? "bundle" : "location";
    const result = await page.evaluate(async ({ id, kind }) => {
      const render = (window as CaptureWindow).captureStudioScene;
      if (!render) throw new Error("장면 촬영기를 불러오지 못했어요.");
      return render(id, kind);
    }, { id: scene.id, kind } as const);
    assert.deepEqual(result.preset, scene, "장면 정보가 다릅니다. 현재 작업본에서 Vite를 다시 실행하세요.");
    assert.equal(pending.size, 0, "검증한 원본 모델 중 촬영에 빠진 파일이 있습니다.");
    assert.equal(errors, 0, "콘솔·네트워크 오류가 발생했습니다. 로컬 Vite 상태를 확인하세요.");
    return result;
  } finally {
    await browser.close();
  }
}

/** sRGB 캔버스에 Chromium이 덧붙이는 ICCP만 떼고 압축 화소와 배역 투명도는 그대로 둔다. */
function compactSrgbCard(bytes: Buffer, alpha: boolean) {
  if (bytes.toString("ascii", 8, 16) !== "WEBPVP8X" || !(bytes[20] & 0x20)) return bytes;
  assert.equal(bytes.readUInt32LE(16), 10);
  assert.equal(bytes[20], alpha ? 0x30 : 0x20);
  assert.equal(bytes.toString("ascii", 30, 34), "ICCP");
  const length = bytes.readUInt32LE(34);
  const offset = 38 + length + length % 2;
  assert.equal(bytes.toString("ascii", offset, offset + 4), alpha ? "ALPH" : "VP8 ");
  const packed = Buffer.concat([bytes.subarray(0, alpha ? 30 : 12), bytes.subarray(offset)]);
  if (alpha) packed[20] = 0x10;
  packed.writeUInt32LE(packed.length - 8, 4);
  return packed;
}

function verifyImages({ preset, files, checkedPairs }: Capture) {
  const { id } = preset;
  const poses = "poses" in preset;
  const portraits = new Map("portraits" in preset ? preset.actors.map(({ model, expressions }) =>
    ["expressions/" + model + ".webp", expressions.length * PORTRAIT_EDGE] as const) : []);
  const set = !("members" in preset);
  const preview = "assetUrl" in preset ? `previews/location-${id}.webp` : `previews/bundle-${id}.webp`;
  const seats = set ? 0 : preset.members.filter(({ model }) => WEBTOON_STAGE_CAST.some(actor => actor === model)).length;
  assert.ok(set || seats === 1 || seats === 2, "장면의 배역 수가 올바르지 않습니다.");
  assert.equal(checkedPairs, seats === 2 ? WEBTOON_STAGE_CAST.length ** 2 : 0, "배역 겹침 검사가 빠졌습니다.");
  const stage = set ? `catalog/${id}.webp` : `previews/${id}-stage.webp`;
  const layers = ["left", "right"].slice(0, seats).map(side =>
    WEBTOON_STAGE_CAST.map(actor => `previews/${id}-${side}-${actor}.webp`));
  const transparent = new Set(poses ? preset.actors.map(({ model }) => `poses/${model}.webp`) : layers.flat());
  const expected = new Set(portraits.size ? portraits.keys() : poses ? transparent : set ? [stage, preview] : [stage, ...transparent, ...["", "-set"].flatMap(suffix =>
    [`${id}${suffix}.webp`, `previews/${id}${suffix}.webp`])]);
  const lengths = new Map<string, number>();
  const images = files.map(({ url, webp, byteLength, quality, pixels }) => {
    const name = url.slice(WEBTOON_STAGE_FOLDER.length + 1);
    assert.ok(url === WEBTOON_STAGE_FOLDER + "/" + name && expected.delete(name), "중복되거나 알 수 없는 카드 경로입니다.");
    const alpha = transparent.has(name);
    const portraitWidth = portraits.get(name);
    const [width, height] = portraitWidth ? [portraitWidth, PORTRAIT_EDGE] : poses ? [POSE_TILE_WIDTH * preset.poses.length, POSE_TILE_HEIGHT]
      : name.startsWith("previews/") ? [960, 612] : [480, 306];
    assert.ok(webp.startsWith("data:image/webp;base64,"), "WebP로 인코딩되지 않았습니다.");
    const raw = Buffer.from(webp.slice(webp.indexOf(",") + 1), "base64");
    assert.ok(raw.length === byteLength && raw.length > 1024 && raw.toString("ascii", 0, 4) === "RIFF"
      && raw.readUInt32LE(4) + 8 === raw.length, "WebP가 손상되었습니다 (" + name + ").");
    const bytes = compactSrgbCard(raw, alpha);
    assert.ok(bytes.length > 1024, name);
    assert.equal(bytes.toString("ascii", 8, 16), alpha ? "WEBPVP8X" : "WEBPVP8 ", name);
    if (alpha) {
      if (poses) assert.ok(bytes.length <= POSE_SHEET_BYTES, `포즈 그림이 56KiB를 넘었습니다 (${name}).`);
      assert.ok((bytes[20] & 0x10) && pixels && pixels >= 1500 && pixels <= 120000, `배역 투명도 오류 (${name}).`);
      assert.deepEqual([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1], [width, height], name);
    } else {
      const limit = portraitWidth ? PORTRAIT_SHEET_BYTES : (width === 960 ? 96 : 48) * 1024;
      assert.ok(bytes.length <= limit, name + " 크기가 " + limit / 1024 + "KiB를 넘었습니다.");
      assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], [width, height], name);
    }
    lengths.set(name, bytes.byteLength);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { name, bytes, report: { name, width, height, byteLength: bytes.byteLength, quality, pixels, sha256 } };
  });
  assert.equal(expected.size, 0, "촬영에서 빠진 카드가 있습니다.");
  const size = (name: string) => lengths.get(name) ?? Infinity;
  const maxCompositeBytes = poses || portraits.size ? Math.max(...lengths.values()) : set ? size(preview)
    : layers.reduce((sum, names) => sum + Math.max(...names.map(size)), size(stage));
  assert.ok(maxCompositeBytes <= 160 * 1024, "무대와 배역 조합이 160KiB를 넘었습니다.");
  return { images, maxCompositeBytes };
}

/** 같은 장면의 동시 교체를 막고 도중에 실패하면 먼저 교체한 파일도 복구한다. */
async function publish(id: string, images: readonly { name: string; bytes: Buffer }[]) {
  for (const { name } of images) await mkdir(dirname(join(folder, name)), { recursive: true });
  const staging = join(folder, `.${id}-illustrations`);
  await mkdir(staging);
  const rollback: Array<() => Promise<void>> = [];
  let keepBackups = false;
  try {
    for (const [index, { bytes }] of images.entries()) await writeFile(join(staging, String(index)), bytes);
    for (const [index, { name }] of images.entries()) {
      const target = join(folder, name);
      const backup = join(staging, index + ".backup");
      let existed = true;
      try {
        await copyFile(target, backup);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
        existed = false;
      }
      await rename(join(staging, String(index)), target);
      rollback.push(() => existed ? rename(backup, target) : unlink(target));
    }
  } catch (error) {
    const results = await Promise.allSettled(rollback.map(undo => undo()));
    keepBackups = results.some(result => result.status === "rejected");
    if (keepBackups) throw new Error(`일부 그림을 복구하지 못했습니다. .${id}-illustrations 폴더의 백업을 확인하세요.`, { cause: error });
    throw error;
  } finally {
    if (!keepBackups) await rm(staging, { force: true, recursive: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      scene: { type: "string" }, bundle: { type: "string" }, location: { type: "string" }, poses: { type: "string" },
      expressions: { type: "string" },
      write: { type: "boolean" }, "dry-run": { type: "boolean" }, json: { type: "boolean" },
    },
  });
  const [address] = positionals;
  assert.ok(positionals.length === 1 && /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/?$/u.test(address),
    "실행 중인 로컬 Vite 주소 한 개를 지정하세요.");
  assert.ok(!(values.write && values["dry-run"]), "저장과 읽기 전용 검증 중 하나만 선택하세요.");
  assert.ok([values.scene, values.bundle, values.location, values.poses, values.expressions].filter(item => item !== undefined).length <= 1,
    "장면, 장소, 장르 묶음, 배역 포즈, 표정 중 하나만 지정하세요.");
  const scene = values.expressions !== undefined ? selectStudioPortraitGallery(values.expressions)
    : values.poses !== undefined ? selectStudioPoseGallery(values.poses) : values.location !== undefined
    ? selectableStageLocations("desktop").find(item => item.id === values.location)
    : values.bundle !== undefined
      ? STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.find(item => item.id === values.bundle)
      : WEBTOON_STAGE_SCENES.find(item => item.id === (values.scene ?? "last-bus"));
  assert.ok(scene && /^[a-z-]+$/u.test(scene.id), "촬영할 장면 ID를 확인하세요.");
  const { sources, verified } = await verifyModels(scene);
  const result = await capture(new URL(address).origin, scene, sources);
  const { checkedPairs, overlaps } = result;
  if (overlaps.length) {
    if (values.json) console.log(JSON.stringify({ id: scene.id, written: false, checkedPairs, overlaps }));
    throw new Error(`배역이 겹쳤습니다. 좌상단 기준 픽셀 좌표를 확인하세요.\n${JSON.stringify(overlaps)}`);
  }
  const { images, maxCompositeBytes } = verifyImages(result);
  const tiles = "tiles" in result ? result.tiles : undefined;
  const portraits = "portraits" in result ? result.portraits : undefined;
  if ("portraits" in scene) {
    assert.ok(portraits, "배역 표정별 촬영 검사가 빠졌습니다.");
    assert.deepEqual(portraits.map(({ model, expression }) => [model, expression]),
      scene.actors.flatMap(({ model, expressions }) => expressions.map(({ id }) => [model, id])),
      "표정의 배역이나 순서가 편집기와 다릅니다.");
  } else if ("actors" in scene) {
    assert.ok(tiles, "배역 포즈별 촬영 검사가 빠졌습니다.");
    assert.deepEqual(tiles.map(({ model, poseId }) => [model, poseId]),
      scene.actors.flatMap(({ model }) => scene.poses.map(({ poseId }) => [model, poseId])),
      "포즈의 배역이나 순서가 편집기와 다릅니다.");
  }
  // 전체 배역과 한 명의 교체가 동시에 같은 파일을 수정하지 않게 잠금을 공유한다.
  if (values.write) await publish(portraits ? "expressions" : tiles ? "poses" : scene.id, images);
  if (values.json) {
    console.log(JSON.stringify({
      id: scene.id, written: Boolean(values.write), checkedPairs, overlaps, maxCompositeBytes,
      verified, tiles, portraits, files: images.map(({ report }) => report),
    }));
  } else {
    const checks = portraits ? `표정 ${portraits.length}칸` : tiles ? `전신 ${tiles.length}칸` : `좌우 ${checkedPairs}조합`;
    console.log(`${scene.labelKo} · ${images.length}장 · ${checks} · 최대 ${maxCompositeBytes}바이트 · ${values.write ? "저장" : "검증"} 완료`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "장면을 촬영하지 못했습니다.");
  console.error(`원본 모델과 로컬 Vite, Chromium을 확인한 뒤 다시 실행하세요.\n${usage}`);
  process.exitCode = 1;
});
