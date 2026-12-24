/**
 * 페이지의 설정을 기본값으로 되돌리면 함께 편집하는 사람의 원고와 서버가 되살린 원고에서도 사라지는지, 되돌리기를 하면 돌아오는지 본다.
 *
 * 기록에 없는 칸은 둘 가운데 하나다: 누군가 지웠거나, 그 칸을 모르는 편집기가 등록해 적힌 적이 없거나. 지웠다고 적힌 칸만 원고에서 지운다.
 */
import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES } from "@toonstudio/contracts/studio-crdt-authoring/page-properties";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { createDefaultStudioDrawingAssistDocument } from "../../../../../../apps/web/src/domains/creator/brush/studio-drawing-assist-document";
import { createStudioDrawingPracticeDocument } from "../../../../../../apps/web/src/domains/creator/drawing/drawing-practice-document";
import { captureLayerComp } from "../../../../../../apps/web/src/domains/creator/layer/studio-layer-comps";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages, studioPageToCrdtPage } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";

type OptionalKey = (typeof STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES)[number];

const VIEWPORT = { canvasWidth: 720, canvasHeight: 1_000 };
const PLAIN: PageState = { id: "page-1", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1_000 };
/** 칸마다의 기본값이 아닌 값. 목록에 칸을 더하면 여기에도 적어야 한다. */
const SAMPLES: { readonly [Key in OptionalKey]: NonNullable<PageState[Key]> } = {
  canvasW: 1_080, name: "첫 페이지", note: "메모", hideMaster: true, shotType: "close-up", cameraAngle: "low",
  drawingAssist: createDefaultStudioDrawingAssistDocument(VIEWPORT),
  drawingPractice: createStudioDrawingPracticeDocument({ attemptId: "연습", viewport: VIEWPORT, source: { sha256: `sha256:${"a".repeat(64)}`, width: 300, height: 200 } }),
  paperSurface: { kind: "washi", seed: 7 }, paperGrainVisible: false,
  guideColor: "#12ab9f", guideLattice: "hex", guideAxis: "horizontal",
  printFrames: [{ trim: { x: 41, y: 59, width: 638, height: 902 }, bleed: 14, inner: null }],
  layerComps: [captureLayerComp("낮", [], "comp", 1)],
  colorProof: {
    version: 1, sourceSpace: "srgb", intent: "media-relative",
    profile: { name: "교정", base64: "AAAA".repeat(44), sha256: "0".repeat(64), embeddingAuthorized: true },
  },
  grade: { brightness: 1.2, contrast: 0.8, saturation: 1.5, hue: -30, sepia: 0.2, grayscale: 0, vignette: 0.4 },
};

/** 동료가 연 원고와 서버에 저장된 원고는 `opened`다. 내 문서의 변경을 받은 뒤 둘이 지닌 `key`의 값을 돌려준다. */
function received(key: OptionalKey, opened: PageState, mine: StudioCrdtDocument): readonly [peer: unknown, server: unknown] {
  const theirs = new StudioCrdtDocument();
  const doc = new Y.Doc();
  try {
    theirs.applyUpdate(mine.encodeStateAsUpdate());
    Y.applyUpdate(doc, mine.encodeStateAsUpdate());
    expect(hasValidStudioCrdtRootSchema(doc)).toBe(true);
    const [peer] = reconcileStudioCrdtSceneGraphPages([opened], [], [], theirs.getPages()).pages;
    const { pagesList: [server] } = materializeStudioAuthoringFromCrdt({ baseline: { pagesList: [opened] }, doc }) as { pagesList: PageState[] };
    // 지운 칸은 키까지 없어야 한다.
    return [peer, server].map((page) => (page !== undefined && Object.hasOwn(page, key) ? page[key] : "없음")) as [unknown, unknown];
  } finally {
    theirs.destroy();
    doc.destroy();
  }
}
const both = (value: unknown): readonly [unknown, unknown] => [value, value];

describe.each(STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES)("공유 원고의 %s", (key) => {
  const value = SAMPLES[key];
  const filled: PageState = { ...PLAIN, [key]: value };
  const reset: PageState = { ...filled, [key]: undefined };

  it.each([
    ["기본값으로 연 원고", PLAIN, [filled, reset, filled, reset]],
    ["값을 지닌 채 연 원고", filled, [reset, filled, reset]],
  ] as const)("%s에서 되돌리면 동료와 서버에서 사라지고, 되돌리기를 하면 돌아온다", (_name, opened, steps) => {
    const mine = new StudioCrdtDocument();
    try {
      let sent = opened;
      for (const next of steps) {
        publishStudioCrdtSceneGraphDiff(mine, [sent], [next]);
        sent = next;
        const expected = both(next === filled ? value : "없음");
        expect(received(key, opened, mine)).toEqual(expected);
        // 값을 지닌 채 뒤늦게 연 사람도 같은 원고를 본다.
        expect(received(key, filled, mine)).toEqual(expected);
      }
    } finally {
      mine.destroy();
    }
  });

  it("그 칸을 모르는 편집기가 등록한 페이지라면 원고의 값을 남기고, 그 뒤에 되돌리면 지운다", () => {
    const mine = new StudioCrdtDocument();
    try {
      const known = studioPageToCrdtPage(PLAIN);
      mine.upsertPage(known, { baselineProps: known.payload.props, changedProps: [] });
      expect(received(key, filled, mine)).toEqual(both(value));
      mine.patchPage(PLAIN.id, { set: { bg: "#000000" } });
      expect(received(key, filled, mine)).toEqual(both(value));
      publishStudioCrdtSceneGraphDiff(mine, [filled], [reset]);
      expect(received(key, filled, mine)).toEqual(both("없음"));
    } finally {
      mine.destroy();
    }
  });
});
