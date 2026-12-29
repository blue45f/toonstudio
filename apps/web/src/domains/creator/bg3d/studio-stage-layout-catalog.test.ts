import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseStudioCc0Catalog, STUDIO_CC0_DELIVERY_ROOT, studioCc0AssetUrl } from "../assets/cc0-asset-delivery";
import {
  STUDIO_BUNDLED_SCENE_PROP_CATALOG, STUDIO_ROOM_LAYOUT_PRESETS, STUDIO_SCENE_PROP_LAYOUT_PRESETS,
} from "../workspace/multi-object-layout";
import { studioRoomObjectFittedHeight, studioRoomObjectSize } from "../workspace/studio-room-object-size";
import { STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG } from "./studio-bg3d-essential-pose-prop-catalog";

const publicDir = join(import.meta.dirname, "../../../../public");
const registered = STUDIO_BUNDLED_SCENE_PROP_CATALOG.map(item => item.modelUrl);
const urlsInCatalog = new Set<string>(registered);
const sets = [...STUDIO_ROOM_LAYOUT_PRESETS, ...STUDIO_SCENE_PROP_LAYOUT_PRESETS];
const desk = "/assets/3d/refined-v8/desk.glb", chair = "/assets/3d/refined-v8/chair.glb";
const cc0 = parseStudioCc0Catalog(JSON.parse(readFileSync(join(publicDir, STUDIO_CC0_DELIVERY_ROOT, "manifest.json"), "utf8")));
const byDeliveryUrl = new Map(cc0.filter(item => item.kind === "model").map(item => [studioCc0AssetUrl(item.path), item]));

// 실제 파일 목록으로 검증하고 네트워크는 사용하지 않는다. 모듈마다 성공한 원장의 보관 범위가 다르다.
async function catalog() {
  vi.resetModules();
  const delivery = await import("../assets/cc0-asset-delivery");
  const load = vi.spyOn(delivery, "loadStudioCc0Catalog").mockResolvedValue(cc0);
  const { resolveStageLayoutCatalog: resolve } = await import("./studio-stage-layout-catalog");
  return { resolve, load };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("장면 배치 소품 원본 확인", () => {
  it("교실의 반복 소품은 원본과 착석용 높이를 구분하고 외부 소재 목록은 읽지 않는다", async () => {
    const { resolve, load } = await catalog();
    const room = sets.find(item => item.id === "classroom");
    if (!room) throw new Error("교실 프리셋이 필요해요.");
    const urls = room.objects.map(item => item.modelUrl);
    const props = await resolve(urls);
    expect(props.size).toBe(new Set(urls).size);
    expect(props.size).toBeLessThan(urls.length);
    for (const url of [desk, chair]) {
      const item = props.get(url);
      expect(item?.besideCast?.heightMeters).toBeGreaterThan(0);
      expect(item?.furnitureHeightMeters).toBeUndefined();
      expect(item).toMatchObject({ assetUrl: url, kind: "stage-prop", rightsLicenseTier: "CC0-1.0", defaultHeightMeters: null });
    }
    expect(load).not.toHaveBeenCalled();
  });

  it("모델 보류와 경로 변형을 걸러 내고 선반에 없는 다른 정식 소품도 추가하지 않는다", async () => {
    const { resolve, load } = await catalog();
    const props = await resolve(["/assets/3d/potted_monstera.glb", "/assets/3d/ramen_bowl.glb",
      "/assets/3d/desk.glb", desk + "?alias", "https://example.invalid" + desk, desk.replace("desk", "../desk"),
      STUDIO_CC0_DELIVERY_ROOT + "assets/polyhaven-missing/chair.glb"]);
    expect(props.size).toBe(0);
    const review = await import("./studio-stage-catalog-review");
    vi.spyOn(review, "canSelectStudioStageCatalogEntry").mockReturnValue(false);
    expect((await resolve([desk])).size).toBe(0);
    expect(load).not.toHaveBeenCalled();
  });

  it("자체 제작 소품 23개는 필수 소품의 이름과 권리를 따르고 각 제작 묶음의 CC0 기록과 일치한다", async () => {
    const { resolve, load } = await catalog();
    const originals = [
      "everyday_book", "everyday_backpack", "medical_stethoscope", "everyday_glasses", "everyday_mug",
      "crystal_orb", "magic_staff_crystal", "fantasy_magic_wand_staff", "magic_grimoire", "ancient_rune_shield",
      "medieval_greatsword", "medieval_shield", "cyber_katana", "cyber_sniper_rifle", "scifi_laser_gun",
      "hologram_tablet", "cyber_helmet_visor", "cyber_glasses", "tactical_helmet",
    ];
    const refined = ["bubble_tea", "ice_cream_cone", "fox_mask"];
    const urls = [...originals, "paper_lantern", ...refined.map(name => "refined-v8/" + name)]
      .map(name => "/assets/3d/" + name + ".glb");
    const props = await resolve(urls);
    expect(load).not.toHaveBeenCalled();
    expect(props.size).toBe(23);
    for (const url of urls) {
      const source = STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG.find(item => item.glbUrl === url);
      expect(source?.license, url).toBe("CC0-1.0");
      expect(props.get(url)).toMatchObject({
        id: source?.id, essentialCatalogId: source?.id, labelKo: source?.labelKo, labelEn: source?.labelEn,
        rightsLicenseTier: source?.license,
      });
    }
    const folder = join(publicDir, "assets/3d");
    const licenses = readFileSync(join(folder, "LICENSES.md"), "utf8").split("\n");
    for (const name of originals) {
      expect(licenses.find(line => line.includes("`" + name + ".glb`")), name).toContain("CC0 1.0");
    }
    const editions = readFileSync(join(folder, "refined-v8/LICENSES.md"), "utf8");
    expect(editions).toContain("CC0 1.0");
    for (const name of refined) {
      expect(editions).toContain("`" + name + ".glb`");
      const bytes = readFileSync(join(folder, "refined-v8", name + ".glb"));
      const gltf = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
      expect(gltf.nodes).toContainEqual(expect.objectContaining({
        extras: expect.objectContaining({ asset_id: name, asset_license: "CC0-1.0" }),
      }));
    }
  });

  it("프리셋에 쓰는 주소와 두 공급사의 모델을 맞추고 조회 이후에도 검증값과 이름을 유지한다", async () => {
    const { resolve, load } = await catalog();
    const props = await resolve(registered);
    expect(registered).toHaveLength(290);
    expect(props.size).toBe(288);
    // 배치 전에 읽는 치수만으로는 검수 보류 소품을 다시 허용하지 않는다.
    for (const url of registered) {
      const size = studioRoomObjectSize(url);
      expect(size?.length, url).toBe(3);
      expect(size?.every(meters => Number.isFinite(meters) && meters > 0), url).toBe(true);
    }
    expect(studioRoomObjectSize(desk)).toEqual([1.2, 0.754, 0.6]);
    expect(studioRoomObjectSize(desk + "?copy")).toBeUndefined();
    const fitted = registered.filter(url => studioRoomObjectFittedHeight(url) !== undefined);
    expect(fitted).toHaveLength(11);
    for (const url of fitted) {
      expect(props.get(url)?.furnitureHeightMeters, url).toBe(studioRoomObjectSize(url)?.[1]);
    }
    const shelves = studioCc0AssetUrl("assets/polyhaven-steel-frame-shelves-01/steel_frame_shelves_01.glb");
    expect(studioRoomObjectSize(shelves)).toEqual([1.097, 2.14, 0.502]);
    expect(props.get(shelves)?.furnitureHeightMeters).toBe(2.14);
    expect(registered.filter(url => !props.has(url)).sort()).toEqual(["/assets/3d/potted_monstera.glb", "/assets/3d/ramen_bowl.glb"]);
    expect(sets).toHaveLength(18);
    for (const set of sets) expect(set.objects.filter(item => !props.has(item.modelUrl)), set.id).toEqual([]);
    for (const [url, item] of props) {
      expect(item.assetUrl).toBe(url);
      expect(item.kind).toBe("stage-prop");
      expect(item.rightsLicenseTier).toBe("CC0-1.0");
      expect(item.labelKo.trim()).not.toBe("");
      expect(item.labelEn.trim()).not.toBe("");
      if (url.startsWith(STUDIO_CC0_DELIVERY_ROOT)) continue;
      const bytes = readFileSync(join(publicDir, url));
      expect(bytes.length, url).toBe(item.byteLength);
      expect(createHash("sha256").update(bytes).digest("hex"), url).toBe(item.sha256);
    }
    const external = registered.filter(url => url.startsWith(STUDIO_CC0_DELIVERY_ROOT));
    const again = await resolve(external);
    expect(again.size).toBe(186);
    expect(load).toHaveBeenCalledOnce();
    for (const url of external) {
      const asset = byDeliveryUrl.get(url);
      expect(again.get(url)).toMatchObject({ byteLength: asset?.bytes, sha256: asset?.sha256, labelKo: props.get(url)?.labelKo });
    }
  });

  it("취소되거나 실패한 조회를 재사용하지 않고 경로·검증값·검수 상태가 맞지 않는 항목만 제외한다", async () => {
    const { resolve, load } = await catalog();
    const targets = cc0.filter(item => urlsInCatalog.has(studioCc0AssetUrl(item.path))
      && !item.id.includes("outdoor-table-chair-set")).slice(0, 4);
    const urls = targets.map(item => studioCc0AssetUrl(item.path));
    const cancel = new AbortController();
    load.mockImplementationOnce(async signal => {
      expect(signal).toBe(cancel.signal);
      cancel.abort();
      return cc0;
    });
    await expect(resolve(urls, cancel.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(resolve([desk], cancel.signal)).rejects.toMatchObject({ name: "AbortError" });
    load.mockRejectedValueOnce(new Error("소재 목록을 읽을 수 없습니다."));
    expect([...(await resolve([desk, ...urls])).keys()]).toEqual([desk]);
    load.mockResolvedValueOnce([targets[0], { ...targets[0], sha256: "f".repeat(64) },
      { ...targets[1], previewPath: "previews/not-registered.png" }, { ...targets[2], curationStatus: "hold-new-selection" }, targets[3]]);
    expect([...(await resolve(urls)).keys()]).toEqual([urls[3]]);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
