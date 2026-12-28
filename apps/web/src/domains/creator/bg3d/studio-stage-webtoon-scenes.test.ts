import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBytes } from "gltf-validator";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  STUDIO_BG3D_GLB_MAX_BYTES,
  validateStudioBg3dGlb,
} from "./studio-bg3d-glb-validation";
import { fitStudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "./studio-bg3d-meshopt";
import { STUDIO_STAGE_VERIFIED_PROP_PACK, STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { WORKSHOP_CAST } from "./studio-stage-workshop";
import { stagePoseSheetForHash, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { STAGE_COMPANIONS_BY_MODEL } from "./studio-stage-character-props";
import { STUDIO_STAGE_VISUAL_REVIEW_HOLDS } from "./studio-stage-catalog-review";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import {
  chooseWebtoonStageActor,
  planWebtoonStageScene,
  WEBTOON_STAGE_CAST,
  WEBTOON_STAGE_PROPS,
  WEBTOON_STAGE_SCENES,
  webtoonStageModel,
  webtoonStageIllustration,
  type StudioWebtoonScene,
  type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const read = (url: string) => readFileSync(join(root, url));
const fetchModel: typeof fetch = async input => new Response(new Uint8Array(read(new URL(String(input), "https://toonstudio.test").pathname)));
type ImportModels = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

describe("웹툰 장면의 배경·인물·소품", () => {
  const models = [...WEBTOON_STAGE_CAST, ...WEBTOON_STAGE_PROPS];
  const manifest = JSON.parse(read(WEBTOON_STAGE_FOLDER + "/webtoon-scene-manifest.json").toString("utf8")) as {
    readonly rights: { readonly aiGenerated: boolean; readonly commercialUse: boolean };
    readonly assets: readonly { readonly id: string }[];
  };

  it("세로와 정사각형에서는 배역을 가까이 담고 가로 카드와 배경 전용 카메라는 보존한다", () => {
    const card = 960 / 612;
    for (const scene of WEBTOON_STAGE_SCENES) {
      const { withCast, setOnly, id } = scene;
      expect(withCast.castGuide?.every(Number.isFinite), id).toBe(true);
      expect(setOnly.castGuide).toBeUndefined();
      const { castGuide: _guide, ...original } = withCast;
      expect(fitStudioStageInitialCamera(withCast, card)).toMatchObject(original);
      const angle = new Vector3(...original.position).sub(new Vector3(...original.target));
      for (const [aspect, output] of [[16 / 9, 9 / 16], [1, 4 / 5], [375 / 812, 9 / 16], [1, 1], [375 / 812, null]] as const) {
        const view = fitStudioStageInitialCamera(withCast, aspect, output);
        if (!view) throw new Error(id);
        const camera = new PerspectiveCamera(view.fovDegrees, aspect, 0.01, 100);
        camera.zoom = view.zoom ?? 1;
        camera.position.fromArray(view.position);
        camera.lookAt(...view.target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        const axis = camera.position.clone().sub(new Vector3(...view.target));
        expect(axis.angleTo(angle), id).toBeLessThan(1e-6);
        expect(axis.length(), id).toBeLessThan(angle.length() * card / (output ?? aspect));
        for (const member of scene.members) {
          if (!member.poseId) continue;
          for (const height of [0, 1.52]) {
            const point = new Vector3(...member.positionOffset);
            point.y += height;
            point.project(camera);
            const ratio = output ?? aspect;
            expect(Math.abs(point.x) * Math.max(1, aspect / ratio), id).toBeLessThan(0.95);
            expect(Math.abs(point.y) * Math.max(1, ratio / aspect), id).toBeLessThan(0.95);
          }
        }
      }
    }
  });

  it.each(["before-sunrise", "train-door", "window-call"])("%s 배경 단독도 세로로 촬영할 때 바닥 끝을 넘지 않는다", id => {
    const set = WEBTOON_STAGE_SCENES.find(scene => scene.id === id)?.setOnly;
    if (!set) throw new Error(id);
    const eye = new Vector3(...set.position), center = new Vector3(...set.target);
    for (const output of [null, 9 / 16, 4 / 5, 1]) {
      const view = fitStudioStageInitialCamera(set, 375 / 812, output);
      if (!view) throw new Error(id);
      expect(view.target).toEqual(set.target);
      expect(new Vector3(...view.position).distanceTo(center) / eye.distanceTo(center)).toBeCloseTo(1.3);
      expect(view.zoom).toBeCloseTo(output ? 375 / 812 / output : 1);
    }
    expect(fitStudioStageInitialCamera(set, 960 / 612)?.position).toEqual(set.position);
  });

  it("벚꽃길에서 배역을 빼거나 바꿔도 두 동물의 발과 머리가 세로·가로 컷 안에 남는다", () => {
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "river-friends");
    if (!scene) throw new Error("벚꽃길 산책 장면이 없습니다.");
    const members = scene.members.filter(member => member.model === "ribbon-cat" || member.model === "scarf-corgi");
    expect(members).toHaveLength(2);
    expect(scene.members.slice(1).every(member => member.positionOffset[1] === 0.04)).toBe(true);
    for (const setup of [scene.withCast, scene.setOnly]) {
      for (const [aspect, output] of [[375 / 812, 9 / 16], [1, 4 / 5], [16 / 9, 16 / 9], [1, 1]] as const) {
        const view = fitStudioStageInitialCamera(setup, aspect, output);
        if (!view) throw new Error("산책로 구도 누락");
        const camera = new PerspectiveCamera(view.fovDegrees, aspect, 0.01, 100);
        camera.zoom = view.zoom ?? 1;
        camera.position.fromArray(view.position);
        camera.lookAt(...view.target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        for (const { model, positionOffset: [x, y, z] } of members) {
          if (model !== "ribbon-cat" && model !== "scarf-corgi") throw new Error(model);
          const { radiusMeters: radius, furnitureHeightMeters: height } = STAGE_COMPANIONS_BY_MODEL[model];
          for (const dx of [-radius, radius]) for (const dy of [0, height]) for (const dz of [-radius, radius]) {
            const point = new Vector3(x + dx, y + dy, z + dz).project(camera);
            expect(Math.abs(point.x) * Math.max(1, aspect / output), model).toBeLessThan(0.98);
            expect(Math.abs(point.y) * Math.max(1, output / aspect), model).toBeLessThan(0.98);
          }
        }
      }
    }
  });

  it("선택 카드에 실제 모델로 만든 미리보기와 출처가 모두 있다", () => {
    expect(WEBTOON_STAGE_SCENES).toHaveLength(28);
    expect(WEBTOON_STAGE_CAST).toHaveLength(22);
    expect(WEBTOON_STAGE_PROPS).toHaveLength(28);
    expect(new Set(models).size).toBe(models.length);
    expect(manifest.rights).toMatchObject({ aiGenerated: true, commercialUse: true, thirdPartyRedistribution: false });
    const companions = Object.values(STAGE_COMPANIONS_BY_MODEL);
    expect(manifest.assets.map(item => item.id).sort()).toEqual([
      ...models.map(model => "webtoon-" + model), ...companions.map(entry => entry.id),
    ].sort());
    for (const entry of companions) {
      expect(manifest.assets.find(item => item.id === entry.id)).toMatchObject({
        thumbnail: "catalog/" + entry.id + ".webp",
        desktop: { file: entry.assetUrl, score: 100 },
        mobile: { file: entry.assetUrl, score: 100 },
      });
    }
    const ids = [
      ...models,
      ...WEBTOON_STAGE_SCENES.flatMap(scene => [scene.id, scene.id + "-set"]),
      ...[...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_VERIFIED_PROP_PACK].map(item => "catalog/" + item.id),
    ];
    for (const id of ids) {
      const image = read(WEBTOON_STAGE_FOLDER + "/" + id + ".webp");
      expect(image.toString("ascii", 8, 12)).toBe("WEBP");
      expect(image.byteLength).toBeGreaterThan(1024);
    }
  });

  it("배역별 빠른 포즈는 두 프로필을 같은 인물로 연결하고 투명한 8칸 그림 하나만 쓴다", () => {
    for (const actor of WEBTOON_STAGE_CAST) {
      for (const profile of ["desktop", "mobile"] as const) {
        const hash = "sha256:" + webtoonStageModel(actor, profile).sha256;
        expect(stageWebtoonActorForHash(hash)).toBe(actor);
        expect(stagePoseSheetForHash(hash)).toBe(`${WEBTOON_STAGE_FOLDER}/poses/${actor}.webp`);
      }
    }
    for (const { id, sha256 } of WORKSHOP_CAST) {
      expect(stagePoseSheetForHash("sha256:" + sha256)).toBe(`${WEBTOON_STAGE_FOLDER}/poses/${id}.webp`);
      expect(stagePoseSheetForHash(id)).toBeUndefined();
    }
    for (const actor of [...WEBTOON_STAGE_CAST, ...WORKSHOP_CAST.map(entry => entry.id)]) {
      const bytes = read(`${WEBTOON_STAGE_FOLDER}/poses/${actor}.webp`);
      expect(bytes.toString("ascii", 8, 16)).toBe("WEBPVP8X");
      expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
      expect(bytes[20] & 0x10).toBe(0x10);
      expect(bytes.readUIntLE(24, 3) + 1).toBe(120 * 8);
      expect(bytes.readUIntLE(27, 3) + 1).toBe(162);
      expect(bytes.length).toBeLessThanOrEqual(56 * 1024);
    }
  });

  it("배역의 얼굴 표정은 사용할 수 있는 3~4개만 한 파일에 담는다", () => {
    let total = 0;
    for (const actor of WEBTOON_STAGE_CAST) {
      const count = ["kyohan-ink", "hyeon", "taekyung", "minjun"].includes(actor) ? 3 : 4;
      const image = read(`${WEBTOON_STAGE_FOLDER}/expressions/${actor}.webp`);
      expect(image.toString("ascii", 8, 16)).toBe("WEBPVP8 ");
      expect(image.readUInt32LE(4) + 8).toBe(image.byteLength);
      expect(image.readUInt16LE(26) & 0x3fff).toBe(160 * count);
      expect(image.readUInt16LE(28) & 0x3fff).toBe(160);
      expect(image.byteLength).toBeLessThanOrEqual(36 * 1024);
      total += count;
    }
    expect(total).toBe(84);
  });

  it("각 장면마다 출연 인물 유무에 맞는 큰 미리보기를 한 장에 96KiB 안으로 제공한다", () => {
    for (const { id } of WEBTOON_STAGE_SCENES) {
      for (const suffix of ["", "-set"]) {
        const shot = read(WEBTOON_STAGE_FOLDER + "/previews/" + id + suffix + ".webp");
        expect(shot.toString("ascii", 8, 16)).toBe("WEBPVP8 ");
        expect(shot.readUInt16LE(26) & 0x3fff).toBe(960);
        expect(shot.readUInt16LE(28) & 0x3fff).toBe(612);
        expect(shot.byteLength).toBeLessThanOrEqual(96 * 1024);
      }
    }
  });

  it("각 자리의 배역마다 같은 카메라로 찍은 투명 그림을 쓰고 한 장면은 160KiB 안에서 조합한다", () => {
    const scenes = new Set<string>();
    for (const scene of WEBTOON_STAGE_SCENES) {
      const count = scene.members.filter(member => member.poseId).length;
      const placements = new Set<string>();
      for (const actor of WEBTOON_STAGE_CAST) {
        const cast = chooseWebtoonStageActor(null, 0, actor);
        const { thumbnail, layers } = webtoonStageIllustration(scene.id, true, cast, count);
        expect(layers).toHaveLength(count);
        const set = read(thumbnail);
        scenes.add(thumbnail);
        expect(set.toString("ascii", 8, 16)).toBe("WEBPVP8 ");
        expect([set.readUInt16LE(26), set.readUInt16LE(28)]).toEqual([960, 612]);
        let bytes = set.byteLength;
        for (const url of layers ?? []) {
          placements.add(url);
          const layer = read(url);
          expect(layer.toString("ascii", 8, 16)).toBe("WEBPVP8X");
          expect(layer[20] & 0x10).toBe(0x10);
          expect([layer.readUIntLE(24, 3) + 1, layer.readUIntLE(27, 3) + 1]).toEqual([960, 612]);
          expect(layer.byteLength).toBeGreaterThan(1024);
          bytes += layer.byteLength;
        }
        expect(bytes).toBeLessThanOrEqual(160 * 1024);
      }
      expect(placements.size).toBe(count * WEBTOON_STAGE_CAST.length);
    }
    expect(scenes.size).toBe(WEBTOON_STAGE_SCENES.length);
  });

  it("처음 고른 자리를 유지하고 반대쪽에 같은 추천 조합의 인물을 채운다", () => {
    for (const actor of WEBTOON_STAGE_CAST) {
      const [left, right] = chooseWebtoonStageActor(null, 0, actor);
      expect(left).toBe(actor);
      expect(right).not.toBe(actor);
      expect(chooseWebtoonStageActor(null, 1, actor)).toEqual([right, left]);
      expect(chooseWebtoonStageActor(null, 1, right)).toEqual([left, right]);
      expect(chooseWebtoonStageActor([left, right], 1, left)).toEqual([left, right]);
    }
  });

  it("카메라가 뒤에서 바라볼 때도 화면 기준으로 배역을 정하고 같은 인물 두 명은 거른다", () => {
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "last-bus");
    if (!scene) throw new Error("막차 장면이 필요합니다.");
    const reverse: StudioWebtoonScene = {
      ...scene, withCast: { ...scene.withCast, position: [0, 1.5, -6], target: [0, 1.2, 0] },
    };
    const cast = ["eunha", "hajun"] as const;
    const names = (shot: StudioWebtoonScene) => planWebtoonStageScene(shot, "desktop", true, cast)
      .filter(item => item.poseId).map(item => item.entry.labelKo);
    expect(names(scene)).toEqual(["하준", "은하"]);
    expect(names(reverse)).toEqual(["은하", "하준"]);
    expect(planWebtoonStageScene(scene, "desktop", true, ["eunha", "eunha"]))
      .toEqual(planWebtoonStageScene(scene, "desktop", true));
  });

  for (const profile of ["desktop", "mobile"] as const) {
    const footprints = new Map(WEBTOON_STAGE_SCENES.flatMap(scene =>
      planWebtoonStageScene(scene, profile, true).map(item => [item.entry.id, item.footprintMeters] as const)));

    it.each(WEBTOON_STAGE_SCENES)(profile + "에서 $labelKo 배역을 바꿔도 자리·구도·포즈·배경은 보존한다", scene => {
      const original = planWebtoonStageScene(scene, profile, true);
      const seats = original.filter(item => item.entry.kind === "rigged-character")
        .sort((a, b) => a.positionOffset[0] - b.positionOffset[0]);
      expect([1, 2]).toContain(seats.length);
      const set = planWebtoonStageScene(scene, profile, false);
      expect(planWebtoonStageScene(scene, profile, false, ["eunha", "hajun"])).toEqual(set);
      for (const left of WEBTOON_STAGE_CAST) {
        for (const right of WEBTOON_STAGE_CAST) {
          if (left === right) continue;
          const cast: WebtoonStageCast = [left, right];
          const plan = planWebtoonStageScene(scene, profile, true, cast);
          expect(plan).toHaveLength(original.length);
          for (const [index, item] of original.entries()) {
            const actor = cast[seats.indexOf(item)];
            if (!actor) {
              expect(plan[index]).toEqual(item);
              continue;
            }
            const entry = webtoonStageModel(actor, profile);
            expect(plan[index]).toEqual({ ...item, entry, footprintMeters: footprints.get(entry.id) });
          }
        }
      }
      expect(planWebtoonStageScene(scene, profile, true)).toEqual(original);
    });

    it.each([...models, "classroom", "courtyard", "ribbon-cat", "scarf-corgi"] as const)(profile + "의 %s 원본이 편집기 GLB 검사와 일치한다", async model => {
      const entry = webtoonStageModel(model, profile);
      const bytes = new Uint8Array(read(entry.assetUrl));
      const result = await validateStudioBg3dGlb(bytes, {
        declared: { byteSize: entry.byteLength, mimeType: "model/gltf-binary", sha256: "sha256:" + entry.sha256 },
        budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
        cumulative: { usedBytes: 0, maximumBytes: STUDIO_BG3D_GLB_MAX_BYTES },
        supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
        profile,
      });
      if (!result.ok) throw new Error(model + " GLB 검사 실패 " + result.code);
      expect(result.verifiedSha256).toBe("sha256:" + entry.sha256);
      expect(result.metrics.triangles).toBe(entry.triangles);
      if (entry.id.startsWith("webtoon-")) {
        // 압축 해제에 성공해도 정수 법선의 확장 선언이 없으면 표준 뷰어에서 거절할 수 있다.
        const { issues } = await validateBytes(bytes);
        expect(issues.numErrors).toBe(0);
        expect(issues.numWarnings).toBe(0);
        const asset = manifest.assets.find(record => record.id === entry.id);
        expect(asset).toMatchObject({
          [profile]: { triangles: entry.triangles, byteLength: entry.byteLength, sha256: entry.sha256, profile: profile + "-hero" },
        });
      }
    });

    it.each(WEBTOON_STAGE_SCENES)(profile + "에서 $labelKo 신규 배치 정책을 지키고 허용된 장면 전체를 한 번에 불러온다", async scene => {
      const add = vi.fn<ImportModels>().mockResolvedValue(true);
      const plan = planWebtoonStageScene(scene, profile, true);
      if (scene.id === "rose-hall") {
        const fetchAsset = vi.fn<typeof fetch>();
        for (const members of [plan, planWebtoonStageScene(scene, profile, false)]) {
          expect(members.some(({ entry }) => entry.id === "webtoon-orangerie")).toBe(true);
          const held = STUDIO_STAGE_VISUAL_REVIEW_HOLDS[profile === "desktop" ? 0 : 1];
          const blocked = members.map(item => item.entry.id === held.id
            ? { ...item, entry: { ...item.entry, sha256: held.sha256 } } : item);
          expect(await importStageActors({ importMarketplaceModelFiles: add }, blocked, fetchAsset)).toBe(false);
        }
        expect(fetchAsset).not.toHaveBeenCalled();
        expect(add).not.toHaveBeenCalled();
      }
      expect(await importStageActors({ importMarketplaceModelFiles: add }, plan, fetchModel)).toBe(true);
      expect(add).toHaveBeenCalledTimes(1);
      const [files, rights, , , placements] = add.mock.calls[0]!;
      expect(files.map(file => file.size)).toEqual(plan.map(item => item.entry.byteLength));
      expect(rights).toMatchObject({ status: "licensed", commercialUse: true, aiGenerated: "yes", aiTraining: "prohibited" });
      expect(placements).toHaveLength(plan.length);
      for (const [i, item] of plan.entries()) {
        expect(placements?.[i]).toMatchObject({
          classification: item.poseId ? "character" : "prop", position: item.positionOffset,
          rotationYRadians: item.rotationYRadians, label: item.entry.labelKo,
          ...(item.poseId ? { poseId: item.poseId, relaxedPose: true } : {}),
        });
      }
      const set = planWebtoonStageScene(scene, profile, false);
      expect(set.length).toBeGreaterThan(0);
      const background = plan.filter(model => model.entry.kind === "stage-prop");
      expect(set).toEqual(background.map((model, index) =>
        index === 0 ? { ...model, initialCamera: { ...scene.setOnly, atmosphere: scene.atmosphere, scenery: scene.scenery } } : model));
      for (const [items, camera] of [[plan, scene.withCast], [set, scene.setOnly]] as const) {
        expect(items.filter(item => item.initialCamera)).toHaveLength(1);
        expect(items[0]?.initialCamera).toEqual({ ...camera, atmosphere: scene.atmosphere, scenery: scene.scenery });
        expect(items.every(item => item.footprintMeters.every(dimension => dimension > 0))).toBe(true);
        expect(camera.position[2]).toBeGreaterThan(camera.target[2]);
        expect(camera.fovDegrees).toBeGreaterThanOrEqual(25);
        expect(camera.fovDegrees).toBeLessThanOrEqual(55);
      }
    });
  }

  it("한 파일만 원본과 달라도 일부 인물을 먼저 남기지 않는다", async () => {
    const add = vi.fn<ImportModels>().mockResolvedValue(true);
    const plan = planWebtoonStageScene(WEBTOON_STAGE_SCENES[0]!, "mobile", true);
    const broken: typeof fetch = async input => {
      const pathname = new URL(String(input), "https://toonstudio.test").pathname;
      const bytes = new Uint8Array(read(pathname));
      if (pathname === plan.at(-1)?.entry.assetUrl) bytes[bytes.length - 1] ^= 1;
      return new Response(bytes);
    };
    expect(await importStageActors({ importMarketplaceModelFiles: add }, plan, broken)).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });
});
