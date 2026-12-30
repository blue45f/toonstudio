// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioThreeDPreviewPanelStack, type StudioThreeDPreviewPanelStackProps } from "../StudioThreeDPreviewPanelStack";
import { StudioStageCharacterCapture } from "./StudioStageCharacterCapture";
import { studioBg3dUnappliedDraftScopeKey } from "./studio-bg3d-draft-session";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dSharedStageEditorState } from "./studio-bg3d-shared-stage-editor-session";
import { characterStageDestinations, enteringCharacterId, selectedCharacterStage } from "../runtime-leaves/studio-character-stage-entry";
import { createStudioShared3dSceneSessionForStage } from "../runtime-leaves/studio-shared-3d-stage-session";
import { DEFAULT_STUDIO_QUICK_ACTIONS } from "../studio-quick-actions";
import { createStudioShared3dSceneSessionFromElements, type StudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import {
  createStudioShared3dStageDocument, resolveStudioShared3dStageBundleIdForElement,
  type StudioShared3dStageResolution,
} from "../workspace/shared-3d-stage-document";
import { createAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { createPropInstance, serializeVrmProps } from "../vrm/studio-vrm-props";
import { StudioLocalToolImportAuthorityContext } from "../toolchain/studio-local-tool-import-authority";
import { useStudioMutationAuthorityRuntime } from "../studio-cuttoon-editor/runtime/useStudioMutationAuthorityRuntime";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import { planStudioShared3dStageCollectionUpsert } from "../workspace/shared-3d-stage-collection";
import type { EditStageCharacter } from "../runtime-leaves/studio-character-stage-edit";
import { normalizeStudioVrmSceneDocument, createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";

import type { StudioCharacterShaperProps } from "../character-platform/sculpt-workspace/StudioCharacterSculpt";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";
import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import type { StudioShared3dSceneSessionModules } from "../runtime-leaves/studio-shared-3d-scene-session-loader";
import type { ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

interface BackgroundProps {
  onEditStageCharacter?: EditStageCharacter;
  entryFloorProp?: StudioBackground3DProps["entryFloorProp"];
  floorPropDraftId?: StudioBackground3DProps["floorPropDraftId"];
  sharedSceneSession: StudioShared3dSceneSession;
  sharedStageResolution: StudioShared3dStageResolution;
  sharedStageSessionScopeKey: string;
  unappliedDraftOwnerKey: string;
  initialScene?: StudioBg3dSceneDocument;
  operation: "insert" | "update";
  onClose: () => void;
}

const ui = vi.hoisted(() => ({
  shaper: vi.fn<(props: StudioCharacterShaperProps) => void>(),
  background: vi.fn<(props: BackgroundProps) => void>(),
  load: vi.fn<() => Promise<StudioShared3dSceneSessionModules>>(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", async importOriginal => ({
  ...await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>(),
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("../runtime-leaves/studio-shared-3d-scene-session-loader", () => ({
  loadStudioShared3dSceneSessionModules: ui.load,
  StudioBg3dRetainedOwnerRouteBridge: ({ element }: { element: ReactElement | null }) => element,
}));

// 렌더러와 캡처 장치만 교체한다. 원고 세션·배치·선택·출력 요약은 실제 코드를 거친다.
vi.mock("../studio-page-lazy-ui", () => ({
  StudioCharacterShaper: (props: StudioCharacterShaperProps) => {
    ui.shaper(props);
    return <button type="button" onClick={props.onClose}>인물 닫기</button>;
  },
  StudioBackground3D: (props: BackgroundProps) => {
    ui.background(props);
    const session = props.sharedSceneSession;
    const state = createStudioBg3dSharedStageEditorState({
      open: true, operation: props.operation, scopeKey: props.sharedStageSessionScopeKey,
      sceneSession: session, stageResolution: props.sharedStageResolution, initialScene: props.initialScene,
    });
    return (
      <div data-testid="stage" data-selected={state.selectedElementId} data-mutation={state.mutationKind}>
        <StudioStageCharacterCapture h={{
          sharedCharacters: session.characters,
          sharedCharacterCaptureElementIds: session.characters.map(c => c.elementId),
          includeSharedCharactersInCapture: true,
          sharedStageMutationKind: state.mutationKind,
        }} busy={false} />
        <button type="button" onClick={props.onClose}>배경 닫기</button>
      </div>
    );
  },
}));

const png = "data:image/png;base64,iVBORw0KGgo=#same";
const capture = { width: 128, height: 256, pngDataUrl: png, scene: createStudioVrmSceneDocument() };
const modules = { createStudioShared3dSceneSessionFromElements, createStudioShared3dSceneSessionForStage };
const actor = (id: string): ImageEl => ({
  type: "image", id, name: id, x: 0, y: 0, width: 128, height: 256, rotation: 0, src: png, vrmScene: capture.scene,
});
const scene: ImageEl = {
  ...actor("city"), name: "거리", src: "city.png", vrmScene: undefined,
  bg3dLtBundleId: "city-bundle", bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
};

function pageWithCast(): PageState {
  const elements = [scene, { ...actor("lead"), hidden: true }, actor("extra")];
  const shared3dStage = createStudioShared3dStageDocument({
    elements, backgroundBundleId: "city-bundle", characterElementIds: ["lead"], hiddenByStageElementIds: ["lead"],
  });
  if (!shared3dStage) throw new Error("배경과 인물을 연결하지 못했어요.");
  return { id: "page", bg: "#fff", bgGrad: null, canvasH: 960, elements, shared3dStage };
}

interface HarnessProps {
  initialPage: PageState;
  editedId?: string;
  documentKey?: string;
  authUserId?: string | null;
  inserted?: string[];
  reject?: boolean;
  delayOpen?: boolean;
  forcedClose?: boolean;
  master?: boolean;
  startOnStage?: boolean;
  onSaved?: () => void;
}

function Harness({ initialPage, editedId, documentKey = "draft", inserted = ["guest"],
  reject, delayOpen, forcedClose, master, authUserId = null, startOnStage, onSaved }: HarnessProps) {
  const [page, setPage] = useState(initialPage);
  const [editing, setEditing] = useState(editedId);
  const [editingSrc, setEditingSrc] = useState(editedId ? png : undefined);
  const [shaperOpen, setShaperOpen] = useState(!startOnStage);
  const [bgOpen, setBgOpen] = useState(Boolean(startOnStage));
  const [bgId, setBgId] = useState<string | undefined>(startOnStage ? scene.id : undefined);
  const [initialScene, setInitialScene] = useState(startOnStage ? scene.bg3dScene : undefined);
  const handlers: StudioThreeDPreviewPanelStackProps["stableHandlers"] = {
    insertVrmResult: result => {
      if (reject) return false;
      onSaved?.();
      const next = (id: string): ImageEl => ({ ...actor(id), src: result.pngDataUrl, vrmScene: result.scene });
      setPage(current => ({
        ...current,
        elements: editing ? current.elements.map(el => el.id === editing ? next(editing) : el)
          : [...current.elements, ...inserted.map(next)],
      }));
      return true;
    },
    addPage: vi.fn(), commitShotTag: vi.fn(), deletePage: vi.fn(), duplicatePage: vi.fn(),
    captureTimelapseStep: vi.fn(), executeQuickAction: vi.fn(), handleTimelapseRecordingEnd: vi.fn(),
    handleTimelapseRecordingStart: vi.fn(), insertBg3dResult: vi.fn(), insertMannequinResult: vi.fn(),
    patchPageReview: vi.fn(), setCurrentPageId: vi.fn(), useBg3dFrameAsAiMethodReference: vi.fn(),
  };
  return (
    <>
      <button type="button" onClick={() => setPage({ ...page, elements: page.elements.map(el =>
        el.id === "extra" ? { ...el, locked: true } : el) })}>원본 잠금</button>
      <button type="button" onClick={() => setPage({ ...page, elements: page.elements.map(el =>
        el.id === "extra" && el.type === "image" ? { ...el, src: "another.png" } : el) })}>원본 이미지 변경</button>
      <button type="button" onClick={() => setPage({ ...page, elements: page.elements.map(el =>
        el.id === "extra" ? actor("extra") : el) })}>원본 교체</button>
      <button type="button" onClick={() => setEditing("extra")}>편집 전환</button>
      <button type="button" onClick={() => { setEditing(editedId ?? "guest"); setShaperOpen(true); }}>같은 인물 편집</button>
      <button type="button" onClick={() => setBgOpen(true)}>배경 열기</button>
      <button type="button" onClick={() => setPage({ ...page, elements: page.elements.filter(el => el.id !== scene.id) })}>배경 삭제</button>
      <button type="button" onClick={() => setPage({ ...page, elements: [...page.elements, actor("later")] })}>동일 이미지 복제</button>
      <StudioThreeDPreviewPanelStack
        studioAuthUserId={authUserId} activePage={page} currentPageId={page.id} pages={[page]} cutDocumentKey={documentKey} masterEditMode={Boolean(master)}
        elementById={new Map(page.elements.map(el => [el.id, el]))} stableHandlers={handlers}
        characterShaperOpen={shaperOpen && !forcedClose} setCharacterShaperOpen={setShaperOpen}
        poserInitialElementId={editing} setPoserInitialElementId={setEditing} poserInitialDataUrl={editingSrc}
        poserSeedPropId={null} setPoserInitialDataUrl={setEditingSrc} poserVrmOpen={false} setPoserVrmOpen={vi.fn()}
        bg3dOpen={bgOpen && !delayOpen} setBg3dOpen={setBgOpen} bg3dInitialScene={initialScene}
        bg3dInitialDataUrl={undefined} setBg3dInitialDataUrl={vi.fn()} setBg3dInitialScene={setInitialScene}
        setBg3dInitialElementId={setBgId} bg3dOperation={bgId ? "update" : "insert"}
        bg3dTargetBundleId={resolveStudioShared3dStageBundleIdForElement(page.elements, bgId)} bg3dSelectedCut={undefined}
        bg3dSeedTemplateId={null} bg3dSeedPrimitiveKind={null} bg3dBatchRecoveryScope={null}
        validateRecoveryAccess={vi.fn()} onSeedObjectInsertConsumed={vi.fn()} composeWorkAssetPreviewPage={p => p}
        title="원고" isMobile={false} pageReviewOpen={false} pagesHi={0} pagesHistory={[]}
        pageDnd={{ dragIndex: null, dropSlot: null, itemProps: vi.fn(), indicatorFor: vi.fn() }}
        mannequinPoserOpen={false} setMannequinPoserOpen={vi.fn()} setPageReviewOpen={vi.fn()}
        quickActionsAnchor={{ x: 0, y: 0 }} quickActionsDisabledActions={new Set()} quickActionsOpen={false}
        quickActionsPreferences={DEFAULT_STUDIO_QUICK_ACTIONS} setQuickActionsPreferences={vi.fn()} setQuickActionsOpen={vi.fn()}
        storyboardGridOpen={false} setStoryboardGridOpen={vi.fn()} timelapseOpen={false} setTimelapseOpen={vi.fn()}
      />
    </>
  );
}

const shaper = () => ui.shaper.mock.lastCall![0];
const session = () => ui.background.mock.lastCall![0].sharedSceneSession;
const cast = () => session().characters.map(c => c.elementId);

async function place(destination?: string, floorPropId?: string, ensemble?: StudioCharacterStageCast) {
  const callbacks = shaper();
  // 삽입이 먼저 렌더된 경우에도 삽입 직전 ID와 같은 요청의 콜백을 사용해야 한다.
  await act(async () => { expect(await callbacks.onInsert(capture)).toBe(true); });
  await act(async () => {
    callbacks.onClose();
    callbacks.onOpenBackground?.(png, destination, ensemble, floorPropId);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ui.load.mockResolvedValue(modules);
});
afterEach(cleanup);

describe("원고 캐릭터를 배경 장면으로 전달", () => {
  it.each(["school-desk", "vending-machine", "neon-bench", "rune-chest"])(
    "%s는 삽입 승인을 기다리고 소비 후에도 같은 새 장면과 주연을 유지한다", async name => {
      const page = pageWithCast();
      const view = render(<Harness initialPage={page} delayOpen />);
      const id = "stage-prop-" + name;
      await place(undefined, id);
      expect(ui.background).not.toHaveBeenCalled();
      view.rerender(<Harness initialPage={page} />);
      const stage = await screen.findByTestId("stage");
      const sent = ui.background.mock.lastCall?.[0];
      const request = sent?.entryFloorProp;
      if (!sent || !request) throw new Error("소품 전달 누락");
      expect(request.id).toBe(id);
      expect(sent.floorPropDraftId).toBe(id);
      const draftKey = studioBg3dUnappliedDraftScopeKey(sent);
      expect(draftKey).toBeTruthy();
      expect(cast()).toEqual(["guest"]);
      expect(session().enteringCast).toBeUndefined();
      expect(session().characters[0]?.scene).toEqual(capture.scene);
      expect(sent.sharedStageSessionScopeKey).not.toBe(JSON.stringify({ pageId: page.id, backgroundBundleId: null, operation: "insert" }));
      act(request.onConsumed);
      const current = ui.background.mock.lastCall?.[0];
      expect(current?.entryFloorProp).toBeUndefined();
      expect(current?.floorPropDraftId).toBe(id);
      expect(current && studioBg3dUnappliedDraftScopeKey(current)).toBe(draftKey);
      expect(current?.sharedStageSessionScopeKey).toBe(sent.sharedStageSessionScopeKey);
      expect(current?.sharedSceneSession).toBe(sent.sharedSceneSession);
      expect(screen.getByTestId("stage")).toBe(stage);
      expect(stage.getAttribute("data-selected")).toBe("guest");
      fireEvent.click(screen.getByText("배경 닫기"));
      fireEvent.click(screen.getByText("배경 열기"));
      expect(ui.background.mock.lastCall?.[0].entryFloorProp).toBeUndefined();
      expect(ui.background.mock.lastCall?.[0].floorPropDraftId).toBeUndefined();
      expect(ui.background.mock.lastCall?.[0].sharedStageSessionScopeKey).not.toBe(sent.sharedStageSessionScopeKey);
    },
  );

  it.each(["원본 잠금", "원본 이미지 변경"])("%s 뒤 같은 인물을 복원해도 가구 요청은 다시 보내지 않고 초안 키만 유지한다", async change => {
    render(<Harness initialPage={pageWithCast()} editedId="extra" />);
    const id = "stage-prop-school-desk";
    await place(undefined, id);
    const initial = ui.background.mock.lastCall?.[0];
    if (!initial?.entryFloorProp) throw new Error("인물 옆 배치 요청 누락");
    const key = studioBg3dUnappliedDraftScopeKey(initial);
    expect(key).toBeTruthy();
    fireEvent.click(screen.getByText(change));
    if (change === "원본 잠금") expect(ui.background.mock.lastCall?.[0].entryFloorProp).toBeUndefined();
    else expect(screen.queryByTestId("stage")).toBeNull();
    ui.background.mockClear();
    fireEvent.click(screen.getByText("원본 교체"));
    const restored = ui.background.mock.lastCall?.[0];
    expect(restored?.floorPropDraftId).toBe(id);
    expect(restored && studioBg3dUnappliedDraftScopeKey(restored)).toBe(key);
    expect(ui.background.mock.calls.every(([props]) => !props.entryFloorProp)).toBe(true);
    fireEvent.click(screen.getByText("배경 닫기"));
    fireEvent.click(screen.getByText("같은 인물 편집"));
    await place(undefined, id);
    expect(ui.background.mock.lastCall?.[0].entryFloorProp?.id).toBe(id);
  });

  it("인물 세션을 처음 불러오는 동안에는 아직 전달하지 않은 배치 요청을 소비하지 않는다", async () => {
    let finish: (value: StudioShared3dSceneSessionModules) => void = () => { throw new Error("세션 요청 누락"); };
    ui.load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<Harness initialPage={pageWithCast()} editedId="extra" />);
    const id = "stage-prop-neon-bench";
    await place(undefined, id);
    expect(ui.background).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("동일 이미지 복제"));
    await act(async () => { finish(modules); });
    expect(ui.background.mock.lastCall?.[0].entryFloorProp?.id).toBe(id);
  });

  it("같은 인물과 소품을 다시 보내도 앞선 장면의 완료 신호가 새 요청을 지우지 않는다", async () => {
    render(<Harness initialPage={pageWithCast()} />);
    const id = "stage-prop-vending-machine";
    await place(undefined, id);
    const first = ui.background.mock.lastCall?.[0];
    if (!first?.entryFloorProp) throw new Error("첫 요청 누락");
    fireEvent.click(screen.getByText("배경 닫기"));
    fireEvent.click(screen.getByText("같은 인물 편집"));
    await place(undefined, id);
    const next = ui.background.mock.lastCall?.[0];
    if (!next?.entryFloorProp) throw new Error("다음 요청 누락");
    expect(next.sharedStageSessionScopeKey).not.toBe(first.sharedStageSessionScopeKey);
    expect(next.sharedSceneSession.enteringElementId).toBe(first.sharedSceneSession.enteringElementId);
    expect(studioBg3dUnappliedDraftScopeKey(next)).toBe(studioBg3dUnappliedDraftScopeKey(first));
    act(first.entryFloorProp.onConsumed);
    expect(ui.background.mock.lastCall?.[0].entryFloorProp).toBe(next.entryFloorProp);
    act(next.entryFloorProp.onConsumed);
    expect(ui.background.mock.lastCall?.[0].entryFloorProp).toBeUndefined();
    const consumed = ui.background.mock.lastCall?.[0];
    expect(consumed && studioBg3dUnappliedDraftScopeKey(consumed)).toBe(studioBg3dUnappliedDraftScopeKey(first));
    fireEvent.click(screen.getByText("배경 닫기"));
    fireEvent.click(screen.getByText("같은 인물 편집"));
    await place(undefined, "stage-prop-neon-bench");
    const changed = ui.background.mock.lastCall?.[0];
    expect(changed?.floorPropDraftId).toBe("stage-prop-neon-bench");
    expect(changed && studioBg3dUnappliedDraftScopeKey(changed)).not.toBe(studioBg3dUnappliedDraftScopeKey(first));
  });

  it.each(["기존 장면", "출연진", "미등록 소품", "원본 교체"])("%s 요청에 새 바닥 소품을 섞지 않는다", async reason => {
    if (reason === "원본 교체") {
      ui.load.mockResolvedValueOnce({ ...modules,
        createStudioShared3dSceneSessionForStage: (...args) => {
          const current = createStudioShared3dSceneSessionForStage(...args);
          return { ...current, characters: current.characters.map(item => ({ ...item, runtimeKey: "another-model" })) };
        },
      });
    }
    render(<Harness initialPage={pageWithCast()} />);
    const ensemble: StudioCharacterStageCast = {
      lead: { position: [0, 0, 0], rotationY: 0 },
      guests: [{ modelId: "partner", position: [1, 0, 0], rotationY: 0, poseId: "relaxed-stand" }],
    };
    await place(reason === "기존 장면" ? "city" : undefined,
      reason === "미등록 소품" ? "stage-prop-desk-set" : "stage-prop-rune-chest",
      reason === "출연진" ? ensemble : undefined);
    expect(screen.getByTestId("stage").getAttribute("data-selected")).toBe("guest");
    expect(ui.background.mock.lastCall?.[0].entryFloorProp).toBeUndefined();
    if (reason === "기존 장면") expect(cast()).toEqual(["lead", "guest"]);
    if (reason === "출연진") expect(session().enteringCast).toEqual(ensemble);
  });

  it("승인 전과 거절 후에는 네온 벤치 요청으로도 장면을 열 수 없다", async () => {
    render(<Harness initialPage={pageWithCast()} reject />);
    const callbacks = shaper();
    const open = () => callbacks.onOpenBackground?.(png, undefined, undefined, "stage-prop-neon-bench");
    act(open);
    await act(async () => { expect(await callbacks.onInsert(capture)).toBe(false); });
    act(open);
    expect(ui.load).not.toHaveBeenCalled();
    expect(ui.background).not.toHaveBeenCalled();
  });

  it("잠긴 그룹의 인물도 장면에 유지하되 새 인물만 움직일 수 있다", async () => {
    const page = pageWithCast();
    const groups = [{ id: "folder", name: "고정 배역", locked: true }];
    const elements = page.elements.map(el => el.id === "lead" ? { ...el, groupId: "folder" } : el);
    render(<Harness initialPage={{ ...page, groups, elements }} />);
    await place("city");
    expect(session().characters.map(c => [c.elementId, Boolean(c.locked)])).toEqual([
      ["lead", true], ["guest", false],
    ]);
    expect(page.elements[1]).not.toHaveProperty("locked");
  });

  it("기존 배경의 배치를 유지하고 같은 PNG를 쓴 새 인물 한 명만 선택한다", async () => {
    const page = pageWithCast();
    render(<Harness initialPage={page} />);
    expect(shaper().stageDestinations).toEqual([{ id: "city", label: "거리" }]);
    await place("city");
    expect(cast()).toEqual(["lead", "guest"]);
    const stage = screen.getByTestId("stage");
    expect(stage.getAttribute("data-selected")).toBe("guest");
    expect(stage.getAttribute("data-mutation")).toBe("relink");
    expect(screen.getByRole("status").textContent).toBe("원고 인물 2명 포함");
    const original = createStudioShared3dSceneSessionForStage(page.shared3dStage, page.elements, "city-bundle");
    expect(session().characters[0]).toEqual(original.characters[0]);
    fireEvent.click(screen.getByText("동일 이미지 복제"));
    expect(cast()).toEqual(["lead", "guest"]);
    fireEvent.click(screen.getByText("배경 닫기"));
    fireEvent.click(screen.getByText("배경 열기"));
    expect(session().enteringElementId).toBeUndefined();
  });

  it("배경 열림 상태가 한 번 늦게 반영돼도 새 장면에는 요청한 인물만 보낸다", async () => {
    const page = pageWithCast();
    const view = render(<Harness initialPage={page} delayOpen />);
    await place();
    expect(ui.background).not.toHaveBeenCalled();
    view.rerender(<Harness initialPage={page} />);
    await screen.findByTestId("stage");
    expect(cast()).toEqual(["guest"]);
    expect(session().enteringElementId).toBe("guest");
  });

  it("기존 레이어 재편집은 같은 PNG를 쓰는 다른 레이어를 건드리지 않는다", async () => {
    render(<Harness initialPage={pageWithCast()} editedId="lead" />);
    await place("city");
    expect(cast()).toEqual(["lead"]);
    expect(session().enteringElementId).toBe("lead");
    expect(screen.getByTestId("stage").getAttribute("data-mutation")).toBe("refresh");
  });

  it.each([[], ["extra"], ["guest", "guest"], ["guest", "another"]].map(inserted => ({ inserted })))(
    "수락했어도 새 인물이 없거나 모호하면 다른 원고 인물로 대체하지 않는다 ($inserted)", async ({ inserted }) => {
      render(<Harness initialPage={pageWithCast()} inserted={inserted} />);
      await place();
      expect(ui.background).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toContain("연결하지 못했어요");
    },
  );

  it("이전에 고른 배경이 사라졌다면 새 배경으로 바꾸지 않는다", async () => {
    render(<Harness initialPage={pageWithCast()} />);
    fireEvent.click(screen.getByText("배경 삭제"));
    await place("city");
    expect(ui.load).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("삽입 거절·취소 뒤 같은 PNG로 열린 늦은 요청을 버린다", async () => {
    render(<Harness initialPage={pageWithCast()} reject />);
    const callbacks = shaper();
    await act(async () => { expect(await callbacks.onInsert(capture)).toBe(false); });
    act(() => callbacks.onOpenBackground?.(png));
    fireEvent.click(screen.getByText("인물 닫기"));
    act(() => callbacks.onOpenBackground?.(png));
    expect(ui.load).not.toHaveBeenCalled();
  });

  it.each(["닫기", "편집 전환", "다른 원고", "마스터 전환"])("%s 이후 이전 화면의 완료 콜백이 새 화면을 닫거나 열지 않는다", async change => {
    const page = pageWithCast();
    const view = render(<Harness initialPage={page} />);
    const stale = shaper();
    await act(async () => { await stale.onInsert(capture); });
    if (change === "편집 전환") fireEvent.click(screen.getByText("편집 전환"));
    else view.rerender(<Harness initialPage={page} forcedClose={change === "닫기"}
      master={change === "마스터 전환"} documentKey={change === "다른 원고" ? "other" : "draft"} />);
    act(() => { stale.onClose(); stale.onOpenBackground?.(png, "city"); });
    expect(ui.load).not.toHaveBeenCalled();
    if (change !== "닫기") expect(screen.getByText("인물 닫기")).toBeTruthy();
  });

  it("삽입 승인 없이 닫거나 승인된 PNG와 다른 요청이 오면 배경을 열지 않는다", async () => {
    render(<Harness initialPage={pageWithCast()} />);
    const callbacks = shaper();
    act(() => callbacks.onOpenBackground?.(png, "city"));
    await act(async () => { await callbacks.onInsert(capture); });
    act(() => { callbacks.onOpenBackground?.("other", "city"); callbacks.onOpenBackground?.(png); });
    expect(ui.load).not.toHaveBeenCalled();
  });

  it("기존 출연자가 누락되면 다른 인물로 장면을 대체하지 않는다", async () => {
    const page = pageWithCast();
    render(<Harness initialPage={{ ...page, elements: page.elements.filter(el => el.id !== "lead") }} />);
    await place("city");
    expect(ui.background).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("장면에 요청한 인물 이외의 원고 인물이 섞이면 결합을 중단한다", async () => {
    ui.load.mockResolvedValueOnce({ ...modules,
      createStudioShared3dSceneSessionForStage: (value, elements, bundle, id) => ({
        ...createStudioShared3dSceneSessionForStage(value, elements, bundle, "extra"), enteringElementId: id,
      }),
    });
    render(<Harness initialPage={pageWithCast()} />);
    await place();
    expect(ui.background).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("불러오기를 취소하면 늦게 완성된 세션이 닫은 화면을 다시 열지 않는다", async () => {
    let finish!: (value: StudioShared3dSceneSessionModules) => void;
    ui.load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<Harness initialPage={pageWithCast()} />);
    await place("city");
    expect(screen.getByRole("status").textContent).toContain("연결하고 있어요");
    fireEvent.click(screen.getByText("원고로 돌아가기"));
    await act(async () => { finish(modules); });
    expect(ui.background).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("세션을 불러오지 못하면 인물 없는 편집기를 열지 않고 원고로 돌아갈 수 있다", async () => {
    ui.load.mockRejectedValueOnce(new Error("세션 모듈 오류"));
    render(<Harness initialPage={pageWithCast()} />);
    await place();
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByText("원고로 돌아가기"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(ui.background).not.toHaveBeenCalled();
  });

  it("페이지 ID가 같아도 로그아웃·계정·문서 전환 시 편집기를 분리하고 컷 저장 키는 유지한다", async () => {
    const page = pageWithCast();
    const editor = (authUserId: string | null, documentKey = "draft") => (
      <Harness initialPage={page} authUserId={authUserId} documentKey={documentKey} />
    );
    const view = render(editor("first"));
    await act(async () => { fireEvent.click(screen.getByText("배경 열기")); });
    const initial = ui.background.mock.lastCall?.[0];
    if (!initial) throw new Error("배경 편집기가 열리지 않았어요.");
    const savedKey = JSON.stringify({ pageId: page.id, backgroundBundleId: null, operation: "insert" });
    expect(initial.sharedStageSessionScopeKey).toBe(savedKey);
    const owners = new Set([initial.unappliedDraftOwnerKey]);
    for (const next of [editor(null), editor("second"), editor("first", "another")]) {
      const oldStage = screen.getByTestId("stage");
      view.rerender(next);
      const current = ui.background.mock.lastCall?.[0];
      expect(current?.sharedStageSessionScopeKey).toBe(savedKey);
      expect(current?.unappliedDraftOwnerKey).toBeTruthy();
      if (current) owners.add(current.unappliedDraftOwnerKey);
      act(initial.onClose);
      expect(screen.getByTestId("stage")).not.toBe(oldStage);
    }
    expect(owners.size).toBe(4);
    view.rerender(editor("first"));
    expect(ui.background.mock.lastCall?.[0].unappliedDraftOwnerKey).toBe(initial.unappliedDraftOwnerKey);
  });

  it("같은 배경을 다시 열어도 앞선 편집기의 늦은 닫기 요청을 무시한다", async () => {
    render(<Harness initialPage={pageWithCast()} />);
    await place();
    const staleClose = ui.background.mock.lastCall![0].onClose;
    fireEvent.click(screen.getByText("배경 닫기"));
    fireEvent.click(screen.getByText("배경 열기"));
    act(staleClose);
    expect(screen.getByTestId("stage")).toBeTruthy();
  });
});

describe("배경과 원고 레이어 대조", () => {
  it("선화 묶음을 한 번만 표시하고 잠긴 폴더와 중복 ID를 거절한다", () => {
    const page: PageState = {
      ...pageWithCast(), groups: [{ id: "folder", name: "잠금", locked: true }],
      elements: [scene, { ...scene, id: "pass" }, { ...scene, bg3dLtBundleId: "other", id: "locked", groupId: "folder" }],
    };
    expect(characterStageDestinations(page)).toEqual([{ id: "city", label: "거리" }]);
    expect(selectedCharacterStage(page, "locked")).toBeUndefined();
    expect(selectedCharacterStage({ ...page, elements: [scene, scene] }, "city")).toBeUndefined();
  });

  it("페이지·기존 ID·삽입한 인물의 ID 유일성을 모두 확인한다", () => {
    const entry = { pageId: "page", src: png, previousIds: new Set(["lead"]) };
    const guest = actor("guest");
    expect(enteringCharacterId(entry, "other", [guest])).toBeUndefined();
    expect(enteringCharacterId({ ...entry, editedId: guest.id }, "page", [guest])).toBeUndefined();
    expect(enteringCharacterId(entry, "page", [guest, { ...scene, id: guest.id }])).toBeUndefined();
    expect(enteringCharacterId(entry, "page", [actor("lead"), guest])).toBe(guest.id);
  });
});

const savedExtra = { ...capture.scene, characterDocumentId: "character:page/extra" };
const forge = createAvatarForgeState();
const editedExtra = normalizeStudioVrmSceneDocument({
  ...savedExtra,
  pose: { ...savedExtra.pose, bodyRotationY: 1.7, bones: { head: { rotation: [0, 0.2, 0] } },
    fingerOverrides: { leftIndexProximal: [0, 0, 0.35] } },
  appearance: { ...savedExtra.appearance, avatarForge: { ...forge, hair: { ...forge.hair, style: "bob" } } },
});
const position = { position: [1.2, 0.3, -2.4] as const, rotationY: -0.7 };
function savedPage(): PageState {
  const elements = [scene, { ...actor("lead"), hidden: true }, { ...actor("extra"), hidden: true, vrmScene: savedExtra }];
  const stage = createStudioShared3dStageDocument({
    elements, backgroundBundleId: "city-bundle", characterElementIds: ["lead", "extra"], hiddenByStageElementIds: ["lead", "extra"],
  });
  if (!stage) throw new Error("테스트 장면을 연결하지 못했어요.");
  const characters = createStudioShared3dSceneSessionFromElements(elements).characters;
  const result = planStudioShared3dStageCollectionUpsert({
    value: undefined, stage, elements,
    placementCaptures: characters.map(actor => ({ elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey,
      transform: actor.elementId === "extra" ? position : actor.stageTransform })),
  });
  if (!result?.nextState) throw new Error("인물의 자리 저장 실패");
  return { id: "page", bg: "#fff", bgGrad: null, canvasH: 960, elements, shared3dStage: result.nextState };
}

async function editExtra(allowed = true, delayEditor = false, focus?: "hand-pose") {
  const page = savedPage();
  const reportError = vi.fn();
  const { result } = renderHook(() => useStudioMutationAuthorityRuntime({
    collaborationDocumentLocked: false, reportError, remixId: null, studioAuthUserId: null, workId: null,
  }));
  const authority = result.current;
  // 실원고의 patchEl은 성공 즉시 문서 세대를 올린다. 고정 티켓은 복귀 실패를 검출하지 못한다.
  const saved = vi.fn(authority.markStudioDocumentChanged);
  const lease = {
    locked: false, isCurrent: vi.fn((ticket: StudioEditorMutationTicket) => allowed && authority.canApplyStudioMutation(ticket)),
    capture: authority.captureStudioMutationTicket,
  };
  const provide = (forcedClose: boolean, delayOpen = false, documentKey?: string) => (
    <StudioLocalToolImportAuthorityContext.Provider value={lease}>
      <Harness initialPage={page} startOnStage onSaved={saved} forcedClose={forcedClose} delayOpen={delayOpen} documentKey={documentKey} />
    </StudioLocalToolImportAuthorityContext.Provider>
  );
  const view = render(provide(delayEditor));
  const advance = (delayOpen = false, documentKey?: string) => view.rerender(provide(false, delayOpen, documentKey));
  await waitFor(() => expect(cast()).toEqual(["lead", "extra"]));
  const callback = ui.background.mock.lastCall?.[0].onEditStageCharacter;
  const extra = session().characters[1];
  if (!callback || !extra) throw new Error("원본 편집 명령이 필요합니다.");
  act(() => { expect(callback(extra, focus)).toEqual(allowed ? null : "locked"); });
  return { saved, lease, extra, callback, advance, authority, reportError };
}

describe("장면에서 고른 원본 캐릭터 편집", () => {
  it("같은 PNG의 두 번째 인물을 고쳐 손·헤어·고개만 갱신하고 저장한 자리·카메라·선택을 유지한다", async () => {
    const { saved, callback, extra, authority, reportError } = await editExtra();
    const previous = authority.captureStudioMutationTicket();
    const editor = shaper();
    expect(editor.stageReturn?.focus).toBeUndefined();
    expect(editor.initialScene).toEqual(savedExtra);
    expect(editor.initialDataUrl).toBe(png);
    expect(editor.onOpenBackground).toBeUndefined();
    expect(editor.onInsertLtLayers).toBeUndefined();
    expect(editor.stageReturn?.check(editedExtra, savedExtra.characterDocumentId)).toBeNull();
    expect(callback(extra)).toBe("source");
    await act(async () => { expect(await editor.onInsert({ ...capture, scene: editedExtra })).toBe(true); });
    act(() => editor.onClose());
    const stage = await screen.findByTestId("stage");
    expect(stage.getAttribute("data-selected")).toBe("extra");
    expect(stage.getAttribute("data-mutation")).toBe("refresh");
    expect(saved).toHaveBeenCalledTimes(1);
    expect(authority.captureStudioMutationTicket().documentGeneration).toBe(previous.documentGeneration + 1);
    expect(reportError).not.toHaveBeenCalled();
    expect(cast()).toEqual(["lead", "extra"]);
    expect(session().characters[0]?.scene).toEqual(capture.scene);
    expect(session().characters[1]?.stageTransform).toEqual(position);
    expect(session().characters[1]?.scene).toEqual(editedExtra);
    expect(session().characters[1]?.runtimeKey).not.toBe(extra.runtimeKey);
    expect(session().characters[1]?.modelRuntimeKey).toBe(extra.modelRuntimeKey);
    expect(ui.background.mock.lastCall?.[0].initialScene?.camera).toEqual(scene.bg3dScene?.camera);
    expect(await editor.onInsert({ ...capture, scene: editedExtra })).toBe(false);
  });

  it("손 편집은 선택한 원본만 열고 손가락과 쥔 소품을 반영한 뒤 같은 자리와 구도로 돌아온다", async () => {
    const { saved, extra } = await editExtra(true, false, "hand-pose");
    const editor = shaper();
    expect(editor.stageReturn?.focus).toBe("hand-pose");
    expect(editor.initialScene).toEqual(savedExtra);
    expect(saved).not.toHaveBeenCalled();
    const phone = createPropInstance("smartphone", "held-phone");
    if (!phone) throw new Error("손에 쥘 스마트폰이 필요합니다.");
    const held = normalizeStudioVrmSceneDocument({
      ...savedExtra, pose: { ...savedExtra.pose, fingerOverrides: editedExtra.pose.fingerOverrides },
      props: serializeVrmProps([phone]),
    });
    expect(held.props).toEqual(serializeVrmProps([phone]));
    expect(editor.stageReturn?.check(held, savedExtra.characterDocumentId)).toBeNull();
    await act(async () => { expect(await editor.onInsert({ ...capture, scene: held })).toBe(true); });
    act(() => editor.onClose());
    expect((await screen.findByTestId("stage")).getAttribute("data-selected")).toBe("extra");
    expect(session().characters[1]?.scene).toEqual(held);
    expect(session().characters[1]?.stageTransform).toEqual(position);
    expect(session().characters[1]?.modelRuntimeKey).toBe(extra.modelRuntimeKey);
    expect(session().characters[0]?.scene).toEqual(capture.scene);
    expect(ui.background.mock.lastCall?.[0].initialScene?.camera).toEqual(scene.bg3dScene?.camera);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("승인한 작업 이후 다른 변경이 있으면 이미 처리한 캡처로 장면을 다시 열지 않는다", async () => {
    const { saved, authority, reportError } = await editExtra();
    const editor = shaper();
    await act(async () => { expect(await editor.onInsert({ ...capture, scene: editedExtra })).toBe(true); });
    expect(authority.markStudioDocumentChanged()).toBe(true);
    act(() => editor.onClose());
    expect(saved).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("stage")).toBeNull();
    expect(reportError).toHaveBeenCalledWith(expect.stringContaining("오래된 비동기 결과"));
  });

  it("작업실을 닫기만 하면 원고를 바꾸지 않고 같은 인물로 돌아간다", async () => {
    const { saved, extra } = await editExtra();
    fireEvent.click(screen.getByText("인물 닫기"));
    expect((await screen.findByTestId("stage")).getAttribute("data-selected")).toBe("extra");
    expect(session().characters[1]).toEqual(extra);
    expect(saved).not.toHaveBeenCalled();
  });

  it.each(["기본", "손"])("권한이 없으면 %s 편집으로 전환하지 않는다", async mode => {
    await editExtra(false, false, mode === "손" ? "hand-pose" : undefined);
    expect(ui.shaper).not.toHaveBeenCalled();
    expect(screen.getByTestId("stage")).toBeTruthy();
  });

  it("두 화면이 늦게 열려도 원래 인물로 돌아오며 같은 저장을 두 번 처리하지 않는다", async () => {
    const { advance, saved } = await editExtra(true, true);
    expect(ui.shaper).not.toHaveBeenCalled();
    advance(true);
    const editor = shaper();
    expect(editor.initialScene).toEqual(savedExtra);
    expect(editor.stageReturn?.check(editedExtra, savedExtra.characterDocumentId)).toBeNull();
    act(() => {
      expect(editor.onInsert({ ...capture, scene: editedExtra })).toBe(true);
      expect(editor.onInsert({ ...capture, scene: editedExtra })).toBe(false);
      editor.onClose();
    });
    expect(screen.queryByTestId("stage")).toBeNull();
    advance();
    expect((await screen.findByTestId("stage")).getAttribute("data-selected")).toBe("extra");
    expect(session().characters[1]?.stageTransform).toEqual(position);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it.each(["기본", "손"])("%s 편집에서 같은 레이어 ID의 다른 원고로 넘어가면 도구 요청을 넘기지 않고 양쪽 저장을 거절한다", async mode => {
    const focus = mode === "손" ? "hand-pose" : undefined;
    const { advance, saved } = await editExtra(true, false, focus);
    const previous = shaper();
    expect(previous.stageReturn?.focus).toBe(focus);
    advance(false, "second-draft");
    expect(shaper().stageReturn?.focus).toBeUndefined();
    for (const editor of [previous, shaper()]) {
      expect(editor.stageReturn?.check(editedExtra, savedExtra.characterDocumentId)).toBeTruthy();
      expect(await editor.onInsert({ ...capture, scene: editedExtra })).toBe(false);
    }
    expect(saved).not.toHaveBeenCalled();
  });

  it.each(["원본 잠금", "원본 교체", "배경 삭제", "권한 만료"])("%s 뒤에는 열린 창의 작업을 반영하지 않는다", async change => {
    const { saved, lease } = await editExtra();
    const editor = shaper();
    if (change === "권한 만료") lease.isCurrent.mockReturnValue(false);
    else fireEvent.click(screen.getByText(change));
    expect(shaper().initialScene).toEqual(savedExtra);
    expect(editor.stageReturn?.check(editedExtra, savedExtra.characterDocumentId)).toBeTruthy();
    expect(await editor.onInsert({ ...capture, scene: editedExtra })).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });

  it.each([
    ["다른 캐릭터 문서", { ...savedExtra, characterDocumentId: "character:page/lead" }],
    ["다른 모델", { ...savedExtra, model: { ...savedExtra.model, name: "다른 모델" } }],
    ["지원하지 않는 물리", { ...savedExtra, physics: { ...savedExtra.physics, windStrength: 0.5 } }],
  ] as const)("%s 캡처는 저장 전과 원고 반영 직전에 모두 거절한다", async (_, replacement) => {
    const { saved } = await editExtra();
    const editor = shaper();
    expect(editor.stageReturn?.check(replacement, replacement.characterDocumentId)).toBeTruthy();
    expect(editor.stageReturn?.check(replacement, savedExtra.characterDocumentId)).toBeTruthy();
    expect(await editor.onInsert({ ...capture, scene: replacement })).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });
});
