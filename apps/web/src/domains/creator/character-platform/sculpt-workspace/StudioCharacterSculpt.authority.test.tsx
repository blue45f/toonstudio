// @vitest-environment jsdom
import { useMemo, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { serializeFullVrmState, type FullVrmState } from "../../vrm/studio-vrm-poser-utils";
import { DEFAULT_VRM_PROP_RIG_METRICS, type VrmPropMetricBone, type VrmPropRigMetrics } from "../../vrm/studio-vrm-prop-rig";
import { createPropInstance, serializeVrmProps, type PropInstance } from "../../vrm/studio-vrm-props";
import { CharacterShaperSavedVariants } from "./CharacterSculptSavedVariants";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterPlatformWorkbenchState } from "../ui/use-character-platform-workbench";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const observed = vi.hoisted(() => ({ binding: null as CharacterShaperBinding | null, workbench: null as CharacterPlatformWorkbenchState | null,
  host: null as CharacterOutputHost | null, loadAdvanced: vi.fn((_name: string) => true), error: vi.fn(),
  rows: new Map<string, string>(), documentLoads: 0, locks: [] as string[][] }));

function rightHandMetrics(): VrmPropRigMetrics {
  const points: Partial<Record<VrmPropMetricBone, readonly [number, number, number]>> = {
    rightLowerArm: [-0.2, 1.1, 0], rightHand: [0, 1.1, 0],
    rightThumbMetacarpal: [0.005, 1.075, 0.005], rightThumbProximal: [0.03, 1.055, 0.01], rightThumbDistal: [0.055, 1.04, 0.012],
  };
  for (const [index, name] of (["Index", "Middle", "Ring", "Little"] as const).entries()) {
    const y = 1.08 - index * 0.012;
    points[`right${name}Proximal`] = [0.015, y, 0];
    points[`right${name}Intermediate`] = [0.045, y, 0];
    points[`right${name}Distal`] = [0.07, y, 0];
  }
  const defaults = DEFAULT_VRM_PROP_RIG_METRICS;
  return { ...defaults, boneWorldPositions: points, missingBones: [],
    handSockets: { ...defaults.handSockets, rightHand: { ...defaults.handSockets.rightHand, source: "measured" } } };
}
// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
  get: async (key: string) => { if (key === "character-shaper:mounted-authority") observed.documentLoads++; return observed.rows.get(`${namespace}/${key}`) ?? null; },
  set: async (key: string, value: string) => { observed.rows.set(`${namespace}/${key}`, value); },
  delete: async (key: string) => { observed.rows.delete(`${namespace}/${key}`); },
}) }) }));
vi.mock("../../vrm/useStudioVrmPoserController", () => ({ useStudioVrmPoserController: () => {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const dialogRef = useRef<HTMLDivElement>(null);
  const documentLockedBonesRef = useRef<readonly string[]>([]);
  const vrm = useMemo(() => ({ scene: new Group() }), []);
  const [vrmPropItems, setVrmPropItems] = useState<PropInstance[]>([]);
  const [selectedVrmPropUid, setSelectedVrmPropUid] = useState<string | null>(null);
  const [savedFullStates, setSavedFullStates] = useState<Record<string, FullVrmState>>({});
  const effectivePropRigMetrics = useMemo(rightHandMetrics, []);
  const activeModelId = "mounted-authority";
  return { activeModelId, status: "ready", vrm, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange, dialogRef, documentLockedBonesRef,
    vrmPropItems, setVrmPropItems, selectedVrmPropUid, setSelectedVrmPropUid, effectivePropRigMetrics, savedFullStates, setSavedFullStates,
    handleLoadFullLocal: observed.loadAdvanced, setError: observed.error,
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
  observed.binding = null; observed.host = null; observed.workbench = null; observed.rows.clear(); observed.documentLoads = 0; observed.locks.length = 0;
  observed.loadAdvanced.mockClear(); observed.error.mockClear();
});

describe("실제 StudioCharacterShaper의 authority 소유", () => {
  it.each([true, false])("전체로 열 때 손 소품 저장 여부(%s)와 선택을 고급 편집 왕복 후에도 한 번에 되돌린다", async held => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const phone = createPropInstance("smartphone", "phone");
    const cup = createPropInstance("mug", "cup");
    const glasses = createPropInstance("glasses", "eyes");
    const bag = createPropInstance("backpack", "bag");
    if (!phone?.rig || !cup || !glasses || !bag) throw new Error("손 소품과 장식이 필요합니다.");
    phone.rig.gripFit = 0.82;
    const saved = held ? [glasses, phone, bag] : [];
    const expected = held ? saved : [glasses, bag];
    const before = [glasses, cup, bag];
    act(() => { observed.host?.setVrmPropItems(saved); });
    act(() => { observed.host?.handleSaveFullLocal(); });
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

  it("다른 원고나 손상된 그립은 거절하고, 유효한 원고와 손 소품만 한 이력으로 복원한다", async () => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const authority = observed.workbench?.authoring.authority;
    const glasses = createPropInstance("glasses", "eyes");
    const cup = createPropInstance("mug", "cup");
    const phone = createPropInstance("smartphone", "phone");
    if (!authority || !glasses || !cup || !phone?.rig) throw new Error("변형 복원 시험에 필요한 원고와 소품이 없습니다.");
    const original = [cup, glasses];
    act(() => {
      observed.host?.setVrmPropItems(original);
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
    expect(authority.getSnapshot().historyLength).toBe(historyLength + 1);
    expect(observed.host?.vrmPropItems).toEqual([phone, glasses]);
    expect(observed.host?.selectedVrmPropUid).toBe(glasses.uid);
    const recolored = { ...glasses, color: "#444466" };
    act(() => { observed.host?.setVrmPropItems([phone, recolored]); });
    act(() => { authority.undo(); });
    expect(authority.getSnapshot().document.output.transparent).toBe(document.output.transparent);
    expect(observed.host?.vrmPropItems).toEqual([cup, recolored]);
    act(() => { authority.redo(); });
    expect(observed.host?.vrmPropItems).toEqual([phone, recolored]);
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
