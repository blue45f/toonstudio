import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { studioBundleFrameBackgroundPatch } from "../../../../../../apps/web/src/domains/creator/catalog/studio-bundle-source-credit";
import { STUDIO_ILLUSTRATION_SCENE_TEMPLATES } from "../../../../../../apps/web/src/domains/creator/catalog/studio-illustration-scene-templates";
import { planStudioIllustrationTemplateInsertion } from "../../../../../../apps/web/src/domains/creator/catalog/studio-illustration-template-insertion";
import { svgToDataUrl } from "../../../../../../apps/web/src/domains/creator/contracts/character-model";
import {
  createStudioFocusLinesElement,
  createStudioSpeedLinesElement,
} from "../../../../../../apps/web/src/domains/creator/cuttoon-edit/studio-host-canvas-element-helpers";
import {
  BUILTIN_STUDIO_LAYER_TEMPLATES,
  buildPageElementsFromInstantiatedTemplate,
  instantiateLayerTemplate,
} from "../../../../../../apps/web/src/domains/creator/layer/studio-layer-template";
import { BUBBLE_STYLE_PRESETS } from "../../../../../../apps/web/src/domains/creator/lettering/studio-bubble-style-presets";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { BUBBLE_VARIANTS } from "../../../../../../apps/web/src/domains/creator/studio-assets";
import { BG_SCENES } from "../../../../../../apps/web/src/domains/creator/studio-bg-scenes";
import { SFX_LIBRARY, createSfxTextConfig, editorSfxPresets } from "../../../../../../apps/web/src/domains/creator/studio-sfx-presets";
import { STUDIO_GENERATED_BG_SCENES } from "../../../../../../apps/web/src/domains/creator/workspace/generated-2d-catalog";
import { STUDIO_STICKY_NOTE_PRESETS, createStudioStickyNoteElement } from "../../../../../../apps/web/src/domains/creator/workspace/sticky-note";

import type { LayerGroup } from "../../../../../../apps/web/src/domains/creator/layer/layers";
import type { BubbleEl, El, FrameEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const PANEL: FrameEl = { id: "panel", type: "frame", x: 0, y: 0, width: 400, height: 400 };
const BUBBLE: BubbleEl = {
  id: "target", type: "bubble", variant: "speech", text: "안녕", x: 10, y: 20, width: 200, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0,
};

/** 소재 하나를 원고에 넣었을 때 막힌 까닭. 웹이 보내고 서버가 받으면 null이다. */
function refusal(elements: readonly El[], groups?: readonly LayerGroup[]): string | null {
  const local = new StudioCrdtDocument(), server = new Y.Doc();
  try {
    publishStudioCrdtSceneGraphDiff(local, [], [{
      id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_080, elements: [...elements], ...(groups ? { groups: [...groups] } : {}),
    }]);
    if (elements.length > 0 && local.getStrokes().length + local.getSceneElements().length !== elements.length) return "빠진 요소가 있어요";
    Y.applyUpdate(server, local.encodeStateAsUpdate());
    return hasValidStudioCrdtRootSchema(server) ? null : "서버가 거절해요";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    local.destroy(); server.destroy();
  }
}

/** 넣을 수 없는 소재의 이름과 까닭. */
function refusals<T>(items: readonly T[], nameOf: (item: T) => string, insert: (item: T) => readonly El[], groupsOf?: (item: T) => readonly LayerGroup[]): string[] {
  expect(items.length).toBeGreaterThan(0);
  return items.flatMap((item) => {
    const reason = refusal(insert(item), groupsOf?.(item));
    return reason === null ? [] : [`${nameOf(item)}: ${reason}`];
  });
}

describe("소재와 프리셋 목록", () => {
  it("효과음을 모두 넣을 수 있다", () => {
    expect(refusals([...SFX_LIBRARY, ...editorSfxPresets()], ({ text }) => text,
      (preset) => [{ id: "target", type: "text", ...createSfxTextConfig(preset, 10, 10) }])).toEqual([]);
  });

  it("말풍선 종류와 스타일을 모두 고를 수 있다", () => {
    expect(refusals(BUBBLE_VARIANTS, ({ label }) => label, ({ id }) => [{ ...BUBBLE, variant: id }])).toEqual([]);
    expect(refusals(BUBBLE_STYLE_PRESETS, ({ label }) => label,
      ({ id: _id, label: _label, description: _description, ...style }) => [{ ...BUBBLE, ...style }])).toEqual([]);
  });

  it("메모지와 효과선을 모두 넣을 수 있다", () => {
    expect(refusals(STUDIO_STICKY_NOTE_PRESETS, ({ id }) => id, ({ id }) => [createStudioStickyNoteElement({ presetId: id, x: 10, y: 10 })])).toEqual([]);
    expect(refusals([createStudioFocusLinesElement("target"), createStudioSpeedLinesElement("target")], ({ type }) => type, (element) => [element])).toEqual([]);
  });

  it("레이어 템플릿과 장면 템플릿을 모두 넣을 수 있다", () => {
    const layers = BUILTIN_STUDIO_LAYER_TEMPLATES.map((template) => ({ name: template.name, instance: instantiateLayerTemplate(template) }));
    expect(refusals(layers, ({ name }) => name,
      ({ instance }) => buildPageElementsFromInstantiatedTemplate(instance, { width: 720, height: 1_080 }), ({ instance }) => instance.groups)).toEqual([]);
    let count = 0;
    expect(refusals(STUDIO_ILLUSTRATION_SCENE_TEMPLATES, ({ id }) => id,
      ({ id }) => planStudioIllustrationTemplateInsertion(id, [], 1_080, () => `scene-${count += 1}`)!.elements)).toEqual([]);
  });

  it("배경을 컷에 깔 수 있다", () => {
    // 이 열 장은 그림이 길어서 요소 하나의 저장 한도(16KiB)를 넘는다. 컷 배경 칸이 아닌 곳에 담게 되면 여기서 지운다.
    const tooLarge = [
      "starry-night", "city-night", "bamboo-grove", "nebula", "golden-city", "fantasy-portal", "cyberpunk-hologram",
      "romance-blooming-roses", "gen2d-bg-rain-platform", "gen2d-bg-cherry-street",
    ];
    const failed = refusals([...BG_SCENES, ...STUDIO_GENERATED_BG_SCENES], ({ id }) => id,
      (scene) => [{ ...PANEL, ...studioBundleFrameBackgroundPatch(scene, scene.imgSrc || svgToDataUrl(scene.svg ?? "")) }]);
    expect(failed.filter((reason) => !tooLarge.some((id) => reason.startsWith(`${id}: `)))).toEqual([]);
  });
});
