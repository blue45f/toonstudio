// @vitest-environment jsdom
import { useEffect, useMemo, useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Group, Mesh, MeshBasicMaterial } from "three";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterPrecisionRange } from "../sculpt-workspace/CharacterPrecisionRange";
import { CharacterShaperGarmentSection } from "../sculpt-workspace/CharacterSculptGarmentSection";
import { CharacterShaperInspector } from "../sculpt-workspace/CharacterSculptInspector";
import { StudioVroidShaperProPanel } from "../sculpt-workspace/StudioVroidSculptPanel";
import { CharacterShaperHairInspector } from "../sculpt-workspace/CharacterSculptHairInspector";
import { HairRange } from "../sculpt-workspace/CharacterSculptHairRange";
import { CharacterShaperGenreStarters } from "../sculpt-workspace/CharacterSculptGenreStarters";
import { CharacterShaperSessionSettingsProvider } from "../sculpt-workspace/CharacterSculptSessionSettingsProvider";
import { useCharacterShaperMaterialSettings } from "../sculpt-workspace/character-sculpt-session-settings";
import { CHARACTER_GENRE_STARTERS } from "../sculpt-workspace/character-sculpt-custom-quality";
import { EXPRESSION_PRESETS } from "../../studio-pose-presets";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { listCharacterSlotEntries } from "../sculpt-workspace/character-sculpt-catalog";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { serializeCharacterDocumentV3 } from "../document/character-document-document";
import { createCharacterBundlePreset } from "../presets/character-part-preset";
import { createCharacterPartPresetStore } from "../presets/character-part-preset-store";
import { startCharacterPrecisionGesture } from "./character-precision-gesture";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import { applyWardrobeItemSelection, type WardrobeSlot, type WardrobeEquip, type WardrobeState } from "../../vrm/studio-vrm-wardrobe";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
const availableExpressionActions = [
  { id: "happy", label: "기쁨", name: "happy", tone: "미소" },
  { id: "angry", label: "분노", name: "angry", tone: "화남" },
];
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

function useFixture({ modelId = "unified-authoring", withExpressions = false, withIris = false } = {}) {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [wardrobeState, setWardrobeState] = useState<WardrobeState>({});
  const [activeExpressionId, setActiveExpressionId] = useState(withExpressions ? "neutral" : "");
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const vrm = useMemo(() => {
    const scene = new Group();
    scene.name = modelId;
    if (withIris) scene.add(new Mesh(undefined, new MeshBasicMaterial({ name: "Iris" })));
    const expressionMap = { happy: {}, angry: {}, aa: {}, ih: {}, blinkLeft: {}, lookUp: {}, customSmile: {} };
    return { scene, ...(withExpressions ? { expressionManager: { expressionMap } } : {}) };
  }, [modelId, withExpressions, withIris]);
  const h = vrmPoserHostFixture({ activeModelId: modelId, status: "ready", vrm, customColors, setCustomColors,
    transparentBackground, setTransparentBackground, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState, setWardrobeState,
    equipWardrobeItem: (slot: WardrobeSlot, itemId: string | null) => setWardrobeState((current) => applyWardrobeItemSelection(current, slot, itemId)),
    updateWardrobeEquip: (slot: WardrobeSlot, patch: Partial<WardrobeEquip>) => setWardrobeState((current) => {
      const equip = current[slot];
      return equip ? { ...current, [slot]: { ...equip, ...patch } } : current;
    }),
    setActiveExpressionId, activeExpressionId, setExpressionWeights, expressionWeights,
    handleExpressionPresetSelect: (id: string) => {
      const preset = EXPRESSION_PRESETS.find((entry) => entry.id === id);
      setActiveExpressionId(`preset:${id}`);
      setExpressionWeights({ ...preset?.weights });
    },
  });
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  return { workbench, binding: workbench.binding, runtime, h };
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);
/** Run a synchronous edit, if supplied, before waiting for its projection. */
function waitForProjection(wait: () => Promise<void>) {
  return async (edit?: () => void) => {
    if (edit) act(edit);
    await wait();
  };
}

/** Mount a document and wait for both hydration and host synchronization. */
async function renderReady(initialProps: Parameters<typeof useFixture>[0] = {}) {
  const hook = renderHook(useFixture, { initialProps });
  const current = () => hook.result.current;
  const settle = waitForProjection(async () => {
    await waitFor(() => expect(current().workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(current().workbench.hostRuntime.pending).toBe(false));
  });
  await settle();
  return { ...hook, current, settle };
}

describe("상위 V3 authority와 Shaper의 단일 편집 이력", () => {
  it("추천 헤어는 세 부위와 색을 한 번에 적용하고 세부 수정과 구분해 되돌리고 다시 연다", async () => {
    const { current, settle, unmount } = await renderReady();
    const hair = () => current().h.avatarForgeState.hair;
    const inspector = () => <CharacterShaperHairInspector h={current().h} binding={current().binding} locked={false} />;
    const panel = render(inspector());
    const original = hair();
    const select = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    select("투톤 울프");
    await settle();
    const wolf = hair();
    expect(wolf).toMatchObject({ style: "wolf", replaceOriginal: true, frontPart: "front-asym-bang",
      sidePart: "side-layered", backPart: "back-wolf", sideTint: "#456682", baseColor: "#293343", tipColor: "#81a8b6" });
    panel.rerender(inspector());
    expect(screen.getByRole("button", { name: "투톤 울프" }).getAttribute("aria-pressed")).toBe("true");
    select("투톤 울프");
    expect(current().binding.history.length).toBe(1);
    await settle(() => current().binding.undo());
    expect(hair()).toEqual(original);
    await settle(() => current().binding.redo());
    expect(hair()).toEqual(wolf);
    panel.rerender(inspector());
    fireEvent.click(screen.getByRole("switch", { name: "내 색 유지" }));
    expect(current().binding.history.length).toBe(1);
    select("시스루 단발");
    await settle();
    const bob = hair();
    expect(bob).toMatchObject({ style: "bob", baseColor: wolf.baseColor, tipColor: wolf.tipColor,
      sideTint: wolf.sideTint, gradientPosition: wolf.gradientPosition, shadowColor: wolf.shadowColor });
    expect(bob.frontTint).toBeUndefined();
    panel.rerender(inspector());
    fireEvent.click(screen.getByText("앞·옆·뒷머리 조합"));
    fireEvent.change(screen.getByRole("combobox", { name: "3분할 옆머리 파츠" }), { target: { value: "side-wave" } });
    await settle();
    expect(hair()).toEqual({ ...bob, sidePart: "side-wave" });
    expect(current().binding.history.length).toBe(3);
    await settle(() => current().binding.undo());
    expect(hair()).toEqual(bob);
    panel.rerender(inspector());
    fireEvent.click(screen.getByRole("button", { name: "옆머리 색을 기본색으로" }));
    await settle();
    expect(hair().sideTint).toBeUndefined();
    expect(hair().baseColor).toBe(wolf.baseColor);
    await settle(() => current().binding.undo());
    expect(hair()).toEqual(bob);
    await act(async () => { expect(await current().workbench.authoring.saveNow()).toBe(true); });
    panel.unmount();
    unmount();
    const reopened = await renderReady();
    expect(reopened.result.current.h.avatarForgeState.hair).toEqual(bob);
  });

  it("헤어 교체 미리보기에서 사라진 염색을 원고에서 가져오고 이전 커트는 복사하지 않는다", async () => {
    const { current, settle } = await renderReady();
    const next = listCharacterSlotEntries("hair").find(item => item.id === "hair:long");
    if (!next) throw new Error("헤어 카드 누락");
    const palette = { baseColor: "#432156", tipColor: "#985677", frontTint: "#772233", sideTint: "#334499", backTint: "#334411" };
    await settle(() => current().binding.commitHairParams({ style: "bob", replaceOriginal: true, sidePart: "side-hime", ...palette }, "부위 염색"));
    const before = current().binding.history.length;
    await settle(() => { expect(current().binding.preview?.(next).ok).toBe(true); });
    expect(current().h.avatarForgeState.hair.frontTint).toBeUndefined();
    await settle(() => { expect(current().binding.commitPreview?.(next, { preserveColor: true }).ok).toBe(true); });
    expect(current().binding.history.length).toBe(before + 1);
    expect(current().h.avatarForgeState.hair).toMatchObject({ style: "long", ...palette });
    expect(current().h.avatarForgeState.hair.sidePart).toBeUndefined();
    await settle(() => current().binding.undo());
    expect(current().h.avatarForgeState.hair).toMatchObject({ style: "bob", sidePart: "side-hime", ...palette });
  });

  it("입힌 옷의 색을 직접 바꾼 뒤 실행 취소·다시 실행과 저장을 거쳐도 원고와 화면이 일치한다", async () => {
    const { current, settle, unmount } = await renderReady();
    const shirt = listCharacterSlotEntries("top").find(item => item.id === "top:shirt");
    if (!shirt) throw new Error("셔츠 카드 누락");
    await settle(() => { expect(current().binding.commit(shirt).ok).toBe(true); });
    const original = current().h.wardrobeState.top?.color;
    const before = current().binding.history.length;
    const panel = render(<CharacterShaperGarmentSection h={current().h} slot="top" binding={current().binding} locked={false} />);
    const input = screen.getByRole("textbox", { name: "상의 색 HEX 값" });
    fireEvent.change(input, { target: { value: "#8471B0" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await settle();
    expect(current().binding.history.length).toBe(before + 1);
    expect(current().h.wardrobeState.top?.color).toBe("#8471b0");
    expect(current().workbench.authoring.snapshot.document.look.colors.top).toBe("#8471b0");
    await settle(() => current().binding.undo());
    expect(current().h.wardrobeState.top?.color).toBe(original);
    await settle(() => current().binding.redo());
    expect(current().h.wardrobeState.top?.color).toBe("#8471b0");
    await act(async () => { expect(await current().workbench.authoring.saveNow()).toBe(true); });
    panel.unmount();
    unmount();
    const reopened = await renderReady();
    expect(reopened.current().h.wardrobeState.top).toMatchObject({ itemId: "shirt", color: "#8471b0" });
  });

  it("겉옷 아래 셔츠의 색과 품을 따로 고치고 벗기기와 되돌리기를 한 번씩 적용한다", async () => {
    const { current, settle } = await renderReady();
    const inspector = () => <CharacterShaperGarmentSection h={current().h} slot="top" binding={current().binding} locked={false} />;
    const panel = render(inspector());
    const edit = async (action: () => void) => {
      await settle(action);
      panel.rerender(inspector());
    };
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name, exact: true }));
    const color = (name: string, value: string) => {
      const field = screen.getByRole("textbox", { name: name + " 색 HEX 값" });
      fireEvent.change(field, { target: { value } });
      fireEvent.keyDown(field, { key: "Enter" });
    };
    fireEvent.click(screen.getByText(/겹쳐 입기/u));
    await edit(() => click("셔츠"));
    expect(current().binding.recipe.slots.top).toBe("top:shirt");
    fireEvent.click(screen.getByRole("tab", { name: /겉옷/u }));
    await edit(() => click("가디건"));
    expect(current().h.wardrobeState.top?.itemId).toBe("shirt");
    expect(current().binding.recipe.slots.top).toBe("top:cardigan");
    await edit(() => color("겉옷", "#cc5566"));
    const before = current().binding.history.length;
    await edit(() => color("상의", "#457890"));
    expect(current().h.wardrobeState.outer?.color).toBe("#cc5566");
    expect(current().h.wardrobeState.top?.color).toBe("#457890");
    expect(current().binding.recipe.colors.top).toBe("#cc5566");
    expect(current().binding.history.length).toBe(before + 1);
    await edit(() => click("상의 품 늘리기"));
    expect(current().h.wardrobeState.top?.fit).toBeCloseTo(1.01);
    await edit(() => current().binding.undo());
    expect(current().h.wardrobeState.top?.fit).toBe(1);
    await edit(() => current().binding.redo());
    await edit(() => click("가디건"));
    expect(current().h.wardrobeState.outer).toBeUndefined();
    expect(current().binding.recipe.slots.top).toBe("top:shirt");
    expect(current().binding.recipe.colors.top).toBe("#457890");
    expect(current().h.wardrobeState.top?.fit).toBeCloseTo(1.01);
    await edit(() => current().binding.undo());
    expect(current().h.wardrobeState.outer).toMatchObject({ itemId: "cardigan", color: "#cc5566" });
    expect(current().h.wardrobeState.top).toMatchObject({ itemId: "shirt", color: "#457890", fit: 1.01 });
    await edit(() => current().binding.redo());
    expect(current().h.wardrobeState.outer).toBeUndefined();
  });

  it("미리보기 기본색 대신 원래 입은 상의 색으로 겉옷을 바꾸고 한 단계로 되돌린다", async () => {
    const { current, settle } = await renderReady();
    const top = listCharacterSlotEntries("top").find(item => item.id === "top:tshirt");
    const outer = listCharacterSlotEntries("top").find(item => item.id === "top:hoodie");
    if (!top || !outer) throw new Error("옷 카드 누락");
    await settle(() => { expect(current().binding.commit(top).ok).toBe(true); });
    await settle(() => current().binding.commitColor("top", "#345678"));
    const before = current().binding.history.length;
    await settle(() => { expect(current().binding.preview?.(outer).ok).toBe(true); });
    expect(current().h.wardrobeState.outer?.color).toBe("#374151");
    expect(current().binding.history.length).toBe(before);
    await settle(() => { expect(current().binding.commitPreview?.(outer, { preserveColor: true }).ok).toBe(true); });
    expect(current().binding.previewEntryId).toBeNull();
    expect(current().binding.history.length).toBe(before + 1);
    expect(current().h.wardrobeState.outer).toMatchObject({ itemId: "hoodie", color: "#345678" });
    expect(current().workbench.authoring.snapshot.document.look.colors.top).toBe("#345678");
    await settle(() => current().binding.undo());
    expect(current().h.wardrobeState.top).toMatchObject({ itemId: "tshirt", color: "#345678" });
    await settle(() => current().binding.redo());
    expect(current().h.wardrobeState.outer).toMatchObject({ itemId: "hoodie", color: "#345678" });
  });

  it("색이 없는 부위에 수정키로 적용하려고 하면 미리보기만 취소한다", async () => {
    const { current, settle } = await renderReady();
    const shoes = listCharacterSlotEntries("shoes").find(item => item.id === "shoes:sneakers");
    if (!shoes) throw new Error("신발 카드 누락");
    const before = current().workbench.authoring.snapshot.document;
    await settle(() => { expect(current().binding.preview?.(shoes).ok).toBe(true); });
    await settle(() => { expect(current().binding.commitPreview?.(shoes, { preserveColor: true })).toMatchObject({ ok: false, reason: expect.any(String) }); });
    expect(current().binding.previewEntryId).toBeNull();
    expect(current().workbench.authoring.snapshot.document).toEqual(before);
    expect(current().binding.history.length).toBe(0);
    expect(current().h.wardrobeState.shoes).toBeUndefined();
  });

  it("얼굴과 헤어 드래그를 프레임당 한 번만 모델에 표시하고 놓기·취소·문서 전환을 분리한다", async () => {
    let current: ReturnType<typeof useFixture>;
    function Inspector({ modelId }: { modelId: string }) {
      const fixture = useFixture({ modelId });
      useEffect(() => { current = fixture; }, [fixture]);
      const { binding, h } = fixture;
      const locked = binding.busyReason !== null || binding.previewEntryId != null;
      return <>
        <CharacterPrecisionRange binding={binding} disabled={locked} label="얼굴 폭" editLabel="얼굴 폭"
          min={0.85} max={1.2} step={0.01} defaultValue={1} value={binding.snapshot.forgeFace.headWidth}
          stepForValue={value => ({ kind: "forge-face", face: { headWidth: value } })}
          onCommit={value => binding.commitFaceParams({ headWidth: value }, "얼굴 폭")} />
        <HairRange binding={binding} hair={h.avatarForgeState.hair} limitKey="length" locked={locked}
          onCommit={(key, value) => binding.commitHairParams({ [key]: value }, "헤어 길이")} />
      </>;
    }
    const panel = render(<Inspector modelId="precision-one" />);
    const settled = waitForProjection(() => waitFor(() => expect(current.workbench.authoring.hydrated && !current.workbench.hostRuntime.pending).toBe(true)));
    await settled();
    await settled(() => current.binding.commitHairParams({ style: "bob", replaceOriginal: true }, "단발"));
    const authority = current!.workbench.authoring.authority;
    const baseline = authority.getSnapshot().document;
    const revise = vi.spyOn(authority, "beginPreview");
    const face = screen.getByRole("slider", { name: "얼굴 폭" });
    const hair = screen.getAllByRole("slider").find(slider => slider !== face);
    if (!hair) throw new Error("헤어 길이 조절이 없습니다.");
    const change = (range: HTMLElement, value: number) => fireEvent.change(range, { target: { value: String(value) } });
    act(() => { change(face, 1.04); change(face, 1.08); change(face, 1.12); });
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1.12));
    expect(revise).toHaveBeenCalledTimes(1);
    expect(authority.getSnapshot().document).toBe(baseline);
    expect(face.hasAttribute("disabled")).toBe(false);
    expect(hair.hasAttribute("disabled")).toBe(true);
    fireEvent.keyDown(face, { key: "Escape" });
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1));
    expect(authority.getSnapshot().document).toBe(baseline);
    const length = current!.h.avatarForgeState.hair.length;
    const value = length + 0.1;
    change(hair, value);
    await waitFor(() => expect(current.h.avatarForgeState.hair.length).toBeCloseTo(value));
    expect(authority.getSnapshot().document).toBe(baseline);
    change(hair, value + 0.1);
    fireEvent.pointerUp(hair);
    await settled();
    expect(current!.h.avatarForgeState.hair.length).toBeCloseTo(value + 0.1);
    expect(authority.getSnapshot().historyLength).toBe(2);
    await settled(() => current.binding.undo());
    expect(current!.h.avatarForgeState.hair.length).toBeCloseTo(length);
    change(face, 1.1);
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1.1));
    fireEvent.pointerCancel(face);
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1));
    expect(authority.getSnapshot().historyLength).toBe(1);
    change(face, 1.1);
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1.1));
    const candidate = listCharacterSlotEntries("hair").find(entry => entry.apply.kind === "forge-hair" && entry.apply.hair.style === "long");
    if (!candidate) throw new Error("긴 머리 카드가 없습니다.");
    act(() => {
      authority.cancelPreview();
      current.binding.preview?.(candidate);
    });
    await waitFor(() => expect(authority.getSnapshot().previewCommandId).toBe(`shaper.preview/${candidate.id}`));
    fireEvent.pointerUp(face);
    expect(authority.getSnapshot().previewCommandId).toBe(`shaper.preview/${candidate.id}`);
    await settled(() => authority.cancelPreview());
    fireEvent.keyDown(face, { key: "ArrowRight" });
    fireEvent.keyUp(face, { key: "ArrowRight" });
    await settled();
    expect(current!.binding.snapshot.forgeFace.headWidth).toBe(1.01);
    await settled(() => current.binding.undo());
    change(face, 1.11);
    await waitFor(() => expect(current.h.avatarForgeState.face.headWidth).toBe(1.11));
    panel.rerender(<Inspector modelId="precision-two" />);
    await settled();
    fireEvent.pointerUp(screen.getByRole("slider", { name: "얼굴 폭" }));
    expect(current!.binding.history.length).toBe(0);
    expect(authority.getSnapshot().previewDocument).toBeNull();
  });

  it("마지막 미리보기 값이 문서 검증에서 거절돼도 원고 삽입과 다음 편집을 다시 허용한다", async () => {
    const hook = await renderReady();
    const authority = hook.result.current.workbench.authoring.authority;
    const original = authority.getSnapshot().document;
    const gesture = startCharacterPrecisionGesture<string>(authority, "shaper.precision/test", "색상 편집",
      (base, iris) => ({ ...base, look: { ...base.look, colors: { ...base.look.colors, iris } } }));
    if (!gesture) throw new Error("색상 편집을 시작할 수 없습니다.");
    act(() => { expect(gesture.preview("#3366ff")).toBe(true); });
    expect(hook.result.current.binding.previewEntryId).toBe(gesture.id);
    act(() => gesture.commit("invalid-color"));
    await waitFor(() => expect(hook.result.current.binding.previewEntryId).toBeNull());
    expect(authority.getSnapshot().document).toBe(original);
    expect(authority.getSnapshot().historyLength).toBe(0);
    await hook.settle();
    await hook.settle(() => hook.result.current.binding.commitFaceParams({ headWidth: 1.05 }, "얼굴 폭"));
    expect(hook.result.current.h.avatarForgeState.face.headWidth).toBe(1.05);
  });

  it.each([true, false])("장르를 적용하고 한 번씩 취소·재실행하면 얼굴·헤어·색과 화면 음영이 함께 돌아온다 (눈 색 지원 %s)", async (withIris) => {
    function MaterialControls() {
      const { shaperMaterial, setShaperMaterial } = useCharacterShaperMaterialSettings();
      return <>
        <output>{shaperMaterial.shadePos}</output>
        <button onClick={() => setShaperMaterial(current => ({ ...current, shadePos: 0.21 }))}>사용자 음영</button>
      </>;
    }
    const hook = await renderReady({ modelId: "starter-first", withIris });
    const panel = () => <CharacterShaperSessionSettingsProvider>
      <CharacterShaperGenreStarters binding={hook.result.current.binding} disabled={false} />
      <MaterialControls />
    </CharacterShaperSessionSettingsProvider>;
    const editor = render(panel());
    const update = () => editor.rerender(panel());
    const binding = () => hook.result.current.binding;
    const card = () => screen.getByRole("button", { name: "로판 영애 스타일 바로 적용" });
    const starter = CHARACTER_GENRE_STARTERS[0];
    if (!starter) throw new Error("장르 프리셋이 필요합니다.");
    expect(binding().profile.irisTintable).toBe(withIris);
    fireEvent.click(screen.getByRole("button", { name: "사용자 음영" }));
    const original = hook.result.current.workbench.authoring.snapshot.document;
    fireEvent.click(card());
    await hook.settle();
    update();
    expect(binding().history.length).toBe(1);
    expect(binding().snapshot.forgeFace).toMatchObject(starter.face);
    expect(hook.result.current.h.avatarForgeState.hair).toMatchObject(starter.hair);
    expect(binding().recipe.colors).toMatchObject({ skin: starter.skinHex, iris: withIris ? starter.irisHex : original.look.colors.iris ?? null });
    expect(screen.getByRole("status").textContent).toBe(String(starter.material.shadePos));
    expect(card().getAttribute("aria-pressed")).toBe("true");
    await hook.settle(() => binding().undo());
    update();
    const restored = hook.result.current.workbench.authoring.snapshot.document;
    expect(restored.recipe).toEqual(original.recipe);
    expect(restored.deformation).toEqual(original.deformation);
    expect(restored.look).toEqual(original.look);
    expect(screen.getByRole("status").textContent).toBe("0.21");
    expect(card().getAttribute("aria-pressed")).toBe("false");
    await hook.settle(() => binding().redo());
    update();
    expect(card().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(card());
    expect(binding().history.length).toBe(1);
    const materialOnlyBase = hook.result.current.workbench.authoring.snapshot.document;
    fireEvent.click(screen.getByRole("button", { name: "사용자 음영" }));
    expect(card().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(card());
    expect(binding().history.length).toBe(2);
    expect(hook.result.current.workbench.authoring.snapshot.document).toBe(materialOnlyBase);
    act(() => binding().undo());
    expect(screen.getByRole("status").textContent).toBe("0.21");
    act(() => binding().redo());
    expect(screen.getByRole("status").textContent).toBe(String(starter.material.shadePos));
    expect(hook.result.current.workbench.authoring.snapshot.document).toBe(materialOnlyBase);
    act(() => binding().undo());
    hook.rerender({ modelId: "starter-second", withIris });
    await hook.settle();
    update();
    expect(card().getAttribute("aria-pressed")).toBe("false");
  });

  it("여섯 장르를 차례로 적용해도 캐릭터의 다른 얼굴 수치와 명시적 헤어·눈 팔레트를 유지한다", async () => {
    const hook = await renderReady({ withIris: true });
    act(() => hook.result.current.binding.commitFaceParams({ headDepth: 1.07 }, "사용자 두상 깊이"));
    for (const starter of CHARACTER_GENRE_STARTERS) {
      await hook.settle(() => hook.result.current.binding.genreStarter?.apply(starter));
      const { binding, h } = hook.result.current;
      expect(binding.genreStarter?.matches(starter)).toBe(true);
      expect(h.avatarForgeState.face.headDepth).toBe(1.07);
      expect(h.avatarForgeState.hair).toMatchObject(starter.hair);
      expect(binding.recipe.colors.iris).toBe(starter.irisHex);
    }
    expect(hook.result.current.binding.history.length).toBe(1 + CHARACTER_GENRE_STARTERS.length);
  });

  it("색과 정밀 얼굴을 문서에 먼저 확정하고 호스트 복원·undo·redo는 이력을 추가하지 않는다", async () => {
    const hook = await renderReady();
    act(() => {
      hook.result.current.binding.commitColor("skin", "#123456");
      expect(hook.result.current.workbench.authoring.authority.getSnapshot().document.look.colors.skin).toBe("#123456");
      expect(hook.result.current.h.customColors.body).toBeUndefined();
      hook.result.current.binding.commitFaceParams({ headWidth: 1.12 }, "얼굴 너비");
    });
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBe("#123456"));
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headWidth).toBe(1.12));
    expect(hook.result.current.binding.history.length).toBe(2);
    expect(hook.result.current.runtime.history.length).toBe(0);
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headWidth).toBe(1));
    expect(hook.result.current.h.customColors.body).toBe("#123456");
    act(() => hook.result.current.binding.redo());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.headWidth).toBe(1.12));
    expect(hook.result.current.binding.history.length).toBe(2);
  });

  it("카드 preview/cancel/apply와 V3 palette preview를 실제 호스트에 재생한다", async () => {
    const hook = await renderReady();
    const hair = listCharacterSlotEntries("hair").find((entry) => entry.apply.kind === "forge-hair" && entry.apply.hair.style !== "none");
    if (!hair || hair.apply.kind !== "forge-hair") throw new Error("헤어 fixture 없음");
    const style = hair.apply.hair.style;
    const original = hook.result.current.workbench.authoring.snapshot.document;
    act(() => { expect(hook.result.current.binding.preview?.(hair).ok).toBe(true); });
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).toBe(style));
    expect(hook.result.current.workbench.authoring.snapshot.document).toBe(original);
    act(() => hook.result.current.binding.cancelPreview?.());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).toBe("none"));
    expect(hook.result.current.binding.history.length).toBe(0);
    act(() => { hook.result.current.binding.preview?.(hair); });
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).toBe(style));
    act(() => { expect(hook.result.current.binding.commitPreview?.(hair).ok).toBe(true); });
    expect(hook.result.current.binding.history.length).toBe(1);
    act(() => {
      const a = hook.result.current.workbench.authoring;
      const d = a.authority.getSnapshot().document;
      a.beginPreview({ commandId: "palette/preview", label: "팔레트 미리보기", source: "user", expectedDocumentId: d.documentId, expectedRevision: d.revision,
        operations: [{ kind: "set-color", target: "skin", color: "#abcdef" }] });
    });
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBe("#abcdef"));
    act(() => hook.result.current.binding.cancelPreview?.());
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBeUndefined());
    expect(hook.result.current.runtime.history.length).toBe(0);
    expect(hook.result.current.binding.history.length).toBe(1);
  });

  it("헤어 정밀 수치·복원·비교·초기화가 같은 이력을 사용하고 재오픈 뒤에도 원본이 유지된다", async () => {
    const hook = await renderReady();
    const hair = listCharacterSlotEntries("hair").find((entry) => entry.apply.kind === "forge-hair" && entry.apply.hair.style !== "none");
    if (!hair) throw new Error("헤어 fixture 없음");
    act(() => { hook.result.current.binding.commit(hair); });
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).not.toBe("none"));
    const details = { length: 0.77, volume: 1.13, motionGravity: 0, motionDrag: 1.7, motionStiffness: 0.95,
      frontStrandWidth: 116, sideLength: 91, sideStrandWidth: 86, backLength: 108, backStrandWidth: 103 };
    act(() => hook.result.current.binding.commitHairParams(details, "헤어 정밀 편집"));
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair).toMatchObject(details));
    act(() => hook.result.current.binding.setCompareActive(true));
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).toBe("none"));
    act(() => hook.result.current.binding.setCompareActive(false));
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair).toMatchObject(details));
    expect(hook.result.current.binding.history.length).toBe(2);
    act(() => hook.result.current.binding.resetToBaseline());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair.style).toBe("none"));
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.hair).toMatchObject(details));
    await act(async () => { expect(await hook.result.current.workbench.authoring.saveNow()).toBe(true); });
    hook.unmount();
    const reopened = await renderReady();
    await waitFor(() => expect(reopened.result.current.h.avatarForgeState.hair).toMatchObject(details));
    expect(reopened.result.current.binding.history.length).toBe(0);
    const current = () => reopened.result.current;
    expect(current().binding.hairSettingsChanged).toBe(false);
    act(() => current().binding.commitHairParams({ length: 1.12 }, "헤어 길이"));
    await waitFor(() => expect(current().h.avatarForgeState.hair).toMatchObject({ ...details, length: 1.12 }));
    expect(current().binding.recipe.slots.hair).toBe(current().binding.baselineRecipe.slots.hair);
    expect(current().binding.hairSettingsChanged).toBe(true);
    act(() => current().binding.setCompareActive(true));
    await waitFor(() => expect(current().h.avatarForgeState.hair).toMatchObject(details));
    expect(current().binding.hairSettingsChanged).toBe(true);
    act(() => current().binding.setCompareActive(false));
    await waitFor(() => expect(current().h.avatarForgeState.hair).toMatchObject({ ...details, length: 1.12 }));
    expect(current().binding.history.length).toBe(1);
    act(() => current().binding.undo());
    expect(current().binding.hairSettingsChanged).toBe(false);
  });

  it.each(["slot", "bundle"])("내 헤어 프리셋(%s)을 저장소에서 읽어 부위·색과 수치를 한 단계로 복원한다", async (kind) => {
    const hook = await renderReady();
    const card = listCharacterSlotEntries("hair").find((entry) => entry.id === "hair:bob");
    if (!card) throw new Error("단발 카드가 없습니다.");
    await hook.settle(() => { expect(hook.result.current.binding.commit(card).ok).toBe(true); });
    await hook.settle(() => hook.result.current.binding.commitHairParams({
      length: 1.27, wave: 0.36, replaceOriginal: false, frontPart: "front-curtain", sidePart: "side-hime",
      frontStrandWidth: 111, sideLength: 112, sideStrandWidth: 89, backLength: 94, backStrandWidth: 102,
      sideTint: "#124578", backPart: "back-wolf", gradientSoftness: 0.23, motionGravity: 0.5, motionDrag: 1.4,
    }, "부위별 커트와 색"));
    await hook.settle(() => hook.result.current.binding.commitColor("hairBase", "#ab1234"));
    const saved = hook.result.current.h.avatarForgeState.hair;
    expect(saved).toMatchObject({ style: "bob", replaceOriginal: false, length: 1.27, sideTint: "#124578", baseColor: "#ab1234", motionGravity: 0.5, motionDrag: 1.4 });
    expect(saved).toMatchObject({ frontStrandWidth: 111, sideLength: 112, sideStrandWidth: 89, backLength: 94, backStrandWidth: 102 });
    const selection = hook.result.current.workbench.document.recipe.slots.hair;
    const name = "원본과 함께 보이는 단발";
    await act(async () => {
      const { workbench } = hook.result.current;
      const ok = kind === "slot" ? await workbench.saveSlotPreset("hair", name)
        : await workbench.saveBundlePreset({ name, parts: ["hair"], includeInk: false, scope: "personal" });
      expect(ok).toBe(true);
    });
    const store = createCharacterPartPresetStore();
    await store.refresh();
    const preset = store.getSnapshot().presets.find((item) => item.name === name && item.kind === kind);
    if (!preset) throw new Error("저장한 헤어 프리셋이 없습니다.");

    await hook.settle(() => hook.result.current.binding.commitHairParams({
      style: "long", replaceOriginal: true, accentMode: "inner", accentColor: "#135579", motionGravity: 1.1,
      shadowColor: "#001122", gradientPosition: 0.18, backTint: "#ac1234", baseColor: "#001133",
    }, "다른 긴 머리"));
    await hook.settle(() => hook.result.current.binding.commitFaceParams({ headWidth: 1.12 }, "얼굴 폭"));
    await hook.settle(() => hook.result.current.binding.commitColor("skin", "#ccbb99"));
    const before = hook.result.current;
    expect(before.h.avatarForgeState.hair).toMatchObject({ style: "long", accentMode: "inner", gradientPosition: 0.18, motionGravity: 1.1, motionDrag: 1.4 });
    await hook.settle(() => { expect(before.workbench.applyPreset(preset)).toBe(true); });
    const after = hook.result.current;
    expect(after.workbench.hostRuntime.error).toBeNull();
    expect(after.binding.history.length).toBe(before.binding.history.length + 1);
    expect(after.runtime.history.length).toBe(0);
    expect(after.workbench.document.recipe.slots.hair).toEqual(selection);
    expect(after.h.avatarForgeState.hair).toEqual(saved);
    expect(after.h.avatarForgeState.face.headWidth).toBe(1.12);
    expect(after.h.customColors.body).toBe("#ccbb99");
    await hook.settle(() => after.binding.undo());
    expect(hook.result.current.h.avatarForgeState.hair).toEqual(before.h.avatarForgeState.hair);
    expect(hook.result.current.workbench.document.recipe).toEqual(before.workbench.document.recipe);
    await hook.settle(() => hook.result.current.binding.redo());
    expect(hook.result.current.h.avatarForgeState.hair).toEqual(saved);
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
  });

  it("헤어 설정이 잘못된 묶음은 다른 파츠까지 적용하지 않고 문서와 이력을 보존한다", async () => {
    const hook = await renderReady();
    const { workbench, binding, h } = hook.result.current;
    const preset = createCharacterBundlePreset({ document: workbench.document, name: "얼굴과 헤어", scope: "personal",
      presetId: "hairstyle", parts: ["face-shape", "hair"] });
    const selection = { entryVersion: "1", providerId: "toonstudio", catalogRevision: "character-slot-catalog-v1" };
    for (const [key, value] of [
      ["hair.length", 10], ["hair.curl", "0.2"], ["hair.sideTint", "#xyz"], ["hair.frontPart", "side-hime"],
      ["hair.replaceOriginal", 1], ["hair.style", "unknown"], ["hair.style", "long"], ["hair.unknown", true], ["face.length", 1],
    ] as const) {
      const slots = [
        { slot: "face-shape" as const, selections: [{ ...selection, entryId: "face-shape:long" }] },
        { slot: "hair" as const, selections: [{ ...selection, entryId: "hair:bob", overrides: { [key]: value } }] },
      ];
      act(() => { expect(hook.result.current.workbench.applyPreset({ ...preset, payload: { slots } })).toBe(false); });
      expect(hook.result.current.workbench.notice).toContain("헤어");
      expect(hook.result.current.workbench.documentV3).toBe(workbench.documentV3);
      expect(hook.result.current.binding.history.length).toBe(binding.history.length);
      expect(hook.result.current.h.avatarForgeState).toBe(h.avatarForgeState);
    }
  });

  it("다중 파츠와 팔레트 명령을 순차 재생하며 다른 파츠와 단일 history를 보존한다", async () => {
    const hook = await renderReady();
    const top = listCharacterSlotEntries("top").find((entry) => entry.apply.kind === "wardrobe" && entry.apply.slot === "top" && entry.apply.itemId);
    const bottom = listCharacterSlotEntries("bottom").find((entry) => entry.apply.kind === "wardrobe" && entry.apply.itemId);
    if (!top || !bottom || top.apply.kind !== "wardrobe" || bottom.apply.kind !== "wardrobe") throw new Error("의상 fixture 없음");
    const topId = top.apply.itemId;
    const bottomId = bottom.apply.itemId;
    const selection = (entryId: string) => ({ entryId, entryVersion: "1", providerId: "toonstudio", catalogRevision: "character-slot-catalog-v1" });
    act(() => {
      const a = hook.result.current.workbench.authoring;
      const d = a.authority.getSnapshot().document;
      expect(a.dispatch({ commandId: "multi/parts", label: "상하의와 색상", source: "user", expectedDocumentId: d.documentId, expectedRevision: d.revision,
        operations: [{ kind: "set-slot", slot: "top", selection: selection(top.id) }, { kind: "set-slot", slot: "bottom", selection: selection(bottom.id) },
          { kind: "set-color", target: "top", color: "#aabbcc" }, { kind: "set-color", target: "bottom", color: "#112233" }] }).status).toBe("applied");
    });
    await waitFor(() => expect(hook.result.current.h.wardrobeState.top?.itemId).toBe(topId));
    await waitFor(() => expect(hook.result.current.h.wardrobeState.bottom?.itemId).toBe(bottomId));
    await waitFor(() => expect(hook.result.current.h.wardrobeState.top?.color).toBe("#aabbcc"));
    expect(hook.result.current.h.wardrobeState.bottom?.color).toBe("#112233");
    expect(hook.result.current.binding.history.length).toBe(1);
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.wardrobeState.top).toBeUndefined());
    await waitFor(() => expect(hook.result.current.h.wardrobeState.bottom).toBeUndefined());
    expect(hook.result.current.runtime.history.length).toBe(0);
  });

  it("팔레트 키가 없는 유효한 백업을 복원하면 이전 런타임 색을 제거한다", async () => {
    const hook = await renderReady();
    act(() => hook.result.current.binding.commitColor("skin", "#123456"));
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBe("#123456"));
    const current = hook.result.current.workbench.authoring.snapshot.document;
    await act(async () => {
      expect(await hook.result.current.workbench.authoring.importJson(serializeCharacterDocumentV3({
        ...current, look: { ...current.look, colors: {} },
      }))).toBe(true);
    });
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBeUndefined());
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
    expect(hook.result.current.binding.recipe.colors.skin).toBeNull();
    expect(hook.result.current.binding.history.length).toBe(2);
  });

  it("늦게 끝난 Worker·이전 모델 preview가 새 문서나 이력을 덮어쓰지 않는다", async () => {
    const hook = await renderReady({ modelId: "model-a" });
    const authority = hook.result.current.workbench.authoring.authority;
    const job = authority.beginJob("delayed/job");
    act(() => hook.result.current.binding.commitColor("skin", "#123456"));
    expect(authority.commitJob(job, { commandId: "delayed/commit", label: "늦은 색상", operations: [{ kind: "set-color", target: "skin", color: "#abcdef" }] }).status).toBe("stale");
    const old = authority.getSnapshot().document;
    act(() => { authority.beginPreview({ commandId: "model/preview", label: "이전 모델 미리보기", source: "user", expectedDocumentId: old.documentId, expectedRevision: old.revision,
      operations: [{ kind: "set-color", target: "skin", color: "#aabbcc" }] }); });
    hook.rerender({ modelId: "model-b" });
    await hook.settle();
    expect(hook.result.current.workbench.authoring.authority).not.toBe(authority);
    expect(hook.result.current.workbench.authoring.snapshot.previewDocument).toBeNull();
    expect(hook.result.current.binding.history.length).toBe(0);
    const serialized = serializeCharacterDocumentV3(hook.result.current.workbench.authoring.snapshot.document);
    act(() => { authority.cancelPreview(); });
    expect(serializeCharacterDocumentV3(hook.result.current.workbench.authoring.snapshot.document)).toBe(serialized);
  });

  it("세부 편집에서 표정과 입 모양을 한 번에 바꾸고 실행 취소 후 원고의 선택 표시를 복원한다", async () => {
    let current: ReturnType<typeof useFixture>;
    const updateExpressionWeight = vi.fn();
    function Controls() {
      const fixture = useFixture({ modelId: "expression-controls", withExpressions: true });
      useEffect(() => { current = fixture; }, [fixture]);
      return <StudioVroidShaperProPanel h={{ ...fixture.h, updateExpressionWeight }} binding={fixture.binding} slot="expression" />;
    }
    render(<Controls />);
    const state = () => current;
    const settled = waitForProjection(() => waitFor(() => expect(state().binding.busyReason).toBeNull()));
    const button = (name: string) => screen.getByRole("button", { name });
    const selected = (name: string) => button(name).getAttribute("aria-pressed") === "true";
    const apply = async (name: string) => {
      const before = state().binding.history.length;
      fireEvent.click(button(name));
      await settled();
      expect(state().binding.history.length).toBe(before + 1);
      expect(state().binding.snapshot.expressionWeights).toEqual(state().h.expressionWeights);
    };
    await settled();
    expect(selected("무표정")).toBe(true);
    expect(selected("행복")).toBe(false);
    fireEvent.click(button("무표정"));
    act(() => state().binding.commitExpression?.({
      kind: "expression-patch", weights: { happy: 0.35, unsupported: 0.1 },
    }, "지원하지 않는 표정"));
    expect(state().binding.history.length).toBe(0);
    expect(state().h.expressionWeights).toEqual({});

    const other = { lookUp: 0.25, customSmile: 0.2 };
    await settled(() => state().binding.commitFaceParams({ headWidth: 1.06 }, "얼굴 폭"));
    await settled(() => state().binding.commitExpression?.({ kind: "expression-patch", weights: other }, "시선과 미소"));
    await apply("행복");
    await apply("왼눈 윙크");
    fireEvent.click(screen.getByText("ARKit 립싱크 (aa/ih/ou/ee/oh)"));
    await apply("아 (aa)");
    await apply("화남");
    const preserved = { ...other, blinkLeft: 0.85 };
    expect(state().h.expressionWeights).toEqual({ ...preserved, angry: 0.85, aa: 0.85 });
    await settled(() => state().binding.undo());
    expect(selected("행복")).toBe(true);
    expect(selected("화남")).toBe(false);
    expect(state().h.expressionWeights).toEqual({ ...preserved, happy: 0.85, aa: 0.85 });
    await settled(() => state().binding.redo());
    expect(selected("화남")).toBe(true);
    await apply("무표정");
    expect(selected("무표정")).toBe(true);
    expect(selected("왼눈 윙크")).toBe(true);
    expect(state().h.expressionWeights).toEqual({ ...preserved, aa: 0.85 });
    await apply("이 (ih)");
    expect(state().h.expressionWeights).toEqual({ ...preserved, ih: 0.85 });
    await apply("이 (ih)");
    expect(selected("이 (ih)")).toBe(false);
    expect(state().h.expressionWeights).toEqual(preserved);
    await settled(() => state().binding.undo());
    expect(selected("이 (ih)")).toBe(true);
    expect(state().workbench.authoring.snapshot.document.expression.weights).toEqual({ ...preserved, ih: 0.85 });
    expect(state().h.avatarForgeState.face.headWidth).toBe(1.06);
    expect(updateExpressionWeight).not.toHaveBeenCalled();
  });

  it("표정 믹서는 드래그 취소 시 카드를 유지하고 확정한 세기만 한 단계로 저장해 다시 연다", async () => {
    let current: ReturnType<typeof useFixture>;
    function Mixer() {
      const fixture = useFixture({ modelId: "expression-mixer", withExpressions: true });
      useEffect(() => { current = fixture; }, [fixture]);
      return <CharacterShaperInspector h={{ ...fixture.h, availableExpressionActions }} binding={fixture.binding}
        slot="expression" hoveredEntryId={null} />;
    }
    const panel = render(<Mixer />);
    const settled = waitForProjection(() => waitFor(() => expect(current.binding.busyReason).toBeNull()));
    await settled();
    const joy = listCharacterSlotEntries("expression").find(entry => entry.id === "expression:xf_joy");
    if (!joy) throw new Error("기쁨 카드가 없습니다.");
    await settled(() => { expect(current.binding.commit(joy).ok).toBe(true); });
    const authority = current!.workbench.authoring.authority;
    const original = authority.getSnapshot();
    const slider = screen.getByRole("slider", { name: "기쁨" });
    const change = (value: number) => fireEvent.change(slider, { target: { value: String(value) } });
    const preview = vi.spyOn(authority, "beginPreview");
    act(() => { change(0.65); change(0.45); change(0); });
    await waitFor(() => expect(current.h.expressionWeights).toEqual({}));
    expect(preview).toHaveBeenCalledTimes(1);
    expect(authority.getSnapshot().document).toBe(original.document);
    expect(slider.isConnected).toBe(true);
    fireEvent.pointerCancel(slider);
    await waitFor(() => expect(current.h.expressionWeights).toEqual({ happy: 1 }));
    await settled();
    expect(authority.getSnapshot().historyLength).toBe(original.historyLength);
    expect(authority.getSnapshot().previewDocument).toBeNull();
    change(0.55);
    await waitFor(() => expect(current.h.expressionWeights.happy).toBe(0.55));
    change(0.35);
    fireEvent.pointerUp(slider);
    await settled();
    const committed = authority.getSnapshot();
    expect(committed.historyLength).toBe(original.historyLength + 1);
    expect(committed.document.expression).toEqual({ activeEntryId: null, weights: { happy: 0.35 } });
    expect(committed.document.recipe.slots.expression).toBeUndefined();
    expect(current!.h.expressionWeights).toEqual({ happy: 0.35 });
    await settled(() => current.binding.undo());
    expect(authority.getSnapshot().document.expression).toEqual(original.document.expression);
    expect(current!.binding.recipe.slots.expression).toBe(joy.id);
    await settled(() => current.binding.redo());
    expect(current!.binding.recipe.slots.expression).toBeNull();
    const input = screen.getByRole("textbox", { name: "기쁨 값 입력" });
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.blur(input);
    await settled();
    expect(current!.binding.recipe.slots.expression).toBe(joy.id);
    expect(current!.h.activeExpressionId).toBe("preset:xf_joy");
    await settled(() => current.binding.undo());
    await act(async () => { expect(await current.workbench.authoring.saveNow()).toBe(true); });
    panel.unmount();
    const reopened = await renderReady({ modelId: "expression-mixer", withExpressions: true });
    expect(reopened.result.current.h.expressionWeights).toEqual({ happy: 0.35 });
    expect(reopened.result.current.binding.history.length).toBe(0);
  });

  it("표정 전체 초기화는 이전 원고의 두 채널을 함께 되돌리고 원래 표정 식별자도 복원한다", async () => {
    const { current: state, settle } = await renderReady({ withExpressions: true });
    const base = state().workbench.authoring.snapshot.document;
    const { expression: _card, ...slots } = base.recipe.slots;
    const expression = { activeEntryId: "neutral", weights: { happy: 0.35, angry: 0.2 } };
    await act(async () => {
      const json = serializeCharacterDocumentV3({ ...base, recipe: { ...base.recipe, slots }, expression });
      expect(await state().workbench.authoring.importJson(json)).toBe(true);
    });
    await settle();
    const before = state().binding.history.length;
    render(<CharacterShaperInspector h={{ ...state().h, availableExpressionActions }} binding={state().binding}
      slot="expression" hoveredEntryId={null} />);
    fireEvent.click(screen.getByRole("button", { name: "표정 모두 초기화" }));
    await settle();
    expect(state().binding.history.length).toBe(before + 1);
    expect(state().binding.recipe.slots.expression).toBe("expression:xf_neutral");
    expect(state().h.expressionWeights).toEqual({});
    await settle(() => state().binding.undo());
    expect(state().workbench.authoring.snapshot.document.expression).toEqual(expression);
    expect(state().h.expressionWeights).toEqual(expression.weights);
    expect(state().binding.recipe.slots.expression).toBeNull();
    await settle(() => state().binding.redo());
    expect(state().h.expressionWeights).toEqual({});
    expect(state().workbench.hostRuntime.error).toBeNull();
  });

  it("사용자 미소 가중치는 파생된 중립 카드 초기화에 덮이지 않고 적용·undo·redo된다", async () => {
    const hook = await renderReady({ withExpressions: true });
    const original = hook.result.current.workbench.authoring.snapshot.document;
    const { expression: _card, ...otherSlots } = original.recipe.slots;
    await act(async () => {
      expect(await hook.result.current.workbench.authoring.importJson(serializeCharacterDocumentV3({
        ...original,
        recipe: { ...original.recipe, slots: otherSlots },
        expression: { activeEntryId: "neutral", weights: { happy: 0.2 } },
      }))).toBe(true);
    });
    await waitFor(() => expect(hook.result.current.h.expressionWeights).toEqual({ happy: 0.2 }));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
    expect(hook.result.current.h.activeExpressionId).toBe("neutral");
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.expressionWeights).toEqual({}));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    act(() => hook.result.current.binding.redo());
    await waitFor(() => expect(hook.result.current.h.expressionWeights).toEqual({ happy: 0.2 }));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
  });
});

it("원고 체형과 매트릭스를 저장하고 V3 실행 취소 한 번으로 직전 수동 체형을 복구한다", async () => {
  const { applyBodyMatrixEdit, createDefaultBodyAndHairState } = await import("../sculpt-workspace/studio-webtoon-21-body-and-3part-hair");
  const { current: state, settle } = await renderReady({ modelId: "body-v3" });
  const before = state().h.avatarForgeState;
  const tall = { ...before, proportions: { ...before.proportions, overallHeight: 1.25, armLength: 1.1 } };
  await settle(() => state().binding.commitBodyShape?.(tall, "수동 키 조절"));
  const next = applyBodyMatrixEdit(state().h.avatarForgeState, { ...createDefaultBodyAndHairState(), sliderOffsets: { neckLength: 0.05, chestDepth: 0.35 } });
  const drag = state().binding.startBodyGesture?.();
  if (!drag) throw new Error("체형 드래그를 시작할 수 없습니다.");
  const intermediate = applyBodyMatrixEdit(tall, { ...createDefaultBodyAndHairState(), sliderOffsets: { neckLength: 0.02, chestDepth: 0.1 } });
  act(() => { expect(drag.preview(intermediate)).toBe(true); });
  await waitFor(() => expect(state().binding.previewEntryId).toBe(drag.id));
  expect(state().binding.history.length).toBe(1);
  expect(state().h.avatarForgeState.proportions).toEqual(tall.proportions);
  expect(state().binding.startBodyGesture?.()).toBeNull();
  await settle(() => { drag.commit(next); });
  expect(state().binding.history.length).toBe(2);
  const json = serializeCharacterDocumentV3(state().workbench.authoring.snapshot.document);
  expect(state().h.avatarForgeState.proportions).toMatchObject({ overallHeight: 1.25, armLength: 1.1, neckLength: 1.012, bodyShape: { chestDepth: 0.35 } });
  await settle(() => state().binding.undo());
  expect(state().h.avatarForgeState.proportions).toEqual(tall.proportions);
  expect(state().h.avatarForgeState.bodyMatrix).toBeUndefined();
  await settle(() => state().binding.redo());
  expect(state().h.avatarForgeState.bodyMatrix?.sliderOffsets).toEqual({ neckLength: 0.05, chestDepth: 0.35 });
  await settle(() => state().binding.undo());
  await act(async () => { expect(await state().workbench.authoring.importJson(json)).toBe(true); });
  await settle();
  expect(state().h.avatarForgeState.proportions).toEqual(next.proportions);
  expect(state().h.avatarForgeState.bodyMatrix).toEqual(next.bodyMatrix);
});
