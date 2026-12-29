import { loadStudioCc0Catalog, STUDIO_CC0_DELIVERY_ROOT, studioCc0AssetUrl, type StudioCc0Asset } from "../assets/cc0-asset-delivery";
import { isStudioPropModelSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import { STUDIO_BUNDLED_SCENE_PROP_CATALOG } from "../workspace/multi-object-layout";
import { studioRoomObjectFittedHeight } from "../workspace/studio-room-object-size";
import { STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG } from "./studio-bg3d-essential-pose-prop-catalog";
import { STUDIO_BACKPACK } from "./studio-catalog-prop-surface";
import { STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";

const registered = new Map<string, typeof STUDIO_BUNDLED_SCENE_PROP_CATALOG[number]>(
  STUDIO_BUNDLED_SCENE_PROP_CATALOG.map(item => [item.modelUrl, item]),
);
const essential = new Map(STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG.map(item => [item.glbUrl, item]));
const stage = [...STAGE_SEARCH_PROPS, ...STUDIO_STAGE_QUICK_PROP_CATALOG];
type RecordFile = { readonly bytes: number; readonly sha256: string };

// 배포 원장에 검증값이 없는 자체 제작 소품만 기록한다. 이름과 권리는 필수 소품 목록에서 확인한다.
const documentedProps: readonly (readonly [assetUrl: string, bytes: number, sha256: string])[] = [
  ["/assets/3d/refined-v8/bubble_tea.glb", 689108, "4d468c391be01873d76d6c192bdfce03caaac85b8970e260861f6389f8e0074f"],
  ["/assets/3d/refined-v8/ice_cream_cone.glb", 2224876, "34e1d4229c5a3f67c9f8af8fb72eb61a19546a96ce437c9ace0cb59a6f3cea56"],
  ["/assets/3d/refined-v8/fox_mask.glb", 841088, "cba037cce6634866a356c1f523598db716193e9b7fd28893a844120171ef99c4"],
  ["/assets/3d/everyday_book.glb", 294248, "d048a4a04a173f2ef09e2ed28ae467eb2f4acd6511c7ec088a2d8530aa4edb50"],
  [STUDIO_BACKPACK.assetUrl, STUDIO_BACKPACK.byteLength, STUDIO_BACKPACK.sha256],
  ["/assets/3d/medical_stethoscope.glb", 225324, "752f0efd9b2d74adea026a179edc9457099111f32ff179f3ae66c369d3ee5c7b"],
  ["/assets/3d/everyday_glasses.glb", 258224, "15eb4bf2b50780e94c7028d723059e69e77a4571dda3be367357e0681228d76f"],
  ["/assets/3d/everyday_mug.glb", 210756, "6e42a8af4b2b7488a444ad611781c07805c317a46a13a7b1f3841f4c7b21aef6"],
  // 종이등은 최초 제작 커밋 b59d263323b3ecc286c5e62be659cc2d5db36956에서 자체 제작과 CC0 공개를 명시했다.
  ["/assets/3d/paper_lantern.glb", 2487140, "bd6888b6b84496c7f0768ccf0560f80e40bd4d8de5a6cae15562c0a59e95c237"],
  ["/assets/3d/crystal_orb.glb", 206168, "dd1f7998d915c7b9d4ab1f5f20d26c7c2ba4b4fbf0bef50c032cf9abaf208079"],
  ["/assets/3d/magic_staff_crystal.glb", 205260, "840c080614968662c7f9509852dea3eda4c5e0ccf112d21acbb39b547fb05a29"],
  ["/assets/3d/fantasy_magic_wand_staff.glb", 159776, "37d102cf461164d2d9ecd975c2300adc09ea81e479fb24ca50fcd89dd8d8927a"],
  ["/assets/3d/magic_grimoire.glb", 269280, "ef5563dca0f938fd13cb37e55eee87e666147360a41d089ca9f4548843043c29"],
  ["/assets/3d/ancient_rune_shield.glb", 258136, "72069021f850eecda8f95e0f871e2b5404593167a29e7eb317f7fb9429f51d34"],
  ["/assets/3d/medieval_greatsword.glb", 225076, "8753c948addf17f74e4a861f8dac59e32b76ce225a5e0492b519e07a5313faba"],
  ["/assets/3d/medieval_shield.glb", 236600, "df6551a53f0a196079ccff3d22551533104fa2b3d70756a0f877e26fcdf9b89b"],
  ["/assets/3d/cyber_katana.glb", 180308, "6b77de76d9a33010215f37edc0f22a0f848e91667af93282b8ed80aa1c2631f0"],
  ["/assets/3d/cyber_sniper_rifle.glb", 338836, "de4c443652d7326cd24201cb81622faa8cc94c67c7a9337594bda658196fc2ff"],
  ["/assets/3d/scifi_laser_gun.glb", 266780, "121044d6a3fdda5a7673a6ee491f3f830ebc4f9e14ee8092d193ea190c93aab7"],
  ["/assets/3d/hologram_tablet.glb", 211568, "70d9f1f2eaf4e338f196de025112d639785521a1fdf774dc4c6cbb04e6386a52"],
  ["/assets/3d/cyber_helmet_visor.glb", 232108, "8ee41b113475f3f0e0e8a274e701b388757f6de622dca81727ea9d88ae1b4361"],
  ["/assets/3d/cyber_glasses.glb", 190560, "3cf0e365c999aec93df63f5575f13e0e010d5c543ca20fe29ca9381dcfc005de"],
  ["/assets/3d/tactical_helmet.glb", 380976, "0d6c18ac2094615dc5019ea682dcf8e227062fa468269810a447702e08d4513b"],
];

// 디렉터리를 입력값에서 가져와 import하지 않는다. 선택 목록에 있는 경로의 출처만 읽는다.
const studios = [
  ["/studio-assets/blender-hero-v12/", () => import("../../../../public/studio-assets/blender-hero-v12/provenance.json")],
  ["/studio-assets/blender-precision-bg-v14/", () => import("../../../../public/studio-assets/blender-precision-bg-v14/provenance.json")],
  ["/studio-assets/blender-artisan-v15/", () => import("../../../../public/studio-assets/blender-artisan-v15/provenance.json")],
  ["/studio-assets/blender-lumiere-v16/", () => import("../../../../public/studio-assets/blender-lumiere-v16/provenance.json")],
] as const;

function localProp(assetUrl: string, file: RecordFile, furnitureHeightMeters?: number): StudioStageActorCatalogEntry | undefined {
  const asset = essential.get(assetUrl);
  if (!asset || asset.license !== "CC0-1.0") return;
  return {
    id: asset.id, essentialCatalogId: asset.id, kind: "stage-prop", assetUrl,
    labelKo: asset.labelKo, labelEn: asset.labelEn, badgeKo: "소품", badgeEn: "Prop",
    summaryKo: asset.labelKo, summaryEn: asset.labelEn, defaultHeightMeters: null,
    rightsLicenseTier: asset.license, byteLength: file.bytes, sha256: file.sha256,
    ...(asset.previewUrl && { thumbnailUrl: asset.previewUrl }),
    ...(asset.mount && { mount: asset.mount }),
    ...(furnitureHeightMeters !== undefined && { furnitureHeightMeters }),
  };
}

// 취소된 요청을 다른 장면과 공유하지 않는다. 검증을 마친 목록에서도 배치 가능한 모델만 남긴다.
let delivered: readonly StudioCc0Asset[] | undefined;
async function deliveredProps(signal?: AbortSignal) {
  if (delivered) return delivered;
  const assets = await loadStudioCc0Catalog(signal);
  signal?.throwIfAborted();
  delivered = assets.filter(asset => asset.kind === "model" && registered.has(studioCc0AssetUrl(asset.path)));
  return delivered;
}

function deliveryProp(asset: StudioCc0Asset): StudioStageActorCatalogEntry | undefined {
  const assetUrl = studioCc0AssetUrl(asset.path);
  const item = registered.get(assetUrl);
  if (!item || !asset.browserRenderVerified || !asset.visualReviewed || asset.curationStatus !== "selected-after-visual-triage"
    || (asset.provider !== "Kenney" && asset.provider !== "Poly Haven")
    || !asset.path.startsWith(asset.provider === "Kenney" ? "assets/kenney-" : "assets/polyhaven-")
    || !asset.previewPath || item.thumbnailUrl !== studioCc0AssetUrl(asset.previewPath)
    || asset.previewPath !== "previews/" + asset.id + ".png") return;
  const labelEn = asset.name.split(" · ").find(name => !/[가-힣]/u.test(name)) ?? asset.id.split("-").slice(1).join(" ");
  return {
    id: asset.id, kind: "stage-prop", assetUrl, labelKo: item.name, labelEn,
    summaryKo: asset.name, summaryEn: asset.name, badgeKo: asset.provider, badgeEn: asset.provider,
    byteLength: asset.bytes, sha256: asset.sha256, rightsLicenseTier: "CC0-1.0", defaultHeightMeters: null,
    furnitureHeightMeters: studioRoomObjectFittedHeight(assetUrl),
    sourceUrl: asset.sourceUrl, licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", thumbnailUrl: item.thumbnailUrl,
  };
}

/** 배치에 등록된 주소만 받는다. 누락된 소품이 있는 묶음은 호출자가 통째로 보류한다. */
export async function resolveStageLayoutCatalog(
  urls: readonly string[], signal?: AbortSignal,
): Promise<ReadonlyMap<string, StudioStageActorCatalogEntry>> {
  signal?.throwIfAborted();
  const wanted = new Set(urls.filter(url => registered.has(url) && isStudioPropModelSelectable(url)));
  const result = new Map<string, StudioStageActorCatalogEntry>();
  function add(assetUrl: string, entry: StudioStageActorCatalogEntry | undefined) {
    if (!wanted.has(assetUrl)) return;
    const previous = result.get(assetUrl);
    const height = entry?.furnitureHeightMeters ?? entry?.besideCast?.heightMeters;
    if (!entry || entry.assetUrl !== assetUrl || entry.kind !== "stage-prop" || entry.rightsLicenseTier !== "CC0-1.0"
      || !entry.labelKo.trim() || !entry.labelEn.trim() || !Number.isSafeInteger(entry.byteLength) || entry.byteLength < 20
      || (height !== undefined && (!Number.isFinite(height) || height <= 0 || height > 10_000))
      || !/^[0-9a-f]{64}$/u.test(entry.sha256) || !canSelectStudioStageCatalogEntry(entry)
      || (previous && (previous.byteLength !== entry.byteLength || previous.sha256 !== entry.sha256))) {
      wanted.delete(assetUrl);
      result.delete(assetUrl);
      return;
    }
    if (previous) return;
    // 인물 옆에 맞추는 높이는 원본 규격이 아니다. 가져오기 전 카탈로그와 다시 대조한다.
    result.set(assetUrl, entry);
  }
  for (const entry of stage) add(entry.assetUrl, entry);
  for (const [url, bytes, sha256] of documentedProps) {
    if (wanted.has(url)) add(url, localProp(url, { bytes, sha256 }));
  }
  const needs = (prefix: string) => [...wanted].some(url => !result.has(url) && url.startsWith(prefix));
  const jobs: Promise<void>[] = [];
  for (const [prefix, load] of studios) {
    if (!needs(prefix)) continue;
    jobs.push(load().then(({ default: manifest }) => {
      if (manifest.license !== "CC0-1.0" || manifest.units !== "meter") return;
      for (const file of manifest.files) add(prefix + file.file, localProp(prefix + file.file, file));
    }));
  }
  if (needs("/creator-essentials/")) {
    jobs.push(import("../../../../public/creator-essentials/manifest.json").then(({ default: manifest }) => {
      if (manifest.license !== "CC0-1.0") return;
      for (const file of manifest.assets) {
        if (file.kind === "prop-3d" || file.kind === "pose-3d") add(file.url, localProp(file.url, file));
      }
    }));
  }
  if ([...wanted].some(url => !result.has(url) && essential.get(url)?.category === "original-hand-wear-prop-3d")) {
    jobs.push(import("../../../../public/assets/3d/wearable-v5-manifest.json").then(({ default: manifest }) => {
      for (const file of manifest.assets) {
        if (file.license !== "CC0-1.0" || file.units !== "metres") continue;
        const url = "/assets/3d/" + file.file;
        add(url, localProp(url, file, file.bounds[1][1] - file.bounds[0][1]));
      }
    }));
  }
  // 빠른 배치에 이미 있는 같은 파일도 원장을 읽은 뒤에는 충돌 여부를 다시 대조한다.
  if (needs(STUDIO_CC0_DELIVERY_ROOT) || (delivered && [...wanted].some(url => url.startsWith(STUDIO_CC0_DELIVERY_ROOT)))) {
    jobs.push(deliveredProps(signal).then(assets => {
      for (const asset of assets) {
        const url = studioCc0AssetUrl(asset.path);
        if (wanted.has(url)) add(url, deliveryProp(asset));
      }
    }));
  }
  // 한 원장의 일시적인 실패가 다른 원장의 선택까지 막지는 않는다.
  await Promise.allSettled(jobs);
  signal?.throwIfAborted();
  return result;
}
