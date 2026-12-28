// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createPrimitive } from "../studio-background-3d-primitives";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { StudioBackground3D } from "./StudioBackground3D";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";
import { StudioBg3dRetainedOwnerHost } from "./StudioBg3dRetainedOwnerHost";
import { StudioBg3dRetainedOwnerRouteBridge } from "./StudioBg3dRetainedOwnerRouteBridge";
import { resetStudioBg3dRetainedOwnerForTests } from "./studio-bg3d-retained-owner";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import {
  clearStudioBg3dUnappliedDraft, persistStudioBg3dUnappliedDraftFromHost, readStudioBg3dUnappliedDraft,
  resetStudioBg3dUnappliedDraftsForTests, studioBg3dUnappliedDraftScopeKey,
} from "./studio-bg3d-draft-session";

const hosts = new Map<string, ReturnType<typeof scene>["host"]>();
vi.mock("./useStudioBg3dEditor", () => ({
  useStudioBg3dEditor: (props: StudioBackground3DProps) => hosts.get(props.unappliedDraftOwnerKey ?? ""),
}));
vi.mock("./StudioStageCharacterEdit", () => ({ StageCharacterEditProvider: () => null }));
vi.mock("./StudioBg3dEditorModal", () => ({ StudioBg3dEditorModal: () => null }));
vi.mock("./StudioStageFloorPropArrival", () => ({ StudioStageFloorPropArrival: () => null }));
vi.mock("./StudioStageCastArrival", () => ({ StudioStageCastArrival: () => null }));

afterEach(() => {
  cleanup();
  hosts.clear();
  resetStudioBg3dRetainedOwnerForTests();
  resetStudioBg3dUnappliedDraftsForTests();
});

function scene(owner: string) {
  const incoming = createStudioShared3dSceneSession([{ elementId: "actor", label: "주연", scene: createStudioVrmSceneDocument() }]);
  const actor = incoming.characters[0];
  if (!actor) throw new Error("주연 누락");
  const sharedSceneSession = { ...incoming, enteringElementId: actor.elementId };
  const props = {
    open: true, operation: "insert", sharedSceneSession, unappliedDraftOwnerKey: owner, floorPropDraftId: "stage-prop-school-desk",
    sharedStageSessionScopeKey: "floor", cutDocumentKey: "page", onInsert: vi.fn(), onClose: vi.fn(),
    recoveryScope: null, validateRecoveryAccess: async () => true,
  } satisfies StudioBackground3DProps;
  const session = { epoch: 1 };
  const host = {
    ...props, draftSourceSession: sharedSceneSession, sharedCharacters: incoming.characters,
    sharedCharacterStatuses: { [actor.runtimeKey]: "ready" }, readinessState: { phase: "ready" },
    sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, modelRenderer: {}, primitives: [createPrimitive("box", 0)], customModels: [],
    viewportApiRef: { current: { readView: () => ({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 39 }) } },
    modalAssetSessionRef: { current: session }, isModalAssetSessionCurrent: vi.fn(() => true),
    physicsRuntimeSourceRef: { current: { revision: 1, document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } }, canonicalRevision: 1,
    captureInFlightRef: { current: false }, ltInsertAbortRef: { current: null }, destructiveMutationGuardRef: { current: { blocksClose: false } },
    placementSessionRef: { current: { phase: "idle" } }, unappliedDraftEligible: true, openedUnappliedDraft: null, isRestoringScene: false,
  };
  hosts.set(owner, host);
  return { props, host, key: studioBg3dUnappliedDraftScopeKey(props) };
}

function route(props: StudioBackground3DProps | null, open = true) {
  return <>
    <StudioBg3dRetainedOwnerHost />
    <StudioBg3dRetainedOwnerRouteBridge open={open}
      element={props ? <StudioBackground3D key={props.unappliedDraftOwnerKey} {...props} /> : null} />
  </>;
}

it.each(["계정 전환", "원본 삭제"])("%s 직전의 장면과 카메라는 이전 원고에만 보관한다", action => {
  const first = scene("first"), second = scene("second");
  const view = render(route(first.props));
  view.rerender(route({ ...first.props }));
  expect(readStudioBg3dUnappliedDraft(first.key)).toBeNull();
  view.rerender(route(action === "원본 삭제" ? null : second.props));
  const saved = readStudioBg3dUnappliedDraft(first.key);
  expect(saved?.document.nodes).toHaveLength(1);
  expect(saved?.document.camera.fovDegrees).toBe(39);
  expect(readStudioBg3dUnappliedDraft(second.key)).toBeNull();
  expect(first.props.onClose).not.toHaveBeenCalled();
  expect(first.props.onInsert).not.toHaveBeenCalled();
});

it.each(["사용자 닫기", "적용 완료", "적용 중", "복원 중", "미완료 변경", "배치 대기", "새 초안", "뷰포트 해제", "원고 교체 중"])(
  "%s 상태에서 원고 교체가 이미 처리한 초안을 되살리거나 덮지 않는다", action => {
    const first = scene("first"), second = scene("second");
    const view = render(route(action === "배치 대기"
      ? { ...first.props, entryFloorProp: { id: first.props.floorPropDraftId, onConsumed: vi.fn() } } : first.props));
    if (action === "적용 완료") {
      clearStudioBg3dUnappliedDraft(first.key, null);
      first.host.isModalAssetSessionCurrent.mockReturnValue(false);
    }
    if (action === "적용 중") first.host.captureInFlightRef.current = true;
    if (action === "복원 중") first.host.isRestoringScene = true;
    if (action === "미완료 변경") first.host.physicsRuntimeSourceRef.current.revision += 1;
    if (action === "원고 교체 중") first.host.cutDocumentKey = "another-page";
    if (action === "뷰포트 해제") first.host.viewportApiRef.current.readView = () => { throw new Error("뷰포트 해제"); };
    if (action === "새 초안") expect(persistStudioBg3dUnappliedDraftFromHost(first.host)).toBe("saved");
    const before = readStudioBg3dUnappliedDraft(first.key);
    view.rerender(action === "사용자 닫기" ? route(null, false) : route(second.props));
    expect(readStudioBg3dUnappliedDraft(first.key)).toBe(before);
    expect(readStudioBg3dUnappliedDraft(studioBg3dUnappliedDraftScopeKey(first.host))).toBe(before);
    expect(readStudioBg3dUnappliedDraft(second.key)).toBeNull();
  },
);
