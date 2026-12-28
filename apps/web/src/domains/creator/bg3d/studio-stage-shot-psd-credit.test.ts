import { initializeCanvas, readPsd } from "ag-psd";
import { unzipSync } from "fflate";
import { decodePng, encodePng, Image } from "image-js";
import { describe, expect, it } from "vitest";

import { POTTERY_MENTOR, POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { extractPngRightsTextChunk } from "../export/studio-png-rights-chunk-codec";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { buildStudioBg3dShotBatchArchive } from "./studio-bg3d-shot-batch";
import { buildStudioBg3dShotLayeredPsd } from "./studio-bg3d-shot-psd";
import { creditedStageShotArchivePngs, creditedStageShotArchivePsds, creditedStageShotFile, creditedStageShotPng } from "./studio-stage-shot-file";
import { appendStageShotPsdCredit } from "./studio-stage-shot-psd-credit";

initializeCanvas(
  () => { throw new Error("Expected direct PSD pixels"); },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: "srgb" }),
);

const { sha256, byteSize, provenance } = POTTERY_WHEEL;
const attachment: { id: string; hash: string; byteSize: number; source: string; rights: {
  status: string; commercialUse: boolean; licenseName: string; attributionRequired: boolean; attribution: string;
} } = {
  id: "wheel", hash: sha256, byteSize, source: "bundled",
  rights: { status: "licensed", commercialUse: true, licenseName: provenance.license,
    attributionRequired: true, attribution: provenance.attribution },
};
const mentor = {
  id: "mentor", hash: POTTERY_MENTOR.sha256, byteSize: POTTERY_MENTOR.byteSize, source: "local-library",
  rights: { ...attachment.rights, attribution: POTTERY_MENTOR.provenance.attribution },
};
function placedScene(...attachments: (typeof attachment)[]) {
  const nodes = attachments.map(item => ({ kind: "model", attachmentId: item.id }));
  return { attachments, nodes } as unknown as StudioBg3dSceneDocument;
}
function scene(model = attachment, placed = true) {
  return placed ? placedScene(model) : { attachments: [model], nodes: [] } as unknown as StudioBg3dSceneDocument;
}
function artifact() {
  const psd = buildStudioBg3dShotLayeredPsd([
    { role: "tone", width: 2, height: 2, data: new Uint8ClampedArray([30, 60, 90, 100, 0, 0, 0, 0, 100, 130, 160, 255, 1, 2, 3, 15]) },
    { role: "main-line", width: 2, height: 2, data: new Uint8ClampedArray([200, 100, 40, 120, 0, 0, 0, 0, 20, 10, 5, 255, 5, 6, 7, 80]) },
  ]);
  const base = { shotId: "stage-current", shotName: "현재 장면", width: 2, height: 2 };
  return { psd, images: [{ ...base, pass: "lt-composite" as const, png: new Blob(["fixture"], { type: "image/png" }) }],
    psds: [{ ...base, psd }] };
}
const pixelTail = (bytes: Buffer) => {
  const resourceOffset = 30 + bytes.readUInt32BE(26);
  return bytes.subarray(resourceOffset + 4 + bytes.readUInt32BE(resourceOffset));
};

describe("현재 장면의 PSD 모델 출처", () => {
  it("출처를 담아도 합성 픽셀과 모든 레이어 데이터를 그대로 보존한다", async () => {
    const { psd, images, psds } = artifact();
    const file = await creditedStageShotFile("psd", images, psds, scene());
    const before = Buffer.from(await psd.arrayBuffer()), after = Buffer.from(await file.blob.arrayBuffer());
    const parsedBefore = readPsd(before, { useImageData: true }), parsedAfter = readPsd(after, { useImageData: true });
    expect(file.name).toBe("toonstudio-scene.psd");
    expect(file.credit).toContain(provenance.licenseUrl);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.attribution.split(" · ")[0]);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.licenseUrl);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.sourceUrl);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain("Modified housing");
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(file.credit);
    expect(parsedAfter.imageResources?.xmpMetadata).not.toContain("dc:rights");
    expect(parsedAfter.imageData).toEqual(parsedBefore.imageData);
    expect(parsedAfter.children).toEqual(parsedBefore.children);
    expect(pixelTail(after)).toEqual(pixelTail(before));
  });

  it.each(["beauty", "lt-composite"] as const)("PNG %s에도 같은 모델 출처와 픽셀을 유지한다", async format => {
    const { images } = artifact();
    const input = encodePng(new Image(2, 2, { colorModel: "RGBA", data: new Uint8Array([10, 20, 30, 0, 40, 50, 60, 101, 70, 80, 90, 255, 0, 0, 0, 0]) }));
    const file = await creditedStageShotFile(format, [{ ...images[0], pass: format, png: new Blob([Uint8Array.from(input)], { type: "image/png" }) }], [], scene());
    const output = new Uint8Array(await file.blob.arrayBuffer());
    expect(extractPngRightsTextChunk(output, "Description")).toBe(file.credit);
    expect(file.credit).toContain(provenance.licenseUrl);
    const actual = decodePng(output), original = decodePng(input);
    expect([actual.width, actual.height, actual.channels]).toEqual([original.width, original.height, original.channels]);
    for (let index = 0; index < original.size; index++) for (let channel = 0; channel < original.channels; channel++) {
      expect(actual.getValueByIndex(index, channel)).toBe(original.getValueByIndex(index, channel));
    }
  });

  it("이미 존재하는 XMP나 잘린 PSD를 덮어쓰지 않는다", async () => {
    const { psd } = artifact();
    const credited = await appendStageShotPsdCredit(psd, "Synthetic model credit");
    await expect(appendStageShotPsdCredit(credited, "Do not overwrite")).rejects.toThrow();
    await expect(appendStageShotPsdCredit(psd.slice(0, 28, psd.type), "Incomplete")).rejects.toThrow();
  });

  it("배치하지 않은 모델은 바이트와 기존 파일 결과를 그대로 둔다", async () => {
    const { psd, images, psds } = artifact();
    expect(await creditedStageShotFile("psd", images, psds, scene(attachment, false))).toEqual({ name: "toonstudio-scene.psd", blob: psd });
  });

  it("묶음 PNG에도 같은 모델 출처를 남긴다", async () => {
    const input = encodePng(new Image(2, 2, { colorModel: "RGBA", data: new Uint8Array([10, 20, 30, 0, 40, 50, 60, 101, 70, 80, 90, 255, 0, 0, 0, 0]) }));
    const credited = await creditedStageShotPng(new Blob([Uint8Array.from(input)], { type: "image/png" }), scene());
    expect(extractPngRightsTextChunk(new Uint8Array(await credited.arrayBuffer()), "Description")).toContain(provenance.licenseUrl);
  });

  it("직접 저장과 ZIP 안의 PNG·콘택트 시트·레이어 PSD에 서로 다른 모델의 출처를 한 번씩 남긴다", async () => {
    const { psd, images, psds } = artifact();
    const doc = placedScene(attachment, mentor, { ...attachment, id: "second-wheel" });
    const png = new Blob([Uint8Array.from(encodePng(new Image(2, 2, { colorModel: "RGBA" })))], { type: "image/png" });
    const sheet = new Blob([Uint8Array.from(encodePng(new Image(2, 2, { colorModel: "RGB" })))], { type: "image/png" });
    const frames = [{ ...images[0], png }];
    const sheets = [{ sheetNumber: 1, fileName: "contact-sheet-001.png", width: 2, height: 2, shotIds: ["stage-current"], png: sheet }];
    const single = await creditedStageShotFile("psd", frames, psds, doc);
    const composite = await creditedStageShotFile("lt-composite", frames, [], doc);
    expect(single.credit).toBe(composite.credit);
    for (const model of [POTTERY_WHEEL, POTTERY_MENTOR]) {
      expect(single.credit?.split(model.provenance.sourceUrl)).toHaveLength(2);
      expect(single.credit).toContain(model.title);
      expect(single.credit).toContain(model.changesEn);
    }
    const zip = await buildStudioBg3dShotBatchArchive(await creditedStageShotArchivePngs(frames, doc), {
      crc32ExecutionMode: "direct-headless",
      layeredPsds: await creditedStageShotArchivePsds(psds, doc),
      contactSheets: await creditedStageShotArchivePngs(sheets, doc),
    });
    const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    for (const path of ["shots/001/lt-composite.png", "contact/contact-sheet-001.png"]) {
      expect(extractPngRightsTextChunk(entries[path], "Description")).toBe(single.credit);
    }
    const archived = Buffer.from(entries["shots/001/layers.psd"]);
    expect(archived).toEqual(Buffer.from(await single.blob.arrayBuffer()));
    expect(readPsd(archived, { useImageData: true }).imageResources?.xmpMetadata).toContain(POTTERY_MENTOR.provenance.sourceUrl);
    expect(pixelTail(archived)).toEqual(pixelTail(Buffer.from(await psd.arrayBuffer())));
    expect(psds[0].psd).toBe(psd);
  });

  it("다른 모델의 출처나 등록하지 않은 해시를 붙인 경우와 같은 원본의 잘못된 두 번째 표기도 거부한다", async () => {
    const { images, psds } = artifact();
    for (const invalid of [
      { ...mentor, rights: attachment.rights },
      { ...mentor, hash: "sha256:" + "1".repeat(64) },
      { ...mentor, source: "upload" },
      { ...attachment, id: "second-wheel", rights: mentor.rights },
    ]) {
      const doc = placedScene(attachment, invalid);
      await expect(creditedStageShotFile("psd", images, psds, doc)).rejects.toThrow(/저작자 표시/);
      await expect(creditedStageShotArchivePsds(psds, doc)).rejects.toThrow(/저작자 표시/);
      await expect(creditedStageShotArchivePngs(images, doc)).rejects.toThrow(/저작자 표시/);
    }
  });

  it("일반 사용자 모델의 임의 문구는 파일에 쓰지 않고 미배치 등록 모델도 제외한다", async () => {
    const { psd, images, psds } = artifact();
    const user = { ...attachment, id: "user", source: "upload", hash: "sha256:" + "2".repeat(64),
      rights: { ...attachment.rights, attribution: "Private project notes" } };
    const doc = { ...placedScene(user), attachments: [user, mentor] } as unknown as StudioBg3dSceneDocument;
    expect((await creditedStageShotFile("psd", images, psds, doc)).blob).toBe(psd);
    expect(await creditedStageShotArchivePsds(psds, doc)).toBe(psds);
    expect(await creditedStageShotArchivePngs(images, doc)).toBe(images);
  });

  it("장면에 있는 모델의 원본 및 권리 표기가 다르면 파일을 거부한다", async () => {
    const { images, psds } = artifact();
    await expect(creditedStageShotFile("psd", images, psds, scene({ ...attachment, byteSize: byteSize - 1 }))).rejects.toThrow();
    await expect(creditedStageShotFile("psd", images, psds, scene({ ...attachment, rights: { ...attachment.rights, attribution: "" } }))).rejects.toThrow();
  });

  it("일괄 ZIP 묶음 PSD에도 모델 출처를 넣고 픽셀과 레이어 구조를 그대로 보존한다", async () => {
    const { psd, psds } = artifact();
    const credited = await creditedStageShotArchivePsds(psds, scene());
    expect(credited).toHaveLength(1);
    const before = Buffer.from(await psd.arrayBuffer()), after = Buffer.from(await credited[0]!.psd.arrayBuffer());
    const parsedBefore = readPsd(before, { useImageData: true }), parsedAfter = readPsd(after, { useImageData: true });
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.attribution.split(" · ")[0]);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.licenseUrl);
    expect(parsedAfter.imageResources?.xmpMetadata).toContain(provenance.sourceUrl);
    expect(parsedAfter.imageData).toEqual(parsedBefore.imageData);
    expect(parsedAfter.children).toEqual(parsedBefore.children);
    expect(pixelTail(after)).toEqual(pixelTail(before));

    expect(await creditedStageShotArchivePsds(psds, scene(attachment, false))).toEqual(psds);
    expect(await creditedStageShotArchivePsds([], scene())).toEqual([]);
    await expect(creditedStageShotArchivePsds(psds, scene({ ...attachment, byteSize: byteSize - 1 }))).rejects.toThrow();
  });
});
