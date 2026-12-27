import { Scene } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { validateCharacterSurfaceInkDocument, type CharacterSurfaceInkDocument, type CharacterSurfaceInkStroke } from "../surface-ink/character-surface-ink";
import { reprojectCharacterPresetInk } from "../surface-ink/character-surface-ink-transfer";
import { planCharacterPresetInkCommit } from "./character-preset-ink-actions";

import type { CharacterPartPresetInk } from "../presets/character-part-preset-ink";

vi.mock("../surface-ink/character-surface-ink-transfer", () => ({
  captureCharacterPresetInk: vi.fn(),
  reprojectCharacterPresetInk: vi.fn(),
}));

const style = {
  color: "#111111", widthMode: "surface" as const, baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round" as const, join: "round" as const, frontFacesOnly: true,
};
const eyes = { kind: "face", region: "eyes", side: "left" } as const;

function stroke(strokeId: string): CharacterSurfaceInkStroke {
  const anchor = {
    meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 1,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
  };
  return { strokeId, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid", style, anchors: [anchor, { ...anchor, triangleIndex: 2 }], partScope: eyes };
}

function inkDocument(layers: readonly {
  readonly id: string; readonly name: string; readonly locked?: boolean; readonly visible?: boolean;
}[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers: layers.map((layer) => ({
    layerId: layer.id, name: layer.name, visible: layer.visible ?? true, locked: layer.locked ?? false, opacity: 1, blendMode: "normal",
    strokes: layer.id === "default" ? [stroke("mine-mouth")] : [],
  })) });
}

const presetInk: CharacterPartPresetInk = {
  parts: ["face:eyes"],
  strokes: [{ partScope: eyes, style, mesh: { path: "Head/Face", topology: "t" }, anchors: [[1, 1, 0, 0.5, 1], [2, 1, 0, 0.5, 1]] }],
};
const incoming = [stroke("preset-ink:a:0")];

function plan(current: CharacterSurfaceInkDocument, layerId?: string) {
  return planCharacterPresetInkCommit({
    preset: { payload: { parts: ["eyes"], ink: presetInk } }, choice: "both", captureRef: { current: { scene: new Scene() } },
    vrm: null, modelKey: "model", current, write: () => true, ...(layerId === undefined ? {} : { layerId }),
  });
}

function strokeIdsOf(document: CharacterSurfaceInkDocument, layerId: string): string[] {
  return document.layers.find((layer) => layer.layerId === layerId)?.strokes.map((item) => item.strokeId) ?? [];
}

beforeEach(() => {
  vi.mocked(reprojectCharacterPresetInk).mockReturnValue({ strokes: incoming, exact: 1, canonical: 0, failed: 0 });
});

describe("프리셋 펜선 적용 계획 — 그리기의 활성 레이어", () => {
  it("지금 고른 레이어에 프리셋 펜선을 넣고 기본 레이어는 건드리지 않는다", () => {
    const current = inkDocument([{ id: "default", name: "3D 펜선" }, { id: "layer:2", name: "선화 2" }]);
    const result = plan(current, "layer:2");
    expect(result).toMatchObject({ ok: true });
    if (!result?.ok) throw new Error("적용 계획이 막혔어요.");
    expect(strokeIdsOf(result.ink.next, "layer:2")).toEqual(["preset-ink:a:0"]);
    expect(strokeIdsOf(result.ink.next, "default")).toEqual(["mine-mouth"]);
  });

  it("기본 레이어가 잠겨 있어도 고른 레이어가 열려 있으면 넣는다", () => {
    const current = inkDocument([{ id: "default", name: "3D 펜선", locked: true }, { id: "layer:2", name: "선화 2" }]);
    const result = plan(current, "layer:2");
    if (!result?.ok) throw new Error("적용 계획이 막혔어요.");
    expect(strokeIdsOf(result.ink.next, "layer:2")).toEqual(["preset-ink:a:0"]);
  });

  it("고른 레이어가 잠겼거나 숨겨졌으면 그 레이어 이름으로 알리고 적용하지 않는다", () => {
    const locked = plan(inkDocument([{ id: "default", name: "3D 펜선" }, { id: "layer:2", name: "선화 2", locked: true }]), "layer:2");
    expect(locked).toEqual({ ok: false, reason: expect.stringContaining("'선화 2' 레이어가 잠겨 있어") });
    const hidden = plan(inkDocument([{ id: "default", name: "3D 펜선" }, { id: "layer:2", name: "선화 2", visible: false }]), "layer:2");
    expect(hidden).toEqual({ ok: false, reason: expect.stringContaining("'선화 2' 레이어가 숨겨져 있어") });
  });

  it("레이어를 넘기지 않으면 그리기와 같은 기본 레이어에 넣고, 막히면 기본 레이어 이름으로 알린다", () => {
    const open = plan(inkDocument([{ id: "default", name: "3D 펜선" }, { id: "layer:2", name: "선화 2" }]));
    if (!open?.ok) throw new Error("적용 계획이 막혔어요.");
    expect(strokeIdsOf(open.ink.next, "default")).toEqual(["mine-mouth", "preset-ink:a:0"]);
    const blocked = plan(inkDocument([{ id: "default", name: "3D 펜선", locked: true }, { id: "layer:2", name: "선화 2" }]));
    expect(blocked).toEqual({ ok: false, reason: expect.stringContaining("'3D 펜선' 레이어가 잠겨 있어") });
  });

  it("잘못된 partScope.side 가 섞여 있어도 계획 단계에서 안전하게 정리해 예외 없이 진행한다", () => {
    const dirtyInk = {
      parts: ["face:eyes"],
      strokes: [{ ...presetInk.strokes[0]!, partScope: { kind: "face", region: "eyes", side: "invalid-side" } }],
    } as unknown as CharacterPartPresetInk;
    const result = planCharacterPresetInkCommit({
      preset: { payload: { parts: ["eyes"], ink: dirtyInk } },
      choice: "both",
      captureRef: { current: { scene: new Scene() } },
      vrm: null,
      modelKey: "model",
      current: inkDocument([{ id: "default", name: "3D 펜선" }]),
      write: () => true,
    });
    expect(result?.ok).toBe(true);
    expect(vi.mocked(reprojectCharacterPresetInk).mock.calls.at(-1)?.[0]?.ink.strokes[0]?.partScope).toEqual({
      kind: "face",
      region: "eyes",
    });
  });
});
