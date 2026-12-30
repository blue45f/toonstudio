// @vitest-environment jsdom
import { useMemo, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCharacterAuthoringDatabase } from "../runtime/__fixtures__/character-authoring-database";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { useStudioVrmPoserBroadcast } from "../../vrm/useStudioVrmPoserBroadcast";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { createDefaultStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { serializeFullVrmState, type FullVrmState } from "../../vrm/studio-vrm-poser-utils";
import { DEFAULT_VRM_PROP_RIG_METRICS, type VrmPropMetricBone, type VrmPropRigMetrics } from "../../vrm/studio-vrm-prop-rig";
import { createPropInstance, serializeVrmProps, type PropInstance } from "../../vrm/studio-vrm-props";
import { characterSelectionWithoutOverrides } from "../application/character-sculpt-document-plan";
import { CharacterShaperSavedVariants } from "./CharacterSculptSavedVariants";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterPlatformWorkbenchState } from "../ui/use-character-platform-workbench";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const observed = vi.hoisted(() => ({ binding: null as CharacterShaperBinding | null, workbench: null as CharacterPlatformWorkbenchState | null,
  onEscapeClose: undefined as (() => void) | undefined,
  host: null as CharacterOutputHost | null, loadAdvanced: vi.fn((_name: string) => true), error: vi.fn(),
  handModel: null as "right" | "both" | null, initialItems: [] as PropInstance[],
  requestStage: vi.fn<StudioVrmPoserHost["handleInsertForBackground"]>(), hasLibrary: false, idleAnimation: false,
  advancedPropEdit: vi.fn(), applyHandPosePreset: vi.fn(), setFingerEdits: vi.fn(),
  rows: new Map<string, string>(), documentLoads: 0, locks: [] as string[][] }));

function handMetrics(): VrmPropRigMetrics {
  const points: Partial<Record<VrmPropMetricBone, readonly [number, number, number]>> = {};
  for (const side of ["right", "left"] as const) {
    if (side === "left" && observed.handModel !== "both") continue;
    const sign = side === "right" ? 1 : -1;
    points[`${side}LowerArm`] = [-0.2 * sign, 1.1, 0];
    points[`${side}Hand`] = [0, 1.1, 0];
    points[`${side}ThumbMetacarpal`] = [0.005 * sign, 1.075, 0.005];
    points[`${side}ThumbProximal`] = [0.03 * sign, 1.055, 0.01];
    points[`${side}ThumbDistal`] = [0.055 * sign, 1.04, 0.012];
    for (const [index, name] of (["Index", "Middle", "Ring", "Little"] as const).entries()) {
      const y = 1.08 - index * 0.012;
      points[`${side}${name}Proximal`] = [0.015 * sign, y, 0];
      points[`${side}${name}Intermediate`] = [0.045 * sign, y, 0];
      points[`${side}${name}Distal`] = [0.07 * sign, y, 0];
    }
  }
  const defaults = DEFAULT_VRM_PROP_RIG_METRICS;
  return { ...defaults, boneWorldPositions: points, missingBones: [],
    handSockets: { rightHand: { ...defaults.handSockets.rightHand, source: "measured" },
      leftHand: observed.handModel === "both" ? { ...defaults.handSockets.leftHand, source: "measured" } : defaults.handSockets.leftHand } };
}
// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => createCharacterAuthoringDatabase(observed.rows, key => {
    if (key === "character-shaper:mounted-authority") observed.documentLoads++;
  }),
}));
vi.mock("../../vrm/useStudioVrmPoserController", () => ({ useStudioVrmPoserController: (_props: unknown, onEscapeClose?: () => void) => {
  observed.onEscapeClose = onEscapeClose;
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const dialogRef = useRef<HTMLDivElement>(null);
  const documentLockedBonesRef = useRef<readonly string[]>([]);
  const vrm = useMemo(() => ({
    scene: new Group(), humanoid: observed.handModel ? { humanBones: { hips: { node: new Group() } } } : undefined,
  }), []);
  const [vrmPropItems, setVrmPropItems] = useState<PropInstance[]>(() => observed.initialItems);
  const [selectedVrmPropUid, setSelectedVrmPropUid] = useState<string | null>(null);
  const [transparentBackground, setTransparentBackground] = useState(false);
  const [savedFullStates, setSavedFullStates] = useState<Record<string, FullVrmState>>({});
  const effectivePropRigMetrics = useMemo(handMetrics, []);
  const activeModelId = "mounted-authority";
  return { activeModelId, status: "ready", vrm, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange, dialogRef, documentLockedBonesRef,
    vrmPropItems, setVrmPropItems, selectedVrmPropUid, setSelectedVrmPropUid, effectivePropRigMetrics, savedFullStates, setSavedFullStates,
    transparentBackground, setTransparentBackground,
    libraryEntries: observed.hasLibrary ? [{ id: activeModelId, source: "sample", name: "원본 인물" }] : [],
    handleInsertForBackground: observed.requestStage, idleAnimation: observed.idleAnimation,
    handleLoadFullLocal: observed.loadAdvanced, setError: observed.error,
    applyHandPosePreset: observed.applyHandPosePreset, setFingerEdits: observed.setFingerEdits,
    addVrmProp: observed.advancedPropEdit, updateVrmProp: observed.advancedPropEdit,
    removeVrmProp(uid: string) {
      observed.advancedPropEdit(uid);
      setVrmPropItems(items => items.filter(item => item.uid !== uid));
      setSelectedVrmPropUid(selected => selected === uid ? null : selected);
    },
    handleSaveFullLocal(characterDocumentV3: string) {
      setSavedFullStates({ 소품: serializeFullVrmState({ modelId: activeModelId, props: serializeVrmProps(vrmPropItems), characterDocumentV3 }) });
      return true;
    },
  };
} }));
vi.mock("./StudioCharacterSculptDialog", () => ({ StudioCharacterShaperDialog: ({ binding, h, onOpenAdvanced }: { binding: CharacterShaperBinding; h: CharacterOutputHost; onOpenAdvanced: () => void }) => {
  observed.binding = binding;
  observed.host = h;
  return <><button type="button" onClick={onOpenAdvanced}>고급 편집 열기</button><CharacterShaperSavedVariants h={h} disabled={false} /></>;
} }));
vi.mock("../../vrm/StudioVrmPoserDialog", () => ({ StudioVrmPoserDialog: ({ h }: { h: StudioVrmPoserHost }) => {
  observed.host = h;
  observed.locks.push([...h.documentLockedBonesRef.current]);
  return <div ref={h.dialogRef}>고급 편집기<div data-studio-vrm-return-slot="true" /></div>;
} }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: ({ controller, binding }: { controller: CharacterPlatformWorkbenchState; binding: CharacterShaperBinding }) => {
  observed.workbench = controller;
  expect(binding).toBe(controller.binding);
  return <span>공유 편집 도구</span>;
} }));

afterEach(() => {
  cleanup();
  observed.onEscapeClose = undefined;
  observed.binding = null; observed.host = null; observed.workbench = null; observed.rows.clear(); observed.documentLoads = 0; observed.locks.length = 0;
  observed.loadAdvanced.mockClear(); observed.error.mockClear();
  observed.handModel = null; observed.initialItems = [];
  observed.requestStage.mockClear(); observed.hasLibrary = false; observed.idleAnimation = false;
  observed.advancedPropEdit.mockClear(); observed.applyHandPosePreset.mockClear(); observed.setFingerEdits.mockClear();
});

it.each(["기본", "고급"])("%s 편집에서 저장이 승인된 뒤에만 가구를 별도 물체로 보낸다", async mode => {
  observed.handModel = "both";
  observed.hasLibrary = true;
  const onOpenBackground = vi.fn();
  render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} onOpenBackground={onOpenBackground} />);
  if (mode === "고급") fireEvent.click(await screen.findByRole("button", { name: "고급 편집 열기" }));
  await waitFor(() => expect(observed.host?.onPlaceWithProp).toBeTypeOf("function"));
  const host = observed.host;
  if (!host?.onPlaceWithProp) throw new Error("가구 배치 동작 누락");
  host.onPlaceWithProp("blender_school_desk");
  expect(observed.requestStage).not.toHaveBeenCalled();
  host.onPlaceWithProp("stage-prop-school-desk");
  expect(observed.requestStage).toHaveBeenCalledTimes(1);
  expect(onOpenBackground).not.toHaveBeenCalled();
  expect(host.vrmPropItems).toEqual([]);
  expect(observed.advancedPropEdit).not.toHaveBeenCalled();
  const [accept, check] = observed.requestStage.mock.calls[0] ?? [];
  if (!accept || !check) throw new Error("저장 전 가구 호환성 검사 누락");
  const scene = createDefaultStudioVrmSceneDocument();
  const blocked = check({ ...scene, appearance: { ...scene.appearance, mannequin: true },
    physics: { ...scene.physics, windStrength: 0.5 } });
  expect(blocked).toContain("원고를 변경하지 않았어요");
  expect(blocked).toContain("중립 데생 인형 보기");
  expect(blocked).toContain("물리 초기화");
  expect(check({ ...scene, sceneProps: [{ id: "chair" }] })).toContain("장면 소품");
  expect(onOpenBackground).not.toHaveBeenCalled();
  const mug = createPropInstance("mug", "held-mug");
  if (!mug) throw new Error("손에 든 머그컵 누락");
  const supported = normalizeStudioVrmSceneDocument({ ...scene, props: serializeVrmProps([mug]) });
  expect(supported.props).toMatchObject({ items: [{ uid: mug.uid }] });
  expect(check(supported)).toBeNull();
  accept("저장한 인물");
  expect(onOpenBackground).toHaveBeenCalledWith("저장한 인물", undefined, undefined, "stage-prop-school-desk");
});

it("대기 동작을 재생하는 동안에는 중간 포즈를 저장하는 가구 배치가 열리지 않는다", async () => {
  observed.handModel = "both";
  observed.hasLibrary = true;
  observed.idleAnimation = true;
  render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} onOpenBackground={vi.fn()} />);
  await waitFor(() => expect(observed.host?.changeHandItem).toBeTypeOf("function"));
  expect(observed.host?.onPlaceWithProp).toBeUndefined();
  expect(observed.requestStage).not.toHaveBeenCalled();
});

it("파일로 내보내는 독립 작업실에는 원고 배치 요청을 연결하지 않는다", async () => {
  observed.handModel = "both";
  observed.hasLibrary = true;
  render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} onOpenBackground={vi.fn()} outputTarget="file" />);
  await waitFor(() => expect(observed.host?.changeHandItem).toBeTypeOf("function"));
  expect(observed.host?.onPlaceWithProp).toBeUndefined();
  expect(observed.requestStage).not.toHaveBeenCalled();
});

async function openHandEditor(initialItems: PropInstance[] = [], measured: "right" | "both" = "both") {
  observed.handModel = measured;
  observed.initialItems = initialItems;
  render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
  await waitFor(() => {
    expect(observed.host?.changeHandItem).toBeTypeOf("function");
    expect(observed.binding?.busyReason).toBeFalsy();
  });
  const authority = observed.workbench?.authoring.authority;
  if (!authority) throw new Error("캐릭터 원고가 없습니다.");
  const change = (side: "left" | "right", item: "pencil" | "smartphone" | null, expected = "applied") => {
    act(() => { expect(observed.host?.changeHandItem?.(side, item)).toBe(expected); });
  };
  return { authority, change };
}

describe("손 포즈에서 소품 쥐기", () => {
  it("기본 편집의 실제 장착 보고는 실패가 바뀔 때만 손 탭에 알리고 호스트와 실행 이력을 유지한다", async () => {
    const { change, authority } = await openHandEditor();
    change("left", "pencil");
    const host = observed.host;
    const item = host?.vrmPropItems[0];
    const report = host?.onLinkedCutPropStatus;
    const files = host?.propFileFailures;
    if (!item || !report || !files) throw new Error("기본 편집의 손 소품 상태가 연결되지 않았습니다.");
    const count = authority.getSnapshot().historyLength;
    const notify = vi.fn();
    const unsubscribe = files.subscribe(notify);
    act(() => {
      report(item.uid, item.propId, "unavailable");
      report(item.uid, item.propId, "ready");
      report(item.uid, item.propId, "unavailable", "asset-load-failed");
      report(item.uid, item.propId, "unavailable", "asset-load-failed");
    });
    expect(notify).toHaveBeenCalledOnce();
    expect(files.getSnapshot()).toEqual([{ uid: item.uid, propId: item.propId }]);
    expect(observed.host).toBe(host);
    expect(authority.getSnapshot().historyLength).toBe(count);
    unsubscribe();
    act(() => report(item.uid, item.propId, "detached"));
    expect(notify).toHaveBeenCalledOnce();
    expect(files.getSnapshot()).toEqual([]);
    act(() => report(item.uid, item.propId, "unavailable", "asset-load-failed"));
    change("left", null);
    expect(files.getSnapshot()).toEqual([]);
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual([item]);
    expect(files.getSnapshot()).toEqual([]);
    expect(observed.host?.onLinkedCutPropStatus).toBe(report);
    expect(observed.host?.propFileFailures).toBe(files);
  });

  it("양손 모드에서 지정한 손만 바꾸고 원고·고급 이력과 분리해 선택까지 한 번씩 되돌린다", async () => {
    // 안경은 원고의 액세서리다. 원고를 연 뒤 호스트에만 추가하면 장식 복원이 먼저 실행된다.
    const glasses = createPropInstance("glasses", "eyes");
    if (!glasses) throw new Error("안경을 준비하지 못했습니다.");
    const { authority, change } = await openHandEditor([glasses]);
    expect(observed.binding?.handSide).toBe("both");
    const fist = findCharacterSlotEntry("hand-pose:fist");
    if (!fist) throw new Error("주먹 카드가 없습니다.");
    act(() => { expect(observed.binding?.commit(fist).ok).toBe(true); });
    await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    act(() => { observed.host?.setSelectedVrmPropUid(glasses.uid); });
    const { document, historyLength } = authority.getSnapshot();
    expect(document.recipe.accessories).toHaveLength(1);
    expect(document.recipe.handPose).toMatchObject({ left: { entryId: fist.id }, right: { entryId: fist.id } });
    expect(observed.binding?.busyReason).toBeFalsy();
    change("left", "pencil");
    const pencil = observed.host?.vrmPropItems[1];
    expect(pencil).toMatchObject({ propId: "pencil", bone: "leftHand", rig: { autoFingerPose: true, anchorId: "writing-grip" } });
    expect(observed.host?.selectedVrmPropUid).toBe(pencil?.uid);
    expect(authority.getSnapshot().historyLength).toBe(historyLength + 1);
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual([glasses]);
    expect(observed.host?.selectedVrmPropUid).toBe(glasses.uid);
    act(() => { observed.binding?.redo(); });
    expect(observed.host?.vrmPropItems).toEqual([glasses, pencil]);
    change("right", "smartphone");
    const phone = observed.host?.vrmPropItems[2];
    expect(phone).toMatchObject({ propId: "smartphone", bone: "rightHand", rig: { autoFingerPose: true } });
    const both = observed.host?.vrmPropItems;
    act(() => { observed.host?.handleSaveFullLocal(); });
    expect(observed.host?.savedFullStates.소품?.props).toEqual(serializeVrmProps(both ?? []));
    change("right", "pencil");
    expect(observed.host?.vrmPropItems[1]).toBe(pencil);
    expect(observed.host?.vrmPropItems[2]).toMatchObject({ propId: "pencil", bone: "rightHand" });
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual(both);
    expect(observed.host?.selectedVrmPropUid).toBe(phone?.uid);
    change("right", null);
    expect(observed.host?.vrmPropItems).toEqual([glasses, pencil]);
    expect(observed.host?.selectedVrmPropUid).toBeNull();
    change("right", null, "unchanged");
    expect(authority.getSnapshot().historyLength).toBe(historyLength + 3);
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual(both);
    expect(observed.host?.selectedVrmPropUid).toBe(phone?.uid);
    expect(authority.getSnapshot().document).toBe(document);
    expect(observed.advancedPropEdit).not.toHaveBeenCalled();
  });

  it("같은 소품을 다시 골라도 수동 보정을 보존하며 두 손으로 쥔 물건과 겹친 손은 건드리지 않는다", async () => {
    const { authority, change } = await openHandEditor();
    const phone = createPropInstance("smartphone", "custom");
    const book = createPropInstance("book", "book");
    if (!phone?.rig || !book?.rig?.secondary) throw new Error("스마트폰과 양손 책이 필요합니다.");
    phone.rig.gripFit = 0.76;
    phone.rig.autoFingerPose = false;
    phone.rotationDeg = [3, 15, -7];
    const manual = [phone];
    const { historyLength } = authority.getSnapshot();
    act(() => { observed.host?.setVrmPropItems(manual); });
    const points = observed.host?.effectivePropRigMetrics.boneWorldPositions;
    if (!points) throw new Error("손가락 실측값이 없습니다.");
    delete points.leftIndexIntermediate;
    change("left", "pencil", "unsupported");
    change("right", "smartphone", "unchanged");
    expect(observed.host?.vrmPropItems).toBe(manual);
    const overlapping = [phone, { ...phone, uid: "second" }];
    act(() => { observed.host?.setVrmPropItems(overlapping); });
    change("right", "pencil", "blocked");
    change("right", null, "blocked");
    expect(observed.host?.vrmPropItems).toBe(overlapping);
    book.rig.secondary.influence = 0;
    const held = [book];
    act(() => { observed.host?.setVrmPropItems(held); });
    change("left", "pencil", "blocked");
    change("right", "smartphone", "blocked");
    change("right", null, "blocked");
    expect(observed.host?.vrmPropItems).toBe(held);
    expect(authority.getSnapshot().historyLength).toBe(historyLength);
  });

  it("현재 선택·세션 밖의 입력을 거절하고 고급 편집에서 나중에 보정한 소품을 보호한다", async () => {
    const { authority, change } = await openHandEditor();
    act(() => { observed.binding?.setHandSide("left"); });
    change("right", "smartphone", "busy");
    change("left", "pencil");
    const previous = observed.host?.changeHandItem;
    const pencil = observed.host?.vrmPropItems[0];
    if (!pencil?.rig || !previous) throw new Error("왼손 연필이 필요합니다.");
    const count = authority.getSnapshot().historyLength;
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const back = await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    expect(observed.host?.changeHandItem).toBeUndefined();
    expect(previous("left", null)).toBe("busy");
    fireEvent.click(back);
    await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    expect(authority.getSnapshot().historyLength).toBe(count);
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual([]);
    expect(observed.host?.selectedVrmPropUid).toBeNull();
    act(() => { observed.binding?.redo(); });
    expect(observed.host?.vrmPropItems).toEqual([pencil]);
    expect(observed.host?.selectedVrmPropUid).toBe(pencil.uid);

    const adjusted = [{ ...pencil, rig: { ...pencil.rig, gripFit: 0.81 } }];
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const afterEdit = await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    act(() => { observed.host?.setVrmPropItems(adjusted); });
    fireEvent.click(afterEdit);
    await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    act(() => { observed.binding?.undo(); });
    expect(authority.getSnapshot().historyLength).toBe(count - 1);
    expect(observed.host?.vrmPropItems).toBe(adjusted);
    expect(observed.host?.selectedVrmPropUid).toBe(pencil.uid);
    const stale = observed.host?.changeHandItem;
    act(() => { authority.replaceDocument(authority.getSnapshot().document); });
    expect(stale?.("left", null)).toBe("busy");
    expect(authority.getSnapshot().historyLength).toBe(0);
  });
});

describe("실제 StudioCharacterShaper의 authority 소유", () => {
  it.each([
    { savedWithGlasses: true, hand: "교체" },
    { savedWithGlasses: false, hand: "교체" },
    { savedWithGlasses: true, hand: "유지" },
    { savedWithGlasses: true, hand: "빈손" },
  ])("직접 붙인 안경만 선택하고 변형 복원·취소·재실행은 손 선택을 지킨다 · 안경 저장 $savedWithGlasses, 손 $hand", async ({ savedWithGlasses, hand }) => {
    const phone = createPropInstance("smartphone", "phone");
    const card = findCharacterSlotEntry("accessory:glasses");
    if (!phone || !card) throw new Error("스마트폰과 안경 카드가 필요합니다.");
    const { authority, change } = await openHandEditor([phone]);
    const toggleGlasses = async () => {
      act(() => { expect(observed.binding?.commit(card).ok).toBe(true); });
      await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    };
    act(() => { observed.host?.setSelectedVrmPropUid(phone.uid); });
    if (!savedWithGlasses) act(() => { observed.host?.handleSaveFullLocal(); });
    await toggleGlasses();
    const glasses = observed.host?.vrmPropItems[1];
    if (!glasses) throw new Error("안경을 장착하지 못했습니다.");
    expect(observed.host?.selectedVrmPropUid).toBe(glasses.uid);
    if (savedWithGlasses) {
      if (hand === "빈손") change("right", null);
      act(() => { observed.host?.handleSaveFullLocal(); });
      await toggleGlasses();
    }
    if (hand !== "유지") change("right", "pencil");
    else act(() => { observed.host?.setSelectedVrmPropUid(phone.uid); });
    const before = observed.host?.vrmPropItems;
    const selected = before?.[0]?.uid;
    expect(observed.host?.selectedVrmPropUid).toBe(selected);
    const count = authority.getSnapshot().historyLength;
    await act(async () => { expect(await observed.host?.handleLoadFullLocal("소품")).toBe(true); });
    const restored = hand === "빈손" ? [glasses] : savedWithGlasses ? [phone, glasses] : [phone];
    const restoredSelection = hand === "빈손" ? null : phone.uid;
    await waitFor(() => expect(observed.host?.vrmPropItems).toEqual(restored));
    expect(observed.host?.selectedVrmPropUid).toBe(restoredSelection);
    expect(authority.getSnapshot().historyLength).toBe(count + 1);
    act(() => { observed.binding?.undo(); });
    await waitFor(() => expect(observed.host?.vrmPropItems).toEqual(before));
    expect(observed.host?.selectedVrmPropUid).toBe(selected);
    act(() => { observed.binding?.redo(); });
    await waitFor(() => expect(observed.host?.vrmPropItems).toEqual(restored));
    expect(observed.host?.selectedVrmPropUid).toBe(restoredSelection);
  });

  it.each([true, false])("전체로 열 때 손 소품 저장 여부(%s)와 선택을 고급 편집 왕복 후에도 한 번에 되돌린다", async held => {
    const phone = createPropInstance("smartphone", "phone");
    const cup = createPropInstance("mug", "cup");
    const glasses = createPropInstance("glasses", "eyes");
    const bag = createPropInstance("backpack", "bag");
    if (!phone?.rig || !cup || !glasses || !bag) throw new Error("손 소품과 장식이 필요합니다.");
    phone.rig.gripFit = 0.82;
    const expected = held ? [glasses, phone, bag] : [glasses, bag];
    const before = [glasses, cup, bag];
    const { authority } = await openHandEditor(expected);
    expect(authority.getSnapshot().document.recipe.accessories).toHaveLength(2);
    act(() => { observed.host?.handleSaveFullLocal(); });
    expect(observed.host?.savedFullStates.소품?.props).toEqual(serializeVrmProps(expected));
    act(() => {
      observed.host?.setVrmPropItems(before);
      observed.host?.setSelectedVrmPropUid(cup.uid);
    });
    const snapshot = () => observed.workbench?.authoring.authority.getSnapshot();
    const count = snapshot()?.historyLength ?? 0;
    const open = () => fireEvent.change(screen.getByRole("combobox", { name: "저장한 변형 열기" }), { target: { value: "소품" } });
    open();
    await waitFor(() => expect(observed.host?.vrmPropItems).toEqual(expected));
    await waitFor(() => expect(observed.host?.variantRequests?.pending).toBeNull());
    expect(observed.host?.selectedVrmPropUid).toBe(held ? phone.uid : null);
    expect(snapshot()?.historyLength).toBe(count + 1);
    open();
    await waitFor(() => expect(observed.host?.variantRequests?.pending).toBeNull());
    expect(snapshot()?.historyLength).toBe(count + 1);
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    fireEvent.click(await screen.findByRole("button", { name: "기본 편집으로 돌아가기" }));
    expect(observed.host?.vrmPropItems).toEqual(expected);
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual(before);
    expect(observed.host?.selectedVrmPropUid).toBe(cup.uid);
    act(() => { observed.binding?.redo(); });
    expect(observed.host?.vrmPropItems).toEqual(expected);
    expect(observed.host?.selectedVrmPropUid).toBe(held ? phone.uid : null);
  });

  it.each(["반대 손 추가", "같은 손 교체", "그립 조절", "같은 UID 이동"])("변형 이력은 고급에서 바꾼 소품과 선택을 지킨다 · %s", async action => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const cup = createPropInstance("mug", "cup");
    const phone = createPropInstance("smartphone", "phone");
    const other = createPropInstance("mug", "other");
    if (!phone?.rig || !cup || !other) throw new Error("손 소품을 준비하지 못했습니다.");
    act(() => { observed.host?.setVrmPropItems([phone]); });
    act(() => { observed.host?.handleSaveFullLocal(); });
    act(() => {
      observed.host?.setVrmPropItems([cup]);
      observed.host?.setSelectedVrmPropUid(cup.uid);
    });
    await act(async () => { expect(await observed.host?.handleLoadFullLocal("소품")).toBe(true); });
    expect(observed.host?.vrmPropItems).toEqual([phone]);
    const redoFirst = action === "반대 손 추가" || action === "같은 UID 이동";
    if (redoFirst) act(() => { observed.binding?.undo(); });
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const back = await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    const edited: PropInstance = redoFirst ? { ...(action === "같은 UID 이동" ? phone : other), bone: "leftHand" }
      : action === "그립 조절" ? { ...phone, rig: { ...phone.rig, gripFit: 0.73 } } : other;
    const after = redoFirst ? [cup, edited] : [edited];
    act(() => {
      observed.host?.setVrmPropItems(after);
      observed.host?.setSelectedVrmPropUid(edited.uid);
    });
    fireEvent.click(back);
    act(() => { if (redoFirst) observed.binding?.redo(); else observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual(action === "반대 손 추가" ? [phone, edited] : after);
    expect(observed.host?.selectedVrmPropUid).toBe(edited.uid);
    act(() => { if (redoFirst) observed.binding?.undo(); else observed.binding?.redo(); });
    expect(observed.host?.vrmPropItems).toEqual(after);
    expect(observed.host?.selectedVrmPropUid).toBe(edited.uid);
  });

  it.each([
    { action: "실행 취소", held: "책", influence: 0.5 },
    { action: "다시 실행", held: "책", influence: 0 },
    { action: "실행 취소", held: "연필", influence: 0 },
    { action: "다시 실행", held: "연필", influence: 0.5 },
  ])("전체 변형 $action 중 고급 편집에서 든 $held 소품과 보조 손을 보호한다", async ({ action, held, influence }) => {
    const book = createPropInstance("book", "book");
    const pencil = createPropInstance("pencil", "pencil");
    if (!book?.rig?.secondary || !pencil) throw new Error("양손으로 든 책과 오른손 연필이 필요합니다.");
    book.rig.secondary.influence = influence;
    const edited = held === "책" ? book : pencil;
    const restored = held === "책" ? pencil : book;
    const redo = action === "다시 실행";
    const saved = redo ? [restored] : [];
    const { authority } = await openHandEditor(saved);
    act(() => { observed.host?.handleSaveFullLocal(); });
    act(() => { observed.host?.setVrmPropItems(redo ? [] : [restored]); });
    await act(async () => { expect(await observed.host?.handleLoadFullLocal("소품")).toBe(true); });
    expect(observed.host?.vrmPropItems).toEqual(saved);
    if (redo) act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const back = await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    const after = [edited];
    act(() => {
      observed.host?.setVrmPropItems(after);
      observed.host?.setSelectedVrmPropUid(edited.uid);
    });
    fireEvent.click(back);
    await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    for (const forward of [redo, !redo]) {
      act(() => { if (forward) observed.binding?.redo(); else observed.binding?.undo(); });
      expect(authority.getSnapshot().canRedo).toBe(!forward);
      expect(observed.host?.vrmPropItems).toEqual(after);
      expect(observed.host?.selectedVrmPropUid).toBe(edited.uid);
    }
  });

  it("두 손에 따로 든 소품 중 고급 편집에서 보정한 손만 남기고 반대 손은 되돌린다", async () => {
    const phone = createPropInstance("smartphone", "phone");
    const pencil = createPropInstance("pencil", "pencil");
    if (!phone || !pencil?.rig) throw new Error("스마트폰과 연필이 필요합니다.");
    pencil.bone = "leftHand";
    await openHandEditor([pencil, phone]);
    act(() => { observed.host?.handleSaveFullLocal(); });
    act(() => { observed.host?.setVrmPropItems([]); });
    await act(async () => { expect(await observed.host?.handleLoadFullLocal("소품")).toBe(true); });
    expect(observed.host?.vrmPropItems).toEqual([pencil, phone]);
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const back = await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    const adjusted = { ...pencil, rig: { ...pencil.rig, deltaPosition: [0.003, 0, 0] as const } };
    act(() => {
      observed.host?.setVrmPropItems([adjusted, phone]);
      observed.host?.setSelectedVrmPropUid(adjusted.uid);
    });
    fireEvent.click(back);
    await waitFor(() => expect(observed.binding?.busyReason).toBeFalsy());
    act(() => { observed.binding?.undo(); });
    expect(observed.host?.vrmPropItems).toEqual([adjusted]);
    expect(observed.host?.selectedVrmPropUid).toBe(adjusted.uid);
    act(() => { observed.binding?.redo(); });
    expect(observed.host?.vrmPropItems).toEqual([adjusted, phone]);
    expect(observed.host?.selectedVrmPropUid).toBe(adjusted.uid);
  });

  it.each([false, true])("고급에서도 다른 원고와 장면의 변형을 거부하고 고급 전용 상태는 그대로 연다 · 장면 복귀 %s", async stage => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} stageReturn={stage ? { check: () => null } : undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const owner = observed.workbench?.authoring;
    const cup = createPropInstance("mug", "cup");
    const phone = createPropInstance("smartphone", "phone");
    if (!owner || !cup || !phone) throw new Error("변형 원고와 손 소품이 필요합니다.");
    const { document } = owner.snapshot;
    const state = serializeFullVrmState({ modelId: document.model.assetId, props: serializeVrmProps([phone]) });
    act(() => {
      observed.host?.setVrmPropItems([cup]);
      observed.host?.setSavedFullStates({
        고급: state,
        현재: { ...state, characterDocumentV3: owner.exportJson() },
        다른원고: { ...state, characterDocumentV3: JSON.stringify({ ...document, documentId: "character-shaper:elsewhere" }) },
        다른모델: { ...state, modelId: "other-model", characterDocumentV3: owner.exportJson() },
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    for (const name of ["다른원고", "다른모델"]) {
      await act(async () => { expect(await observed.host?.handleLoadFullLocal(name)).toBe(false); });
    }
    expect(observed.host?.vrmPropItems).toEqual([cup]);
    expect(observed.loadAdvanced).not.toHaveBeenCalled();
    await act(async () => { expect(await observed.host?.handleLoadFullLocal("현재")).toBe(!stage); });
    expect(observed.host?.vrmPropItems).toEqual([stage ? cup : phone]);
    expect(observed.loadAdvanced).not.toHaveBeenCalled();
    expect(await observed.host?.handleLoadFullLocal("고급")).toBe(true);
    expect(observed.loadAdvanced).toHaveBeenCalledWith("고급");
  });

  it.each([true, false])("같은 UID가 손과 몸 사이를 옮겼으면 전체 변형을 거절한다 · 손에 저장 %s", async savedInHand => {
    const phone = createPropInstance("smartphone", "phone");
    const pencil = createPropInstance("pencil", "pencil");
    const glasses = createPropInstance("glasses", "eyes");
    if (!phone?.rig || !pencil || !glasses) throw new Error("스마트폰과 연필, 안경이 필요합니다.");
    const onBody: PropInstance = { ...phone, bone: "hips", rig: { ...phone.rig, autoFingerPose: false, deltaPosition: [0.013, 0, 0] } };
    const current: PropInstance[] = [glasses, savedInHand ? onBody : phone, { ...pencil, bone: "leftHand" }];
    const { authority } = await openHandEditor(current);
    const { document } = authority.getSnapshot();
    const saved = serializeFullVrmState({
      modelId: document.model.assetId, props: serializeVrmProps([glasses, savedInHand ? phone : onBody]),
      characterDocumentV3: JSON.stringify({ ...document, output: { ...document.output, transparent: !document.output.transparent } }),
    });
    act(() => {
      observed.host?.setSavedFullStates({ 소품: saved });
      observed.host?.setSelectedVrmPropUid(phone.uid);
    });
    const checkRejected = async () => {
      const before = authority.getSnapshot();
      await act(async () => { expect(await observed.host?.handleLoadFullLocal("소품")).toBe(false); });
      expect(authority.getSnapshot()).toBe(before);
      expect(observed.host?.vrmPropItems).toBe(current);
      expect(observed.host?.selectedVrmPropUid).toBe(phone.uid);
      expect(observed.loadAdvanced).not.toHaveBeenCalled();
    };
    await checkRejected();
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    await checkRejected();
  });

  it("다른 원고나 손상된 그립은 거절하고, 유효한 원고와 손 소품만 한 이력으로 복원한다", async () => {
    const glasses = createPropInstance("glasses", "eyes");
    const cup = createPropInstance("mug", "cup");
    const phone = createPropInstance("smartphone", "phone");
    if (!glasses || !cup || !phone?.rig) throw new Error("변형 복원 시험에 필요한 원고와 소품이 없습니다.");
    const original = [cup, glasses];
    const { authority } = await openHandEditor(original, "right");
    // 원고는 안경 착용만 지정한다. 고급 편집에서 따로 바꾼 색은 손 소품 이력으로 덮지 않는다.
    const initial = authority.getSnapshot().document;
    expect(initial.recipe.accessories).toHaveLength(1);
    const accessories = initial.recipe.accessories.map(characterSelectionWithoutOverrides);
    act(() => {
      authority.replaceDocument({ ...initial, recipe: { ...initial.recipe, accessories } });
      observed.host?.setSelectedVrmPropUid(glasses.uid);
    });
    const { document, historyLength } = authority.getSnapshot();
    const next = { ...document, output: { ...document.output, transparent: !document.output.transparent } };
    const restore = async (item: PropInstance, target = next) => {
      const variant = serializeFullVrmState({ modelId: document.model.assetId, characterDocumentV3: JSON.stringify(target), props: serializeVrmProps([item]) });
      act(() => { observed.host?.setSavedFullStates({ 소품: variant }); });
      let result = false;
      await act(async () => { result = await observed.host?.handleLoadFullLocal("소품") === true; });
      return result;
    };
    expect(await restore(phone, { ...next, documentId: "character-shaper:elsewhere" })).toBe(false);
    expect(await restore({ ...phone, rig: { ...phone.rig, gripFit: -0.5 } })).toBe(false);
    expect(await restore({ ...phone, bone: "leftHand" })).toBe(false);
    expect(await restore({ ...phone, uid: glasses.uid })).toBe(false);
    expect(authority.getSnapshot().document).toBe(document);
    expect(authority.getSnapshot().historyLength).toBe(historyLength);
    expect(observed.host?.vrmPropItems).toBe(original);
    expect(observed.host?.selectedVrmPropUid).toBe(glasses.uid);
    expect(await restore(phone)).toBe(true);
    expect(authority.getSnapshot().document.output.transparent).toBe(next.output.transparent);
    expect(observed.host?.transparentBackground).toBe(next.output.transparent);
    expect(authority.getSnapshot().historyLength).toBe(historyLength + 1);
    expect(observed.host?.vrmPropItems).toEqual([phone, glasses]);
    expect(observed.host?.selectedVrmPropUid).toBe(glasses.uid);
    const recolored = { ...glasses, color: "#444466" };
    act(() => { observed.host?.setVrmPropItems([phone, recolored]); });
    act(() => { authority.undo(); });
    expect(authority.getSnapshot().document.output.transparent).toBe(document.output.transparent);
    expect(observed.host?.transparentBackground).toBe(document.output.transparent);
    expect(observed.host?.vrmPropItems).toEqual([cup, recolored]);
    act(() => { authority.redo(); });
    expect(observed.host?.vrmPropItems).toEqual([phone, recolored]);
    expect(observed.workbench?.hostRuntime.error).toBeNull();
    const previous = observed.host;
    act(() => { authority.replaceDocument(document); });
    expect(await previous?.handleLoadFullLocal("소품")).toBe(false);
    expect(authority.getSnapshot().historyLength).toBe(0);
    expect(authority.getSnapshot().document.output.transparent).toBe(document.output.transparent);
  });

  it("고급 편집을 연 채 고정 관절이 바뀌면 첫 화면부터 현재 원고의 회전 잠금만 반영한다", async () => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const authority = observed.workbench?.authoring.authority;
    if (!authority) throw new Error("캐릭터 편집 문서가 없습니다.");
    const before = authority.getSnapshot().document;
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    const fixedControllers = [
      { id: "pin:index", bone: "leftIndexProximal", lockPosition: false, lockRotation: true },
      { id: "pin:foot", bone: "rightFoot", lockPosition: true, lockRotation: false },
    ];
    observed.locks.length = 0;
    act(() => authority.replaceDocument({ ...before, pose: { ...before.pose, fixedControllers } }));
    expect(observed.locks[0]).toEqual(["leftIndexProximal"]);
    observed.locks.length = 0;
    act(() => authority.replaceDocument(before));
    expect(observed.locks[0]).toEqual([]);
  });

  it("편집 직후 닫아도 마지막 색을 원본에 저장한 다음 닫는다", async () => {
    const close = vi.fn();
    render(<StudioCharacterShaper open onClose={close} onInsert={() => true} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const id = observed.workbench?.authoring.snapshot.document.documentId;
    if (!id) throw new Error("저장할 캐릭터가 없습니다.");
    act(() => {
      observed.binding?.commitColor("skin", "#123456");
      observed.host?.onClose();
      expect(close).not.toHaveBeenCalled();
    });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect((await getCharacterDocumentV3Repository().load(id))?.look.colors.skin).toBe("#123456");
  });

  it("장면 편집에서 고급 모드로 전환한 뒤 Esc로 닫아도 미저장 편집의 폐기 여부를 묻는다", async () => {
    const close = vi.fn();
    render(<StudioCharacterShaper open stageReturn={{ check: () => null }} onClose={close} onInsert={() => true} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    act(() => observed.binding?.commitColor("skin", "#123456"));
    await waitFor(() => expect(observed.binding?.history.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    const dialog = await screen.findByText("고급 편집기");
    const keyboard = vrmPoserHostFixture({
      open: true, onClose: close, dialogRef: { current: dialog }, closeButtonRef: { current: null },
      vrm: null, viewportApiRef: { current: null }, captureOperationRef: { current: null },
      texturePaintSnapshotRef: { current: null }, pendingPersistentIkCommandRef: { current: null },
      jointIkTransactionRef: { current: null }, broadcastFocusFrameRef: { current: null },
      broadcastCameraLeaseRef: { current: null }, broadcastMutationLockSnapshotRef: { current: null },
      texturePaintMutationBlockedRef: { current: false }, wardrobeMutationBlockedRef: { current: false },
      sharePoseAbortRef: { current: null }, cancelActiveTexturePaintStroke: vi.fn(),
      persistentIkCaptureIsReady: () => false, vrmPropItems: [], fingerEdits: {},
    });
    function AdvancedKeyboard() {
      useStudioVrmPoserBroadcast(keyboard, observed.onEscapeClose);
      return null;
    }
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const geometry = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => dialog });
    try {
      render(<AdvancedKeyboard />);
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("저장하지 않은 변경"));
      expect(close).not.toHaveBeenCalled();
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(close).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
      if (geometry) Object.defineProperty(document, "elementFromPoint", geometry);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("Dialog와 Workbench가 같은 binding을 받고 고급 편집·닫기 전환에도 하나의 이력을 유지한다", async () => {
    const props = { open: true, onClose: () => undefined, onInsert: () => undefined };
    const view = render(<StudioCharacterShaper {...props} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const authority = observed.workbench?.authoring.authority;
    act(() => observed.binding?.commitColor("skin", "#123456"));
    await waitFor(() => expect(observed.binding?.history.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    fireEvent.click(await screen.findByRole("button", { name: "기본 편집으로 돌아가기" }));
    expect(observed.workbench?.authoring.authority).toBe(authority);
    expect(observed.binding?.history.length).toBe(1);
    view.rerender(<StudioCharacterShaper {...props} open={false} />);
    view.rerender(<StudioCharacterShaper {...props} />);
    expect(observed.workbench?.authoring.authority).toBe(authority);
    act(() => observed.binding?.undo());
    await waitFor(() => expect(observed.binding?.history.length).toBe(0));
    expect(observed.workbench?.authoring.snapshot.document.look.colors.skin).toBeNull();
  });
});
