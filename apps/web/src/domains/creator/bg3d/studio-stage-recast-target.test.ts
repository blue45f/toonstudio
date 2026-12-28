// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

import { studioBg3dModelRequestUrl } from "./studio-bg3d-model-request-url";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

it.each(["내용 확인", "선택 복귀", "편집 시작", "손 소품 잠금", "다른 해시", "새 개체 추가"])(
  "배역 파일을 받는 동안 같은 인물과 양손에만 변경을 적용한다 · %s", async change => {
    const original = webtoonStageModel("sian", "desktop");
    const entry = webtoonStageModel("eunha", "mobile");
    const person = { id: "person", modelId: "source" };
    const item = { id: "phone", modelId: "handheld", parentId: person.id, locked: false };
    const current = { customModels: [person, item] };
    const selectedIdsRef = { current: new Set([person.id]) };
    const files = new Map([[person.modelId, { hash: "sha256:" + original.sha256 }]]);
    const signal = new AbortController().signal;
    let ready = true;
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
      async (models, rights, active, _mount, placement, camera, replace) => {
        expect(models).toHaveLength(1);
        expect(active).toBe(signal);
        expect(rights?.aiTraining).toBe("prohibited");
        expect(placement).toMatchObject([{ classification: "character", poseId: "relaxed-stand" }]);
        expect(camera).toBeUndefined();
        expect(replace?.isCurrent(current)).toBe(true);
        expect(replace?.cast?.targetHash).toBe("sha256:" + entry.sha256);
        const incoming = { id: change === "새 개체 추가" ? "another" : person.id, modelId: "incoming" };
        files.set(incoming.modelId, { hash: "sha256:" + (change === "다른 해시" ? original : entry).sha256 });
        current.customModels = change === "새 개체 추가" ? [...current.customModels, incoming] : [incoming, item];
        return true;
      },
    );
    const host: StudioStageSpawnerHostLike = {
      physicsRuntimeSourceRef: { current }, selectedIdsRef, attachmentByStorageModelIdRef: { current: files },
      genericModelClassifications: new Map([[person.modelId, "character"]]), importMarketplaceModelFiles: importer,
      canRecastStageFamily: ids => ready && ids.includes(item.id),
      beginStageImport: () => ({ signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    const result = await importStageActors(host, [{ entry, replaceActorId: person.id }], async input => {
      if (change === "선택 복귀") {
        selectedIdsRef.current = new Set([item.id]);
        selectedIdsRef.current = new Set([person.id]);
      }
      if (change === "편집 시작") ready = false;
      if (change === "손 소품 잠금") item.locked = true;
      expect(input).toBe(studioBg3dModelRequestUrl(entry.assetUrl, entry.sha256));
      const path = new URL("../../../../public" + entry.assetUrl, import.meta.url);
      return new Response(Uint8Array.from(readFileSync(fileURLToPath(path))));
    });
    expect(result).toBe(change === "내용 확인");
    expect(importer).toHaveBeenCalledTimes(["내용 확인", "다른 해시", "새 개체 추가"].includes(change) ? 1 : 0);
  },
);

it("인형의 포즈를 파일에 굽지 않고 검증된 원본 배역 GLB만 가져오기에 전달한다", async () => {
  const { selection, model, cached, drawing } = await loadStageDrawing("partner", "sad");
  const entry = webtoonStageModel("seoyun", "mobile");
  const path = new URL("../../../../public" + entry.assetUrl, import.meta.url);
  const bytes = Uint8Array.from(readFileSync(fileURLToPath(path)));
  const current = { customModels: [model] };
  const files = selection.attachmentByStorageModelIdRef.current;
  const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
    async (models, _rights, _signal, _mount, placement, camera, replace) => {
      expect(models).toHaveLength(1);
      expect(replace?.isCurrent(current)).toBe(true);
      expect(replace?.cast?.drawing).toEqual(drawing);
      expect(camera).toBeUndefined();
      expect(placement).toMatchObject([{ classification: "character", poseId: "relaxed-stand" }]);
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          if (result && typeof result !== "string") resolve(result);
          else reject(new Error("배역 파일을 읽지 못했습니다."));
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(models[0]);
      });
      expect(createHash("sha256").update(new Uint8Array(buffer)).digest("hex")).toBe(entry.sha256);
      files.set(entry.id, { hash: `sha256:${entry.sha256}`, byteSize: entry.byteLength });
      current.customModels = [{ ...model, modelId: entry.id }];
      return true;
    },
  );
  const host: StudioStageSpawnerHostLike = {
    ...selection, physicsRuntimeSourceRef: { current }, importMarketplaceModelFiles: importer,
    beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: true }),
  };
  const request = [{ entry, replaceActorId: model.id }];
  const node = cached.root.children[0];
  const extras = node.userData;
  expect(await importStageActors(host, request, async () => {
    node.userData = { ...extras, studioDrawingPose: { ...drawing, heightM: drawing.heightM + 0.01 } };
    return new Response(bytes);
  })).toBe(false);
  expect(importer).not.toHaveBeenCalled();
  node.userData = extras;
  expect(current.customModels).toEqual([model]);
  expect(await importStageActors(host, request, async () => new Response(bytes))).toBe(true);
  expect(importer).toHaveBeenCalledOnce();
});
