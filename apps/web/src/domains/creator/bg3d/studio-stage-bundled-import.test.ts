import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import { POTTERY_MENTOR, POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { stagePotteryWheel } from "./studio-bg3d-pottery-wheel";
import { bundledStageRecord, planBundledStageRecords } from "./studio-stage-bundled-records";
import { fetchStageActorEntryAsFile, importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { WORKSHOP_CAST } from "./studio-stage-workshop";

const loadRecord = vi.hoisted(() => vi.fn());
vi.mock("./studio-bg3d-model-library-loader", () => ({ getStoredBg3dModelV12: loadRecord }));

const { id, title, byteSize, sha256, provenance } = POTTERY_WHEEL;
const rights = {
  status: "licensed", commercialUse: true, attributionRequired: true,
  attribution: provenance.attribution, licenseName: provenance.license,
} as const;
const plan = (files: readonly File[]) => files.map(primary => ({ primary, primaryPath: primary.name, format: "glb" as const }));

describe("배포 소품과 사용자 파일의 가져오기 경계", () => {
  it("검증된 단일 소품에만 원본을 연결하고 이름과 내용이 같은 업로드도 따로 다룬다", async () => {
    const url = new URL("../../../../public" + stagePotteryWheel.assetUrl, import.meta.url);
    const bytes = new Uint8Array(await readFile(url));
    const record = { id, name: title, byteSize, contentHash: sha256, rights, mime: "model/gltf-binary", blob: new Blob([bytes]) };
    loadRecord.mockResolvedValueOnce(record);
    const request = vi.fn<typeof fetch>();
    const file = await fetchStageActorEntryAsFile(stagePotteryWheel, request);
    expect(loadRecord).toHaveBeenCalledWith(id, expect.objectContaining({ executionBackend: "worker" }));
    expect(request).not.toHaveBeenCalled();
    expect(file.size).toBe(byteSize);
    expect(bundledStageRecord([file])).toBe(record);

    const upload = new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
    expect(bundledStageRecord([upload])).toBeUndefined();
    expect(bundledStageRecord([file, upload])).toBeUndefined();
    expect(bundledStageRecord([file, file])).toBeUndefined();
    expect(planBundledStageRecords([file], plan([file]), rights, [{}])).toEqual([record]);
    expect(planBundledStageRecords([upload], plan([upload]), {})).toBeUndefined();
    expect(() => planBundledStageRecords([upload], plan([upload]), rights, [{}])).toThrow();
    expect(() => planBundledStageRecords([file], plan([file]), rights, [{ source: "user-file" }])).toThrow();
  });

  it("서로 다른 출처의 인물과 물레를 한 번에 넘기고 정렬된 배치 계획에도 각 원본을 연결한다", async () => {
    const mentor = WORKSHOP_CAST[0];
    expect(mentor.id).toBe(POTTERY_MENTOR.id);
    const entries = [stagePotteryWheel, mentor];
    const originals = await Promise.all(entries.map(async entry => {
      const bytes = await readFile(new URL("../../../../public" + entry.assetUrl, import.meta.url));
      return {
        id: entry.id, name: entry.labelEn, byteSize: entry.byteLength, contentHash: "sha256:" + entry.sha256,
        rights: { ...rights, attribution: entry.attribution }, mime: "model/gltf-binary", blob: new Blob([Uint8Array.from(bytes)]),
      };
    }));
    loadRecord.mockResolvedValueOnce(originals[0]).mockResolvedValueOnce(originals[1]);
    const add = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const request = vi.fn<typeof fetch>();
    expect(await importStageActors({ importMarketplaceModelFiles: add }, [
      { entry: stagePotteryWheel, positionOffset: [1, 0, 0] }, { entry: mentor, positionOffset: [-1, 0, 0] },
    ], request)).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledOnce();
    const [files, common, , , placements] = add.mock.calls[0];
    expect(common).toMatchObject({ licenseName: "CC BY 4.0", attributionRequired: true, aiGenerated: "yes" });
    expect(common).not.toHaveProperty("attribution");
    expect(placements?.map(item => item.position)).toEqual([[1, 0, 0], [-1, 0, 0]]);
    const sorted = plan(files).reverse();
    const records = planBundledStageRecords(files, sorted, common!, placements);
    expect(records?.[0]).toBe(originals[1]);
    expect(records?.[1]).toBe(originals[0]);
    expect(() => planBundledStageRecords(files, [sorted[0], sorted[0]], common!, placements)).toThrow();
    expect(() => planBundledStageRecords(files, sorted, rights, placements)).toThrow();

    const copy = new File([files[1]], files[1].name, { type: files[1].type });
    loadRecord.mockResolvedValueOnce(originals[0]);
    const duplicate = await fetchStageActorEntryAsFile(stagePotteryWheel, request);
    for (const mixed of [[files[0], copy], [copy, new File([files[0]], files[0].name)], [files[0], duplicate]]) {
      expect(() => planBundledStageRecords(mixed, plan(mixed), common!, placements)).toThrow();
    }
  });

  it("등록 항목의 출처와 권위 저장소의 식별자를 바꿔도 일반 내려받기로 전환하지 않는다", async () => {
    const request = vi.fn<typeof fetch>();
    for (const entry of [
      { ...stagePotteryWheel, id: POTTERY_MENTOR.id },
      { ...stagePotteryWheel, attribution: POTTERY_MENTOR.provenance.attribution },
      { ...stagePotteryWheel, sourceUrl: POTTERY_MENTOR.provenance.sourceUrl },
      { ...stagePotteryWheel, rightsLicenseTier: "CC0-1.0" as const },
    ]) await expect(fetchStageActorEntryAsFile(entry, request)).rejects.toThrow(/출처/);
    loadRecord.mockResolvedValueOnce({ id: POTTERY_MENTOR.id, contentHash: sha256, byteSize, rights });
    await expect(fetchStageActorEntryAsFile(stagePotteryWheel, request)).rejects.toThrow(/저작자 표시/);
    expect(request).not.toHaveBeenCalled();
  });

  it("저장된 소품에서 저작자 표시가 사라지면 사용자 업로드로 바꾸지 않는다", async () => {
    loadRecord.mockResolvedValueOnce({ contentHash: sha256, byteSize, rights: { ...rights, attribution: "" } });
    const request = vi.fn<typeof fetch>();
    await expect(fetchStageActorEntryAsFile(stagePotteryWheel, request)).rejects.toThrow(/저작자 표시/);
    expect(request).not.toHaveBeenCalled();
  });
});
