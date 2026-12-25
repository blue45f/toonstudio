/**
 * 웹이 공유 원고의 페이지에 적는 설정을 서버가 모두 받는지, 그리고 둘이 같은 값을 거절하는지 맞대어 본다.
 *
 * 서버는 모르는 칸이나 값이 하나라도 있으면 그 변경을 통째로 거절하고, 웹은 거절당한 뒤로 동기화를 멈춘다. 웹에만 설정을 더하면 그 설정을 쓴 원고는 더 저장되지 않는다.
 */
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { STUDIO_CRDT_PAGE_KEYS } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema-page-metadata";
import { createDefaultStudioDrawingAssistDocument } from "../../../../../../apps/web/src/domains/creator/brush/studio-drawing-assist-document";
import { createStudioDrawingPracticeDocument } from "../../../../../../apps/web/src/domains/creator/drawing/drawing-practice-document";
import { STUDIO_CRDT_PAGE_PROPERTY_KEYS, validateStudioCrdtPagePayload } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-payload";
import { createStudioAdvancedRulerOfType, type StudioAdvancedRuler } from "../../../../../../apps/web/src/domains/creator/workspace/advanced-ruler-document";
import { STUDIO_CONCENTRIC_MIN_RATIO } from "../../../../../../apps/web/src/domains/creator/workspace/advanced-ruler-guide-snap";

import type { StudioCrdtJsonValue as Json } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-json-value";

const VIEWPORT = { canvasWidth: 720, canvasHeight: 1_000 };
const RULER_TYPES = ["curve", "fisheye", "parallel", "concentric", "radial"] as const;

const json = (value: unknown): Json => JSON.parse(JSON.stringify(value)) as Json;
const assist = (rulers: readonly StudioAdvancedRuler[], active: string | null = null): Json => json({
  ...createDefaultStudioDrawingAssistDocument(VIEWPORT),
  advanced: { version: 1, rulers, activeSnapRulerId: active, selectedRulerId: rulers[0]?.id ?? null },
});
const ruler = (type: StudioAdvancedRuler["type"], change: Partial<StudioAdvancedRuler> = {}): StudioAdvancedRuler =>
  ({ ...createStudioAdvancedRulerOfType(type, { id: type, name: "자", ...VIEWPORT }), ...change }) as StudioAdvancedRuler;

const practice = createStudioDrawingPracticeDocument({
  attemptId: "연습 1", viewport: VIEWPORT, targetGroupId: "모둠",
  source: { sha256: `sha256:${"a".repeat(64)}`, assetId: "소재", name: "참고 그림", mimeType: "image/png", width: 300, height: 200 },
});
const perspective = json({
  ...createDefaultStudioDrawingAssistDocument(VIEWPORT),
  perspective: { active: true, points: [{ id: "가", x: -500, y: 400 }, { id: "나", x: 9_000_000, y: 400 }], eyeLevelY: 400, lockHorizon: true },
});

/** 웹이 만들 수 있는 설정. 칸마다 하나 이상 있어야 한다. */
const SAMPLES: readonly (readonly [key: string, value: Json])[] = [
  ["name", "첫 페이지"], ["note", "메모"], ["shotType", "close-up"], ["cameraAngle", "low"], ["hideMaster", true], ["canvasW", 800],
  ...RULER_TYPES.map((type) => ["drawingAssist", assist([ruler(type)], type)] as const),
  ["drawingAssist", assist([ruler("curve", { snapMode: "arc" })])],
  ["drawingAssist", assist([ruler("parallel", { scope: { kind: "group", groupId: "모둠" } }), ruler("radial")], "parallel")],
  ...[{ ratio: 0.3977, angleDeg: 120.5 }, { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 0 }]
    .map((ellipse) => ["drawingAssist", assist([ruler("concentric", { ellipse })], "concentric")] as const),
  ["drawingAssist", perspective],
  ["drawingPractice", json(practice)],
  ["paperSurface", { kind: "washi", seed: 7 }],
  ["paperGrainVisible", false],
  ["grade", { brightness: 1.2, contrast: 0.8, saturation: 1.5, hue: -30, sepia: 0.2, grayscale: 0, vignette: 0.4 }],
  ["guideColor", "#12ab9f"],
  ["guideLattice", "isometric"], ["guideLattice", "hex"],
  ["guideAxis", "both"], ["guideAxis", "horizontal"], ["guideAxis", "vertical"],
  ["printFrames", [{ trim: { x: 41.02, y: 59.25, width: 638.02, height: 902.35 }, bleed: 0, inner: null }]],
  ["printFrames", [-14, 706].map((x) => ({ trim: { x, y: 93.85, width: 588.31, height: 832.04 }, bleed: 14.01, inner: { x: x + 42, y: 134.47, width: 504.27, height: 750.8 } }))],
  ["layerComps", [{ id: "가", name: "낮", createdAt: 1, layerStates: { 선: { layerId: "선", visible: true, opacity: 1 } } }]],
  ["colorProof", {
    version: 1, sourceSpace: "srgb", intent: "media-relative",
    profile: { name: "교정", base64: "AAAA".repeat(44), sha256: "0".repeat(64), embeddingAuthorized: true },
  }],
];

function serverAccepts(key: string, value: Json, slot: "base" | "prop" = "prop"): boolean {
  const doc = new Y.Doc();
  doc.getMap<boolean>("studio-pages").set("page-1", true);
  const page = doc.getMap<unknown>("studio-page:page-1");
  const fields = { id: "page-1", payloadVersion: 1, deleted: false, "prop:bg": "#ffffff", "prop:bgGrad": null, "prop:canvasH": 1_000, [`${slot}:${key}`]: value };
  for (const [name, field] of Object.entries(fields)) page.set(name, field);
  const order = new Y.Map<unknown>();
  order.set("pageId", "page-1");
  order.set("active", true);
  doc.getArray<Y.Map<unknown>>("page-order").push([order]);
  const accepted = hasValidStudioCrdtRootSchema(doc);
  doc.destroy();
  return accepted;
}

/** 웹이 이 값을 받아 공유 원고에 적는 값. 받지 않으면 undefined다. */
function writtenByWeb(key: string, value: Json): Json | undefined {
  try {
    return json(validateStudioCrdtPagePayload({ version: 1, props: { bg: "#ffffff", bgGrad: null, canvasH: 1_000, [key]: value } }).props[key]);
  } catch {
    return undefined;
  }
}

const REPLACEMENTS: readonly Json[] = [null, true, false, "", " ", "x", " x", "가\u0007", "__proto__", "#ABCDEF", -0.5, 0, 0.5, 1, 1.5, 180, 360, -180, 1e9, -1e9, [], {}];

/** 값의 한 곳만 바꾼 것들: 다른 값으로 바꾸기, 칸 빼기, 모르는 칸 더하기. */
function* damaged(value: Json, path = ""): Generator<readonly [label: string, value: Json]> {
  for (const other of REPLACEMENTS) yield [`${path} = ${JSON.stringify(other)}`, other];
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      for (const [label, other] of damaged(item, `${path}[${index}]`)) yield [label, value.with(index, other)];
      yield [`${path}[${index}] 한 번 더`, [...value, item]];
    }
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      for (const [label, other] of damaged(item, `${path}.${key}`)) yield [label, { ...value, [key]: other }];
      yield [`${path}에서 ${key} 빼기`, Object.fromEntries(Object.entries(value).filter(([name]) => name !== key))];
    }
    yield [`${path}에 모르는 칸`, { ...value, 모르는칸: 1 }];
  }
}

describe("공유 원고의 페이지 설정", () => {
  it("웹이 적는 칸을 서버가 모두 안다", () => {
    expect([...STUDIO_CRDT_PAGE_PROPERTY_KEYS].filter((key) => !STUDIO_CRDT_PAGE_KEYS.has(key))).toEqual([]);
    const sampled = new Set(SAMPLES.map(([key]) => key));
    expect([...STUDIO_CRDT_PAGE_PROPERTY_KEYS].filter((key) => !sampled.has(key))).toEqual(["bg", "bgGrad", "canvasH"]);
  });

  it.each(SAMPLES)("웹이 만든 %s 설정을 받는다: %j", (key, value) => {
    expect(writtenByWeb(key, value)).toEqual(value);
    expect(serverAccepts(key, value)).toBe(true);
    expect(serverAccepts(key, value, "base")).toBe(true);
  });

  it.each(SAMPLES)("%s의 한 곳을 바꿔도 웹이 적는 값은 서버가 받고, 서버가 받는 값은 웹이 읽는다: %j", (key, sample) => {
    const refused: string[] = [];
    const unread: string[] = [];
    for (const [label, value] of damaged(sample)) {
      const written = writtenByWeb(key, value);
      if (written !== undefined && !serverAccepts(key, written)) refused.push(label);
      if (written === undefined && serverAccepts(key, value)) unread.push(label);
    }
    expect({ refused, unread }).toEqual({ refused: [], unread: [] });
  });
});
