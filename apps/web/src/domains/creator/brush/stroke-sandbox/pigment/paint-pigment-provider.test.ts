/**
 * 맑은 물감 제공자(toonstudio-paint-pigment-v1)의 등록·어댑터·종단 통합 시험.
 * 새 제공자를 더해도 예전 제공자로 저장한 획의 색이 바뀌지 않는 것도 여기서 고정한다.
 */
import { describe, expect, it } from "vitest";

import {
  BRUSH_STUDIO_V6_FULL_CAPABILITIES,
  BRUSH_STUDIO_V6_NODES,
  analyzeBrushStudioV6Program,
  createBrushStudioV6Program,
  replaceBrushStudioV6Slot,
} from "../brush-studio-engine";
import { createBrushStudioV6ExactEditorProgram, serializeBrushStudioV6Authoring } from "../brush-studio-authoring-document";
import { parseBrushStudioV6Import } from "../brush-studio-experiments";
import {
  BRUSH_STUDIO_V6_PROVIDER_MANIFEST,
  brushStudioV6MaterialExecutionForNode,
  brushStudioV6ProviderManifestForNode,
} from "../brush-studio-license-profile";
import { BRUSH_STUDIO_V6_MATERIAL_ENGINE } from "../brush-studio-material-engine";
import { createBrushStudioV6MaterialReceipt } from "../brush-studio-material-receipt";
import {
  brushStudioV6PigmentProviderForNode,
  createBrushStudioV6PigmentPalette,
  mixBrushStudioV6PigmentColors,
} from "../brush-studio-pigment-provider";
import { planBrushStudioV6ProviderRuntime } from "../brush-studio-provider-runtime";
import { planStudioMaterialBrush } from "../../studio-material-brush-runtime";
import { isPaintPigmentTableBaked } from "./paint-pigment-mixer";

const PROVIDER_ID = "toonstudio-paint-pigment-v1";
const NODE_ID = "pigment-paint";
const PREVIOUS_PROVIDER_ID = "toonstudio-latent-pigment-v1";

function channels(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >>> 16, (value >>> 8) & 255, value & 255];
}

/** `#rrggbb` → OKLab 채도와 색상각(도). 채도 0.05 언저리면 눈에 회색으로 보인다. */
function chromaAndHue(hex: string): { chroma: number; hue: number } {
  const [r, g, b] = channels(hex).map((value) => {
    const encoded = value / 255;
    return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
  });
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const middle = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short;
  const yellow = 0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short;
  return { chroma: Math.hypot(a, yellow), hue: (Math.atan2(yellow, a) * 180 / Math.PI + 360) % 360 };
}

function node(id: string) {
  const found = BRUSH_STUDIO_V6_NODES.find((entry) => entry.id === id);
  if (!found) throw new Error(`노드 ${id}가 등록되어 있지 않습니다.`);
  return found;
}

describe("맑은 물감 제공자 등록", () => {
  it("권리 internal 로 등록되고 기본 프로필에서 재료 획에 바로 쓰인다", () => {
    expect(brushStudioV6ProviderManifestForNode(NODE_ID)).toMatchObject({
      id: PROVIDER_ID, license: "Project license", rights: "internal", runtime: "javascript",
      integration: "connected", productPath: "material-contact", materialExecution: "native", nodeIds: [NODE_ID],
    });
    expect(BRUSH_STUDIO_V6_PROVIDER_MANIFEST.filter((entry) => entry.id === PROVIDER_ID)).toHaveLength(1);
    expect(brushStudioV6MaterialExecutionForNode(NODE_ID)).toBe("native");
    expect(BRUSH_STUDIO_V6_MATERIAL_ENGINE.pigments).toContain(PROVIDER_ID);
    const plan = planBrushStudioV6ProviderRuntime([node(NODE_ID)]);
    expect(plan.valid).toBe(true);
    expect(plan.bindings.map((binding) => binding.providerId)).toEqual([PROVIDER_ID]);
  });

  it("안료 슬롯에서 고를 수 있고, 위상 캐리어로 바꿔도 고른 물감이 남는다", () => {
    expect(node(NODE_ID)).toMatchObject({ slot: "pigment", rights: "internal", label: "맑은 물감" });
    const program = replaceBrushStudioV6Slot(createBrushStudioV6Program("oil-hair-mixer"), "pigment", NODE_ID);
    expect(program.slots.pigment).toBe(NODE_ID);
    expect(analyzeBrushStudioV6Program(program, BRUSH_STUDIO_V6_FULL_CAPABILITIES)).toMatchObject({ valid: true, rightsProfile: "commercial-safe" });
    const topology = BRUSH_STUDIO_V6_NODES.find((entry) => entry.slot === "carrier" && entry.provider === "ToonStudio CPU Topology");
    const switched = replaceBrushStudioV6Slot(program, "carrier", topology?.id ?? "");
    expect(switched.slots.carrier).toBe(topology?.id);
    expect(switched.slots.pigment).toBe(NODE_ID);
  });
});

describe("맑은 물감 혼색", () => {
  it.each([
    ["#fcd300", "#002185", 120, 150], ["#fdd835", "#2a6fdb", 125, 155], ["#ffe000", "#0091c8", 125, 155],
  ] as const)("노랑 %s 과 파랑 %s 을 반반 섞으면 맑은 초록이다", (yellow, blue, from, to) => {
    const { chroma, hue } = chromaAndHue(mixBrushStudioV6PigmentColors(yellow, blue, 0.5, PROVIDER_ID));
    expect(chroma).toBeGreaterThan(0.1);
    expect(hue).toBeGreaterThan(from);
    expect(hue).toBeLessThan(to);
  });

  it("팔레트는 33단계이고 양 끝이 입력 색 그대로이며, 각 단계가 단일 혼색 호출과 같다", () => {
    const palette = createBrushStudioV6PigmentPalette("#e53935", "#fdd835", PROVIDER_ID);
    expect(palette).toHaveLength(33);
    expect(palette[0]).toBe("#e53935");
    expect(palette[32]).toBe("#fdd835");
    expect(Object.isFrozen(palette)).toBe(true);
    palette.forEach((color, index) => expect(mixBrushStudioV6PigmentColors("#e53935", "#fdd835", index / 32, PROVIDER_ID)).toBe(color));
  });

  it("비율은 0~1로 자르고, 유한하지 않으면 거부하며, 같은 색끼리는 그 색 그대로다", () => {
    expect(mixBrushStudioV6PigmentColors("#336699", "#cc9933", -3, PROVIDER_ID)).toBe("#336699");
    expect(mixBrushStudioV6PigmentColors("#336699", "#cc9933", 7, PROVIDER_ID)).toBe("#cc9933");
    expect(() => mixBrushStudioV6PigmentColors("#336699", "#cc9933", Number.NaN, PROVIDER_ID)).toThrow(RangeError);
    for (const weight of [0.1, 0.5, 0.9]) expect(mixBrushStudioV6PigmentColors("#4caf50", "#4caf50", weight, PROVIDER_ID)).toBe("#4caf50");
  });

  it("비교 화면을 열어 팔레트를 만드는 동안에는 혼색 브러시용 표를 굽지 않는다", () => {
    createBrushStudioV6PigmentPalette("#112233", "#ffeedd", PROVIDER_ID);
    expect(isPaintPigmentTableBaked()).toBe(false);
  });
});

describe("예전 획과의 관계", () => {
  it("예전 제공자의 색은 그대로다 — 저장한 획을 새 물감으로 다시 칠하지 않는다", () => {
    expect(mixBrushStudioV6PigmentColors("#fcd300", "#002185", 0.5, PREVIOUS_PROVIDER_ID)).toBe("#204b3d");
    for (const nodeId of ["pigment-latent", "pigment-mixbox"]) {
      expect(brushStudioV6PigmentProviderForNode(nodeId)?.id).toBe(PREVIOUS_PROVIDER_ID);
      expect(brushStudioV6ProviderManifestForNode(nodeId)?.id).toBe(PREVIOUS_PROVIDER_ID);
    }
  });

  it("에디터와 원고의 획이 같고, 저장·불러오기를 거쳐도 고른 물감이 남는다", () => {
    const base = createBrushStudioV6Program("oil-hair-mixer");
    const receiptWith = (pigment: string) => createBrushStudioV6MaterialReceipt({
      ...base, slots: { ...base.slots, pigment }, tuning: { ...base.tuning, primaryColor: "#fcd300", secondaryColor: "#002185" },
    });
    const original = receiptWith(NODE_ID);
    const editor = createBrushStudioV6ExactEditorProgram(original, "parity", "원본");
    const material = createBrushStudioV6MaterialReceipt(parseBrushStudioV6Import(serializeBrushStudioV6Authoring(editor)));
    expect(material.slots.pigment).toBe(NODE_ID);
    const samples = Array.from({ length: 33 }, (_, i) => ({ x: 20 + i * 5, y: 60 + Math.sin(i / 4) * 22, p: i / 32 }));
    const plan = (receipt: typeof material) => planStudioMaterialBrush({
      points: samples.flatMap((sample) => [sample.x, sample.y]), pressures: samples.map((sample) => sample.p),
      stroke: receipt.tuning.primaryColor, strokeWidth: receipt.tuning.size, opacity: receipt.tuning.opacity,
      brushEnginePrograms: { version: 1, material: receipt },
    });
    const painted = plan(material);
    expect(painted.length).toBeGreaterThan(0);
    expect(painted).toEqual(plan(original));
    expect(painted).not.toEqual(plan(receiptWith("pigment-latent")));
  });
});
