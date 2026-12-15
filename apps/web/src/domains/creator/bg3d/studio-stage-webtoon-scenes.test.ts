import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBytes } from "gltf-validator";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  STUDIO_BG3D_GLB_MAX_BYTES,
  validateStudioBg3dGlb,
} from "./studio-bg3d-glb-validation";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "./studio-bg3d-meshopt";
import { STUDIO_STAGE_MESHY_PROP_PACK, STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import {
  chooseWebtoonStageActor,
  planWebtoonStageScene,
  WEBTOON_STAGE_CAST,
  WEBTOON_STAGE_FOLDER,
  WEBTOON_STAGE_PROPS,
  WEBTOON_STAGE_SCENES,
  webtoonStageModel,
  webtoonStageIllustration,
  type StudioWebtoonScene,
  type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const read = (url: string) => readFileSync(join(root, url));
const fetchModel: typeof fetch = async input => new Response(new Uint8Array(read(String(input))));
type ImportModels = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

describe("웹툰 장면의 배경·인물·소품", () => {
  const models = [...WEBTOON_STAGE_CAST, ...WEBTOON_STAGE_PROPS];
  const manifest = JSON.parse(read(WEBTOON_STAGE_FOLDER + "/webtoon-scene-manifest.json").toString("utf8")) as {
    readonly rights: { readonly aiGenerated: boolean; readonly commercialUse: boolean };
    readonly assets: readonly { readonly id: string }[];
  };

  it("선택 카드에 실제 모델로 만든 미리보기와 출처가 모두 있다", () => {
    expect(WEBTOON_STAGE_SCENES).toHaveLength(27);
    expect(WEBTOON_STAGE_CAST).toHaveLength(22);
    expect(WEBTOON_STAGE_PROPS).toHaveLength(28);
    expect(new Set(models).size).toBe(models.length);
    expect(manifest.rights).toMatchObject({ aiGenerated: true, commercialUse: true, thirdPartyRedistribution: false });
    expect(manifest.assets.map(item => item.id).sort()).toEqual(models.map(model => "webtoon-" + model).sort());
    const ids = [
      ...models,
      ...WEBTOON_STAGE_SCENES.flatMap(scene => [scene.id, scene.id + "-set"]),
      ...[...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_MESHY_PROP_PACK].map(item => "catalog/" + item.id),
    ];
    for (const id of ids) {
      const image = read(WEBTOON_STAGE_FOLDER + "/" + id + ".webp");
      expect(image.toString("ascii", 8, 12)).toBe("WEBP");
      expect(image.byteLength).toBeGreaterThan(1024);
    }
  });

  it("27개 장면마다 출연 인물 유무에 맞는 큰 미리보기를 한 장에 96KiB 안으로 제공한다", () => {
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

    it.each([...models, "classroom", "courtyard"] as const)(profile + "의 %s 원본이 편집기 GLB 검사와 일치한다", async model => {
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
          expect(await importStageActors({ importMarketplaceModelFiles: add }, members, fetchAsset)).toBe(false);
        }
        expect(fetchAsset).not.toHaveBeenCalled();
        expect(add).not.toHaveBeenCalled();
        return;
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
      const bytes = new Uint8Array(read(String(input)));
      if (String(input) === plan.at(-1)?.entry.assetUrl) bytes[bytes.length - 1] ^= 1;
      return new Response(bytes);
    };
    expect(await importStageActors({ importMarketplaceModelFiles: add }, plan, broken)).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });
});
