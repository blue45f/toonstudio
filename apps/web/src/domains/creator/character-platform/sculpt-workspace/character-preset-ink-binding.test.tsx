// @vitest-environment jsdom
/**
 * 펜선을 담은 묶음 프리셋(G12) 적용 = 실행 취소 한 단계. 기존 바인딩(호스트 이력)과 V3 문서 바인딩 모두에서 파츠와
 * 펜선이 한 단계로 들어가고 실행 취소 · 다시 실행 한 번에 함께 움직이는지, 워크벤치의 세 가지 펜선 선택지가 맞게
 * 합치는지 본다.
 */
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene } from "three";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { createCharacterPartPreset, type CharacterPartPreset } from "../presets/character-part-preset";
import {
  createEmptyCharacterSurfaceInkDocument,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkStroke,
} from "../surface-ink/character-surface-ink";
import { captureCharacterPresetInk } from "../surface-ink/character-surface-ink-transfer";
import { characterSurfaceObjectPath, characterSurfaceTopologyRevision } from "../surface-ink/character-surface-ink-three-mesh";
import { classifyCharacterSurfaceInkStroke, createCharacterInkPartContext } from "../surface-ink/character-surface-ink-part-classifier";
import { HEAD_A, createSyntheticInkHead, leftCreasePoints, syntheticInkStroke } from "../surface-ink/character-ink-head.test-fixture";
import { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import { CHARACTER_SLOT_KINDS } from "./character-sculpt-contract";
import { useCharacterShaperBinding } from "./useCharacterSculptBinding";

import type { CharacterRecipe } from "./character-sculpt-contract";
import type { CharacterPresetCommitInk } from "./character-sculpt-ui-contract";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

const MODEL_ID = "ink-head";
const head = createSyntheticInkHead(HEAD_A);
const context = createCharacterInkPartContext(head.vrm);
function scoped(stroke: CharacterSurfaceInkStroke): CharacterSurfaceInkStroke {
  const partScope = classifyCharacterSurfaceInkStroke(stroke, head.face, context);
  return partScope ? { ...stroke, partScope } : stroke;
}
function inkDocument(strokes: readonly CharacterSurfaceInkStroke[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes }] });
}
const presetCrease = scoped(syntheticInkStroke(head, "preset-crease", leftCreasePoints(HEAD_A), MODEL_ID));
const myCrease = scoped(syntheticInkStroke(head, "my-crease", leftCreasePoints(HEAD_A, 4).map(([x, y]) => [x, y + 0.001] as const), MODEL_ID));
const myMouth = scoped(syntheticInkStroke(head, "my-mouth", [[-0.01, HEAD_A.mouthY - 0.004], [0.01, HEAD_A.mouthY - 0.004]], MODEL_ID));
const presetInk = captureCharacterPresetInk({ document: inkDocument([presetCrease]), parts: ["face:eyes", "face:eye-creases"], scene: head.scene, vrm: head.vrm }).ink;
if (!presetInk) throw new Error("프리셋 펜선을 담지 못했어요.");

function v2Document() {
  const recipe: CharacterRecipe = {
    version: 1,
    slots: Object.fromEntries(CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null])) as unknown as CharacterRecipe["slots"],
    colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
    handSide: "both",
  };
  return createCharacterDocumentV2({
    documentId: "ink-doc", model: { assetId: MODEL_ID, assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-12-03T00:00:00.000Z",
  });
}

/** 얼굴형 「긴 얼굴」 + 눈 · 눈가 주름 펜선을 담은 묶음. */
function bundle(withRecipe = true): CharacterPartPreset {
  const base = createCharacterPartPreset({ presetId: "bundle:eyes", name: "긴 얼굴 눈 묶음", kind: "character-variant", scope: "personal", document: v2Document(), includeColors: false, includeControls: false });
  const slots = [{ slot: "face-shape" as const, selections: [{ entryId: "face-shape:long", entryVersion: "1", providerId: "toonstudio-builtin", catalogRevision: "character-slot-catalog-v1" }] }];
  return { ...base, kind: "bundle", payload: { parts: ["face-shape", "eyes", "eye-creases"], ...(withRecipe ? { slots } : {}), ink: presetInk! } };
}

function useHost() {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const [activeExpressionId, setActiveExpressionId] = useState("");
  const captureRef = useMemo(() => ({ current: { scene: head.scene } }), []);
  return vrmPoserHostFixture({
    activeModelId: MODEL_ID, status: "ready", vrm: head.vrm, captureRef, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState: {}, setWardrobeState: () => undefined, setExpressionWeights, expressionWeights,
    activeExpressionId, setActiveExpressionId,
  });
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("펜선 묶음 프리셋 — 기존 바인딩(호스트 이력)", () => {
  function render() {
    return renderHook(() => {
      const h = useHost();
      const binding = useCharacterShaperBinding(h);
      const [ink, setInk] = useState<CharacterSurfaceInkDocument>(createEmptyCharacterSurfaceInkDocument);
      const inkRef = useRef(ink);
      inkRef.current = ink;
      return { h, binding, ink, setInk, inkRef };
    });
  }

  it("파츠와 펜선을 기록 한 단계로 적용하고 실행 취소 · 다시 실행 한 번에 함께 되돌린다", () => {
    const hook = render();
    const previous = hook.result.current.ink;
    const next = inkDocument([presetCrease]);
    const writes: CharacterSurfaceInkDocument[] = [];
    const ink: CharacterPresetCommitInk = { previous, next, write: (value) => { writes.push(value); hook.result.current.setInk(value); return true; } };
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => { result = hook.result.current.binding.commitPreset(bundle(), v2Document(), { ink }); });
    expect(result).toEqual({ ok: true, reason: null });
    expect(hook.result.current.binding.history.length).toBe(1);
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5);
    expect(hook.result.current.ink).toBe(next);
    act(() => hook.result.current.binding.undo());
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1);
    expect(hook.result.current.ink).toBe(previous);
    expect(hook.result.current.binding.history.length).toBe(0);
    act(() => hook.result.current.binding.redo());
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5);
    expect(hook.result.current.ink).toBe(next);
    expect(writes).toEqual([next, previous, next]);
  });

  it("워크벤치(호스트 이력 모드)의 펜선 적용도 기록 한 단계이고, 실행 취소 한 번에 펜선이 저작 문서에서 함께 돌아간다", async () => {
    const hook = renderHook(() => {
      const h = useHost();
      const binding = useCharacterShaperBinding(h);
      return { h, binding, workbench: useCharacterPlatformWorkbench(h, binding) };
    });
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    const inkIds = () => hook.result.current.workbench.authoring.authority.getSnapshot().document.surfaceInk.layers
      .flatMap((layer) => layer.strokes.map((stroke) => stroke.strokeId.startsWith("preset-ink:") ? "preset" : stroke.strokeId));
    expect(inkIds()).toEqual([]);
    let ok = false;
    act(() => { ok = hook.result.current.workbench.applyPreset(bundle(), "both"); });
    expect(ok).toBe(true);
    expect(hook.result.current.binding.history.length).toBe(1);
    expect(inkIds()).toEqual(["preset"]);
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5);
    act(() => hook.result.current.binding.undo());
    expect(hook.result.current.binding.history.length).toBe(0);
    expect(inkIds()).toEqual([]);
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1);
    act(() => hook.result.current.binding.redo());
    expect(inkIds()).toEqual(["preset"]);
  });

  it("펜선을 쓰지 못하면 파츠 변경도 되돌리고 기록을 남기지 않는다", () => {
    const hook = render();
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => {
      result = hook.result.current.binding.commitPreset(bundle(), v2Document(), {
        ink: { previous: hook.result.current.ink, next: inkDocument([presetCrease]), write: () => false },
      });
    });
    expect(result?.ok).toBe(false);
    expect(result?.reason).toContain("펜선");
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1);
    expect(hook.result.current.binding.history.length).toBe(0);
  });
});

describe("펜선 묶음 프리셋 — V3 문서 바인딩과 워크벤치 선택지", () => {
  function render() {
    return renderHook(() => {
      const h = useHost();
      const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
      const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
      return { h, runtime, workbench };
    });
  }

  async function ready() {
    const hook = render();
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    // 내 펜선: 왼쪽 눈가 주름 한 획과 입 한 획.
    act(() => {
      const current = hook.result.current.workbench.authoring.authority.getSnapshot().document;
      hook.result.current.workbench.authoring.dispatch({
        commandId: "test.ink/seed", label: "내 펜선", source: "user", expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "replace-surface-ink", surfaceInk: inkDocument([myCrease, myMouth]) }],
      });
    });
    return hook;
  }
  const strokeIds = (document: CharacterSurfaceInkDocument) => document.layers.flatMap((layer) => layer.strokes.map((stroke) => stroke.strokeId));

  it("바인딩은 펜선을 같은 문서 명령에 실어 기록 한 단계로 적용하고, 실행 취소 한 번에 둘 다 되돌린다", async () => {
    const hook = await ready();
    const before = hook.result.current.workbench.authoring.snapshot;
    const write = vi.fn(() => true);
    const next = inkDocument([myMouth, presetCrease]);
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => { result = hook.result.current.workbench.binding.commitPreset(bundle(), hook.result.current.workbench.document, { ink: { previous: before.document.surfaceInk, next, write } }); });
    expect(result?.ok).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(before.historyLength + 1);
    expect(strokeIds(hook.result.current.workbench.authoring.snapshot.document.surfaceInk)).toEqual(["my-mouth", "preset-crease"]);
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5));
    act(() => hook.result.current.workbench.binding.undo());
    expect(strokeIds(hook.result.current.workbench.authoring.snapshot.document.surfaceInk)).toEqual(["my-crease", "my-mouth"]);
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1));
  });

  it.each([
    ["replace", ["my-mouth", "preset"]],
    ["keep", ["my-crease", "my-mouth"]],
    ["both", ["my-crease", "my-mouth", "preset"]],
  ] as const)("「%s」 선택지로 적용하면 펜선을 그대로 합치고 실행 취소 한 번에 되돌린다", async (choice, expected) => {
    const hook = await ready();
    const before = hook.result.current.workbench.authoring.snapshot;
    let ok = false;
    act(() => { ok = hook.result.current.workbench.applyPreset(bundle(), choice); });
    expect(ok).toBe(true);
    const after = hook.result.current.workbench.authoring.snapshot;
    expect(after.historyLength).toBe(before.historyLength + 1);
    const ids = strokeIds(after.document.surfaceInk).map((id) => id.startsWith("preset-ink:") ? "preset" : id);
    expect(ids).toEqual(expected);
    if (choice !== "keep") {
      // 같은 모델이라 삼각형 + 무게중심 좌표를 그대로 옮겼다.
      const placed = after.document.surfaceInk.layers[0]!.strokes.find((stroke) => stroke.strokeId.startsWith("preset-ink:"))!;
      expect(placed.anchors.map((anchor) => anchor.triangleIndex)).toEqual(presetCrease.anchors.map((anchor) => anchor.triangleIndex));
      expect(placed.partScope).toEqual({ kind: "face", region: "eye-creases", side: "left" });
      expect(hook.result.current.workbench.notice).toContain("그대로 옮겼어요");
    }
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5));
    act(() => hook.result.current.workbench.binding.undo());
    expect(strokeIds(hook.result.current.workbench.authoring.snapshot.document.surfaceInk)).toEqual(["my-crease", "my-mouth"]);
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1));
  });

  it("펜선만 담은 묶음은 「내 펜선 유지」로 적용할 것이 없다고 알리고, 교체는 펜선만 바꾼다", async () => {
    const hook = await ready();
    const before = hook.result.current.workbench.authoring.snapshot;
    let ok = true;
    act(() => { ok = hook.result.current.workbench.applyPreset(bundle(false), "keep"); });
    expect(ok).toBe(false);
    expect(hook.result.current.workbench.notice).toContain("펜선만");
    act(() => { ok = hook.result.current.workbench.applyPreset(bundle(false), "replace"); });
    expect(ok).toBe(true);
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(before.historyLength + 1);
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1);
  });

  it("커밋 후 새로 장착되는 비얼굴 파츠 메시 위 프리셋 펜선도 needs-reprojection 에서 valid 로 승격한다", async () => {
    const sourceScene = new Scene();
    const sourceRoot = new Group();
    sourceRoot.name = head.vrm.scene.name || "AvatarRoot";
    const garmentMesh = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial());
    garmentMesh.name = "CostumeBlazerMesh";
    sourceRoot.add(garmentMesh);
    sourceScene.add(sourceRoot);
    sourceScene.updateMatrixWorld(true);

    const meshAssetId = characterSurfaceObjectPath(garmentMesh);
    const topologyRevision = characterSurfaceTopologyRevision("src-garment", garmentMesh);
    const anchorBase = {
      meshAssetId, topologyRevision, primitiveIndex: 0, triangleIndex: 0,
      barycentric: [0.6, 0.2, 0.2] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
      skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.7, width: 1,
    };
    const garmentStroke: CharacterSurfaceInkStroke = {
      strokeId: "garment-lapel", meshAssetId, topologyRevision, status: "valid", partScope: { kind: "garment", slot: "top" },
      style: presetCrease.style,
      anchors: [anchorBase, { ...anchorBase, barycentric: [0.2, 0.6, 0.2] as const }],
    };
    const garmentInk = captureCharacterPresetInk({
      document: inkDocument([garmentStroke]), parts: ["garment:top"], scene: sourceScene, vrm: null,
    }).ink;
    expect(garmentInk).not.toBeNull();

    const base = createCharacterPartPreset({
      presetId: "bundle:garment", name: "상의 펜선 묶음", kind: "character-variant", scope: "personal",
      document: v2Document(), includeColors: false, includeControls: false,
    });
    const garmentPreset: CharacterPartPreset = {
      ...base,
      kind: "bundle",
      payload: {
        parts: ["face-shape", "top"],
        slots: [{ slot: "face-shape", selections: [{ entryId: "face-shape:long", entryVersion: "1", providerId: "toonstudio-builtin", catalogRevision: "character-slot-catalog-v1" }] }],
        ink: garmentInk!,
      },
    };

    const dynamicScene = new Scene();
    const clonedHead = createSyntheticInkHead(HEAD_A);
    dynamicScene.add(clonedHead.vrm.scene);
    const attachedGarment = garmentMesh.clone();
    function useAsyncMountHost() {
      const [customColors, setCustomColors] = useState<Record<string, string>>({});
      const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
      const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
      const [activeExpressionId, setActiveExpressionId] = useState("");
      const captureRef = useMemo(() => ({ current: { scene: dynamicScene } }), []);
      const hasAttached = avatarForgeState.face.headHeight > 1.05;
      useEffect(() => {
        if (hasAttached && !clonedHead.vrm.scene.getObjectByName(attachedGarment.name)) {
          clonedHead.vrm.scene.add(attachedGarment);
          clonedHead.vrm.scene.updateMatrixWorld(true);
        } else if (!hasAttached && attachedGarment.parent) {
          attachedGarment.parent.remove(attachedGarment);
        }
      }, [hasAttached]);
      return vrmPoserHostFixture({
        activeModelId: MODEL_ID, status: "ready", vrm: clonedHead.vrm, captureRef, customColors, setCustomColors,
        avatarForgeState, handleAvatarForgeChange, wardrobeMetrics: {}, wardrobeState: {},
        setWardrobeState: () => undefined, setExpressionWeights, expressionWeights,
        activeExpressionId, setActiveExpressionId,
      });
    }

    const hook = renderHook(() => {
      const h = useAsyncMountHost();
      const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
      return useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
    });
    await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
    await waitFor(() => expect(hook.result.current.hostRuntime.pending).toBe(false));
    const before = hook.result.current.authoring.snapshot;

    let ok = false;
    act(() => { ok = hook.result.current.applyPreset(garmentPreset, "replace"); });
    expect(ok).toBe(true);
    await waitFor(() => {
      const promoted = hook.result.current.authoring.snapshot.document.surfaceInk.layers
        .flatMap((layer) => layer.strokes)
        .find((stroke) => stroke.strokeId.startsWith("preset-ink:"));
      expect(promoted?.status).toBe("valid");
    });
    // 승격만 반영하며 추가 undo 단계를 늘리지 않는다.
    expect(hook.result.current.authoring.snapshot.historyLength).toBe(before.historyLength + 1);
  });
});
