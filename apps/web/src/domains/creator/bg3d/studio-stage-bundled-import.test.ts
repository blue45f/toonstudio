import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { stagePotteryWheel } from "./studio-bg3d-pottery-wheel";
import { bundledStageRecord, fetchStageActorEntryAsFile } from "./studio-stage-actor-spawner";

const loadRecord = vi.hoisted(() => vi.fn());
vi.mock("./studio-bg3d-model-library-loader", () => ({ getStoredBg3dModelV12: loadRecord }));

const { id, title, byteSize, sha256, provenance } = POTTERY_WHEEL;
const rights = {
  status: "licensed", commercialUse: true, attributionRequired: true,
  attribution: provenance.attribution, licenseName: provenance.license,
};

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
  });

  it("저장된 소품에서 저작자 표시가 사라지면 사용자 업로드로 바꾸지 않는다", async () => {
    loadRecord.mockResolvedValueOnce({ contentHash: sha256, byteSize, rights: { ...rights, attribution: "" } });
    const request = vi.fn<typeof fetch>();
    await expect(fetchStageActorEntryAsFile(stagePotteryWheel, request)).rejects.toThrow(/저작자 표시/);
    expect(request).not.toHaveBeenCalled();
  });
});
