// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { createEasyComicArtworkAsset, easyComicAssetUrls } from "./easy-comic-artwork-assets";
import { createStarterEasyComicProject, exportEasyComicJson, renderComicStripSvg } from "./easy-comic-director";
import { exportPortableEasyComicProject, importPortableEasyComicProject } from "./easy-comic-portable-project";
import { renderComicPanelSvg } from "./easy-comic-svg-renderer";
import { createEasyComicPdfPages } from "./easy-comic-pdf-export";

beforeEach(() => { vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => vi.unstubAllGlobals());

it("실제 그림 바이트를 JSON에 담고 새 식별자로 가져와 동일한 그림과 편집 가능한 대사를 복원한다", async () => {
  const asset = await createEasyComicArtworkAsset(new Blob([Uint8Array.from(atob(LAYERED_TEST_PNG), (part) => part.charCodeAt(0))], { type: "image/png" }));
  const initial = createStarterEasyComicProject("four-cut-grid");
  const project = { ...initial, panels: initial.panels.map((panel, index) => index === 0
    ? { ...panel, artwork: { assetId: asset.id, handoffId: "returned-art", sourceDocumentId: "cut-document" } } : panel) };
  const exported = await exportPortableEasyComicProject(project, [asset]);
  expect(exported).toContain(LAYERED_TEST_PNG);
  const restored = await importPortableEasyComicProject(exported);
  expect(restored.project.id).not.toBe(project.id);
  expect(restored.assets[0]?.id).not.toBe(asset.id);
  expect(restored.assets[0]?.bytes).toEqual(asset.bytes);
  expect(restored.project.panels[0]?.bubble).toEqual(project.panels[0]?.bubble);
  expect(restored.project.panels[0]?.artwork?.assetId).toBe(restored.assets[0]?.id);
  expect(renderComicStripSvg(restored.project, easyComicAssetUrls(restored.assets))).toContain(LAYERED_TEST_PNG);
  const pages = createEasyComicPdfPages(restored.project, easyComicAssetUrls(restored.assets));
  expect(pages[0]?.svg).toContain(LAYERED_TEST_PNG);
  expect(pages[1]?.svg).not.toContain(LAYERED_TEST_PNG);
  expect(() => createEasyComicPdfPages(restored.project)).toThrow(/그림을 불러오지/u);
  expect(() => renderComicStripSvg(project)).toThrow(/그림을 불러오지/u);
});

it("기존 이미지 없는 JSON을 가져오며 빠진 그림·손상된 파일·미래 버전은 거부한다", async () => {
  const project = createStarterEasyComicProject("four-cut-grid");
  expect((await importPortableEasyComicProject(exportEasyComicJson(project))).project.panels).toEqual(project.panels);
  const broken = { ...project, panels: project.panels.map((panel, index) => index === 0 ? { ...panel, artwork: { assetId: "missing", sourceDocumentId: "source", handoffId: "handoff" } } : panel) };
  await expect(importPortableEasyComicProject(JSON.stringify({ schema: "toonstudio.easy-comic", schemaVersion: 2, project: broken, assets: [] }))).rejects.toThrow(/참조/u);
  await expect(importPortableEasyComicProject(JSON.stringify({ schema: "toonstudio.easy-comic", schemaVersion: 99, project }))).rejects.toThrow();
  await expect(importPortableEasyComicProject(JSON.stringify({ schema: "toonstudio.easy-comic", schemaVersion: 2, project: broken, assets: [{ id: "missing", dataUrl: "data:image/png;base64,YmFk" }] }))).rejects.toThrow();
});

it("작화 입력은 말풍선·캡션·SFX를 제외하고 기본 미리보기는 유지한다", () => {
  const project = createStarterEasyComicProject("four-cut-grid");
  const first = project.panels[0];
  if (!first) throw new Error("첫 컷이 필요해요.");
  const panel = { ...first, bubble: { ...first.bubble, text: "유일한대사문장" }, caption: "유일한캡션문장", sfxText: "유일한효과음문장" };
  const scene = renderComicPanelSvg(panel, project.characters, project.formatId, 1, { sceneOnly: true });
  expect(scene).not.toContain("유일한대사문장");
  expect(scene).not.toContain("유일한캡션문장");
  expect(scene).not.toContain("유일한효과음문장");
  expect(scene).not.toContain("data-bubble-style");
  expect(renderComicPanelSvg(panel, project.characters, project.formatId)).toContain("data-bubble-style");
  expect(createStarterEasyComicProject("four-cut-grid").id).not.toBe(project.id);
});
