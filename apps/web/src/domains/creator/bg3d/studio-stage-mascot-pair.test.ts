// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { planStudioBg3dModelImports } from "./studio-bg3d-model-import";
import { STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { importStageActors, prepareStageModelFilesWithVrmSupport, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { planStageMascotPair } from "./studio-stage-mascot-pair";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const fetchAsset: typeof fetch = async (input) =>
  new Response(Uint8Array.from(readFileSync(join(publicDir, new URL(String(input), "https://toonstudio.test").pathname))));
const mochi = STUDIO_STAGE_VRM_WEBTOON_CAST.find(actor => actor.id.endsWith("chibi-mascot"));
if (!mochi) throw new Error("모찌 원본이 필요합니다.");
type Importer = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

describe("웹툰 인물과 모찌 함께 놓기", () => {
  it.each(["desktop", "mobile"] as const)("%s 두 인물을 한 번에 배치하고 변환 순서가 바뀌어도 권리와 AI 표기를 구분한다", async profile => {
    const lead = webtoonStageModel(profile === "desktop" ? "seoyun" : "dojin", profile);
    const request = vi.fn<Importer>().mockResolvedValue(true);
    expect(await importStageActors({ importMarketplaceModelFiles: request }, [{ entry: lead }, { entry: mochi }], fetchAsset)).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    const [raw, , , , placements] = request.mock.calls[0];
    expect(placements?.map(placement => placement.classification)).toEqual(["character", "character"]);
    expect(raw.map(file => file.name)).toEqual([lead.id + ".glb", mochi.id + ".vrm"]);
    const { files, vrmFiles } = await prepareStageModelFilesWithVrmSupport(raw);
    expect(vrmFiles.has(files[1])).toBe(true);
    const { items } = planStudioBg3dModelImports(files);
    const ordered = items[0].primary === files[0] ? [...items].reverse() : items;
    const pair = planStageMascotPair(raw, files, ordered, placements);
    expect(pair?.rights).toMatchObject([
      { licenseName: "CC0-1.0", status: "public-domain", commercialUse: true, attributionRequired: false },
      { licenseName: "paid-api-commercial", status: "licensed", commercialUse: true, attributionRequired: false },
    ]);
    expect(pair?.aiUse(createStudioBg3dCacheTestRecord(lead.id))).toEqual({});
    expect(pair?.aiUse(createStudioBg3dCacheTestRecord(mochi.id, `sha256:${mochi.sha256}`))).toEqual({});
    expect(pair?.aiUse(createStudioBg3dCacheTestRecord("배역", `sha256:${lead.sha256}`)))
      .toEqual({ aiGenerated: "yes", aiTraining: "prohibited" });
    const copies = raw.map(file => new File([file], file.name));
    expect(planStageMascotPair(copies, files, items, placements)).toBeUndefined();
    expect(() => planStageMascotPair([raw[0], copies[1]], files, items, placements)).toThrow("이용 조건");
    expect(() => planStageMascotPair(raw, files, [items[0], items[0]], placements)).toThrow("이용 조건");
    expect(() => planStageMascotPair(raw, files, items)).toThrow("이용 조건");
  });

  it("다른 조합이나 원본을 흉내 낸 항목은 파일 요청 전에 중단한다", async () => {
    const lead = webtoonStageModel("seoyun", "desktop");
    const request = vi.fn<Importer>(), download = vi.fn<typeof fetch>();
    for (const entries of [
      [mochi, lead], [lead, { ...mochi, assetUrl: "/fake.vrm" }], [{ ...lead, id: "fake" }, mochi],
      [webtoonStageModel("classroom", "desktop"), mochi],
    ]) {
      expect(await importStageActors({ importMarketplaceModelFiles: request }, entries.map(entry => ({ entry })), download))
        .toBe(false);
    }
    expect(download).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});
