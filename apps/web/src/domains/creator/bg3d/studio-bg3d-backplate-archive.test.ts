import { describe, expect, it, vi } from "vitest";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { encodePublishRasterPng } from "../wasm64/publish-continuity-resilience/publish-raster-png";
import { createStudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { collectStudioBg3dBackplateArchiveAttachments, collectStudioBg3dBackplateArchivePlan, restoreStudioBg3dBackplateArchive,
  verifyStudioBg3dBackplateArchive } from "./studio-bg3d-backplate-archive";
import { hashStudioBg3dBackplateBytes, storeStudioBg3dBackplateBytes } from "./studio-bg3d-backplate-storage";
import { inspectStudioBg3dSixPassArchiveSceneBytes } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-archive";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

async function fixture() {
  const bytes = Uint8Array.from(encodePublishRasterPng(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1));
  const asset = { hash: await hashStudioBg3dBackplateBytes(bytes), byteSize: bytes.length, mime: "image/png", width: 1, height: 1 } as const;
  const document = normalizeStudioBg3dSceneDocument({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    background: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background, backplate: createStudioBg3dBackplateSettings(asset) } });
  const scene = captureStudioBg3dShot(document, { id: "shot", name: "이미지 컷" });
  if (!scene) throw Error("컷 fixture 실패");
  const project = { version: 2, title: "이미지 배경 프로젝트", pagesList: [{ id: "page", bg: "#ffffff", bgGrad: null, canvasH: 1080,
    elements: [{ id: "image", type: "image", x: 0, y: 0, width: 100, height: 100, rotation: 0,
      src: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`, bg3dScene: scene }] }] };
  const plan = collectStudioBg3dBackplateArchivePlan(project);
  const attachments = await collectStudioBg3dBackplateArchiveAttachments(project, { read: async () => Uint8Array.from(bytes) });
  return { bytes, asset, scene, project, plan, attachments };
}
describe("2D 배경 이미지의 실제 프로젝트 아카이브", () => {
  it("원본 이미지 첨부를 담지 못하는 6패스 scene artifact를 자기완결로 내보내지 않는다", async () => {
    const f = await fixture();
    const document = normalizeStudioBg3dSceneDocument({ ...f.scene, version: 4, output: { ...f.scene.output, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT } });
    const serialized = serializeStudioBg3dSceneDocument(document); if (!serialized) throw Error("6패스 fixture 실패");
    expect(() => inspectStudioBg3dSixPassArchiveSceneBytes(new TextEncoder().encode(serialized))).toThrow("일반 프로젝트 아카이브");
  });
  it("현재 장면과 컷의 참조를 한 PNG로 묶고 JSON 해시를 바꾸지 않은 채 왕복·CAS 복원한다", async () => {
    const f = await fixture(); expect(f.plan).toHaveLength(1); expect(f.plan[0]?.references).toHaveLength(2);
    const built = await buildStudioProjectArchive({ project: f.project, attachments: f.attachments }, { crc32ExecutionMode: "direct-headless" });
    expect(built.isSelfContained).toBe(true); expect(built.manifest.attachments).toHaveLength(1);
    const imported = await importStudioProjectArchive(built.blob);
    expect(collectStudioBg3dBackplateArchivePlan(imported.project)).toEqual(f.plan);
    const element = imported.project.pagesList[0]?.elements[0];
    expect(element).toHaveProperty("bg3dScene");
    if (!element || typeof element !== "object" || !("bg3dScene" in element)) throw Error("장면 원본 없음");
    expect(serializeStudioBg3dSceneDocument(element.bg3dScene)).toBe(serializeStudioBg3dSceneDocument(f.scene));
    const store = vi.fn<typeof storeStudioBg3dBackplateBytes>(async (_bytes, options) => {
      if (!options?.expected) throw Error("검증 참조 없음"); return options.expected;
    });
    await restoreStudioBg3dBackplateArchive(imported, store);
    expect(store).toHaveBeenCalledOnce(); expect(store).toHaveBeenCalledWith(f.bytes, { expected: f.asset });
  });
  it("이미지의 SHA는 같아도 아카이브의 정확한 포인터가 없으면 거부한다", async () => {
    const f = await fixture();
    await expect(verifyStudioBg3dBackplateArchive(f.project, async () => f.bytes, [{ sha256: f.asset.hash.slice(7),
      byteSize: f.bytes.length, mimeType: f.asset.mime, kinds: ["raster"], documentReferences: [] }])).rejects.toThrow("참조");
  });
  it("숨긴 이미지도 수집하고 실제 바이트 검증 실패를 내보내기 성공으로 처리하지 않는다", async () => {
    const f = await fixture(), first = f.project.pagesList[0]?.elements[0]; if (!first) throw Error("요소 없음");
    first.bg3dScene = normalizeStudioBg3dSceneDocument({ ...f.scene, background: { ...f.scene.background,
      backplate: { ...createStudioBg3dBackplateSettings(f.asset), enabled: false } } });
    expect(collectStudioBg3dBackplateArchivePlan(f.project)).toHaveLength(1);
    const changed = Uint8Array.from(f.bytes); changed[20] = 1;
    const corrupted = f.attachments.map((attachment) => ({ ...attachment, data: changed }));
    await expect(buildStudioProjectArchive({ project: f.project, attachments: corrupted }, { crc32ExecutionMode: "direct-headless" })).rejects.toThrow();
  });
});
