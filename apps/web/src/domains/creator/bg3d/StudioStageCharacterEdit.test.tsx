// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import { createStudioVrmSceneDocument } from "../contracts/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME,
  type StudioBg3dCameraSettings,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { StageCharacterEditProvider, StudioStageCharacterEdit, StudioStageSourceRefresh } from "./StudioStageCharacterEdit";
import type { EditStageCharacter } from "../runtime-leaves/studio-character-stage-edit";

const initialLanguage = useI18n.getState().lang;
afterEach(() => { cleanup(); useI18n.setState({ lang: initialLanguage }); });

function fixture() {
  useI18n.setState({ lang: "ko" });
  const edit = vi.fn<EditStageCharacter>(() => null);
  const scene = createStudioVrmSceneDocument();
  const session = createStudioShared3dSceneSession([
    { elementId: "guest", scene, label: "손님" },
    { elementId: "lead", scene: { ...scene, characterDocumentId: "character:page/lead" }, label: "주인공" },
  ]);
  const [guest, actor] = session.characters.map(source => ({ ...source, placementAuthority: "stage-override" as const }));
  if (!guest || !actor) throw new Error("두 원고 인물이 필요합니다.");
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "room-model", name: "방.glb", mime: STUDIO_BG3D_GLB_MIME, byteSize: 1600,
    hash: "sha256:" + "f".repeat(64), source: "local-library",
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("배경 파일 명세가 필요합니다.");
  const attachmentByStorageModelId = new Map([["room", attachment]]);
  const saved = adaptStudioBg3dRuntimeToDocument({
    primitives: [{ id: "box", kind: "box", position: [1, 2, 3], scale: [1, 1, 1], rotation: [0, 0, 0], color: "#C9A876", parentId: null }],
    customModels: [{ id: "room-instance", modelId: "room", position: [-1, 0, 1], scale: [1, 2, 1], rotation: [0, Math.PI / 2, 0], parentId: null }],
    attachmentByStorageModelId, baseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  }).document;
  const runtime = hydrateStudioBg3dDocumentToRuntime({ document: saved, storageModelIdByAttachmentId: new Map([[attachment.id, "room"]]) });
  const readView = vi.fn<() => StudioBg3dCameraSettings>(() => saved.camera);
  const read = vi.fn(() => adaptStudioBg3dRuntimeToDocument({
    primitives: runtime.primitives, customModels: runtime.customModels, attachmentByStorageModelId,
    baseDocument: { ...saved, camera: readView() },
  }).document);
  const host = {
    open: true, operation: "update" as const, initialScene: saved, sharedSceneSession: session,
    sharedStageResolution: {
      phase: "ready" as const, backgroundBundleId: "city", backgroundElementId: "city-layer", message: "",
      linkedCharacterElementIds: ["guest", "lead"], updatedCharacterElementIds: [], missingCharacterElementIds: [], replacedCharacterElementIds: [],
    },
    sharedStageMutationKind: "refresh" as const, sharedCharacters: session.characters, effectiveSelectedSharedCharacter: actor,
    sharedCharacterCaptureElementIds: ["guest", "lead"], sharedCharacterStatuses: { [actor.runtimeKey]: "ready" as const },
    viewportApiRef: { current: { readView } }, readCurrentCanonicalSceneForShot: read,
    selectedIdsRef: { current: new Set<string>() }, frozenCut: false, isRestoringScene: false, isTransforming: false,
    isCapturing: false, isUploadingModel: false, placementActive: false, physicsInteractionLocked: false,
    sceneRecoveryError: null, sharedStageUpdateBlockedReason: null,
  };
  return { edit, actor, guest, host, saved, read, readView, draw: (selected = actor) =>
    <StageCharacterEditProvider value={{ host, edit }}>
      <StudioStageCharacterEdit actor={selected} busy={false} />
    </StageCharacterEditProvider> };
}

describe("저장한 장면의 원본 편집 버튼", () => {
  it("이전 모습이 남은 컷만 다시 적용하도록 안내하고, 원본을 다시 열거나 다른 컷에 적용하지 않는다", () => {
    const { host, actor, edit } = fixture();
    const updated = {
      ...host,
      sharedStageResolution: {
        ...host.sharedStageResolution, phase: "live-update" as const, updatedCharacterElementIds: [actor.elementId],
      },
    };
    const apply = vi.fn();
    const draw = () => <StageCharacterEditProvider value={{ host: updated, edit }}>
      <StudioStageSourceRefresh disabled={false} onApply={apply} />
      <StudioStageCharacterEdit actor={actor} busy={false} />
    </StageCharacterEditProvider>;
    const screenView = render(draw());
    expect(screen.getByText("원고에는 아직 이전 모습이 남아 있어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "원본 캐릭터 편집" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "손 포즈·소품 편집" })).toHaveProperty("disabled", true);
    expect(screen.queryByText(/먼저 인물 배치/u)).toBeNull();
    const action = screen.getByRole("button", { name: "현재 컷에 다시 적용" });
    fireEvent.click(action);
    expect(apply).toHaveBeenCalledTimes(1);
    updated.isCapturing = true;
    fireEvent.click(action);
    updated.isCapturing = false;
    updated.sharedStageResolution = { ...updated.sharedStageResolution, backgroundElementId: "other" };
    fireEvent.click(action);
    expect(apply).toHaveBeenCalledTimes(1);
    updated.sharedCharacterCaptureElementIds = [actor.elementId + "-other"];
    screenView.rerender(draw());
    expect(action).toHaveProperty("disabled", true);
    screenView.rerender(<StageCharacterEditProvider value={{ host, edit }}>
      <StudioStageSourceRefresh disabled={false} onApply={apply} />
    </StageCharacterEditProvider>);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("작화 적용 단계에서는 안내만 보여주고 분리할 컷은 재촬영을 권하지 않는다", () => {
    const { host, actor } = fixture();
    useI18n.setState({ lang: "en" });
    const updated = {
      ...host,
      sharedStageResolution: {
        ...host.sharedStageResolution, phase: "live-update" as const, updatedCharacterElementIds: [actor.elementId],
      },
    };
    const result = render(<StageCharacterEditProvider value={{ host: updated }}>
      <StudioStageSourceRefresh disabled={false} />
    </StageCharacterEditProvider>);
    expect(screen.getByRole("status").textContent).toContain("previous version");
    expect(screen.queryByRole("button")).toBeNull();
    result.rerender(<StageCharacterEditProvider value={{ host: { ...updated, sharedStageMutationKind: "unlink" } }}>
      <StudioStageSourceRefresh disabled={false} onApply={vi.fn()} />
    </StageCharacterEditProvider>);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("장면을 복원한 뒤 선택한 캐릭터 문서에만 명령을 열고 다른 장면에 주는 영향을 알린다", () => {
    const { edit, guest, actor, draw, read } = fixture();
    const view = render(draw(guest));
    expect(screen.queryByRole("button")).toBeNull();
    view.rerender(draw());
    expect(screen.getByRole("status").textContent).toContain("다른 장면에도 외형과 포즈");
    expect(screen.getByRole("status").textContent).toContain("손 소품");
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원본 캐릭터 편집" }));
    expect(edit).toHaveBeenCalledWith(actor);
  });

  it("영어 화면에서도 공유 범위를 읽을 수 있고 선택이 물체로 넘어가면 이전 명령을 거절한다", () => {
    const { edit, host, draw } = fixture();
    useI18n.setState({ lang: "en" });
    render(draw());
    const button = screen.getByRole("button", { name: "Edit original character" });
    const hands = screen.getByRole("button", { name: "Edit hand poses and props" });
    expect(button.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    expect(hands.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    expect(screen.getByRole("status").textContent).toContain("other scenes");
    expect(screen.getByRole("status").textContent).toContain("hand props");
    host.selectedIdsRef.current.add("box");
    fireEvent.click(button);
    fireEvent.click(hands);
    expect(screen.getByRole("status").textContent).toContain("selection changed");
    expect(edit).not.toHaveBeenCalled();
  });

  it.each(["원본 캐릭터 편집", "손 포즈·소품 편집"])("%s 직전 카메라와 장면 수정을 구분해 저장되지 않은 상태를 유지한다", name => {
    const { edit, draw, saved, readView, read, actor } = fixture();
    render(draw());
    const button = screen.getByRole("button", { name });
    readView.mockReturnValue({ ...saved.camera, target: [3, 1, 0] });
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toContain("카메라");
    expect(read).not.toHaveBeenCalled();
    readView.mockReturnValue(saved.camera);
    read.mockReturnValueOnce({ ...saved, nodes: [] });
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toContain("장면에 바뀐 내용");
    expect(edit).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(edit).toHaveBeenCalledTimes(1);
    if (name === "손 포즈·소품 편집") expect(edit).toHaveBeenCalledWith(actor, "hand-pose");
    else expect(edit).toHaveBeenCalledWith(actor);
  });

  it.each(["원본 캐릭터 편집", "손 포즈·소품 편집"])("%s에서 미적용 위치, 고정 컷, 선택 전환을 차단한다", name => {
    const { edit, draw, actor, guest, host } = fixture();
    host.sharedCharacters = [{ ...guest, placementHash: "sha256:moved" }, actor];
    const view = render(draw());
    expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    expect(screen.getByRole("status").textContent).toContain("인물 배치");
    host.sharedCharacters = [guest, actor];
    host.frozenCut = true;
    view.rerender(draw());
    expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    expect(screen.getByRole("status").textContent).toContain("잠긴");
    host.frozenCut = false;
    view.rerender(draw());
    host.effectiveSelectedSharedCharacter = guest;
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("status").textContent).toContain("선택이 바뀌");
    expect(edit).not.toHaveBeenCalled();
  });

  it.each(["원본 캐릭터 편집", "손 포즈·소품 편집"])("%s에서 다른 배역의 미적용 소품도 보호하고 저장한 연결은 그대로 둔다", name => {
    const { actor, guest, host, draw, edit } = fixture();
    const grip: StudioShared3dHeldArtwork = { propNodeId: "phone", hash: `sha256:${"a".repeat(64)}`, side: "right" };
    host.sharedSceneSession = { ...host.sharedSceneSession, characters: [{ ...guest, heldArtwork: grip }, actor] };
    host.sharedCharacters = [{ ...guest, heldArtwork: { ...grip } }, actor];
    const view = render(draw());
    const button = screen.getByRole("button", { name });
    expect(button).toHaveProperty("disabled", false);
    // 렌더 뒤 클릭 직전에 선택하지 않은 배역이 소품을 놓은 경우도 검사한다.
    host.sharedCharacters = [{ ...guest, heldArtwork: null }, actor];
    fireEvent.click(button);
    expect(edit).not.toHaveBeenCalled();
    for (const heldArtwork of [undefined, null, { ...grip, side: "left" as const }, { ...grip, propNodeId: "other" }]) {
      host.sharedCharacters = [{ ...guest, heldArtwork }, actor];
      view.rerender(draw());
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
    host.sharedCharacters = [{ ...guest, heldArtwork: { ...grip } }, actor];
    view.rerender(draw());
    fireEvent.click(screen.getByRole("button", { name }));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit.mock.calls[0]?.[0]).toBe(actor);
    expect(host.sharedSceneSession.characters[0]?.heldArtwork).toEqual(grip);
  });

  it("손 도구를 열기 직전 상태가 달라졌거나 원고가 거절하면 선택한 배역의 작업실만 요청한다", () => {
    const { edit, actor, guest, draw, host } = fixture();
    const view = render(draw(guest));
    const name = "손 포즈·소품 편집";
    expect(screen.queryByRole("button", { name })).toBeNull();
    view.rerender(draw());
    const button = screen.getByRole("button", { name });
    host.isCapturing = true;
    fireEvent.click(button);
    expect(edit).not.toHaveBeenCalled();
    expect(button).toHaveProperty("disabled", true);
    host.isCapturing = false;
    view.rerender(draw());
    expect(button).toHaveProperty("disabled", false);
    edit.mockReturnValueOnce("locked");
    fireEvent.click(button);
    expect(edit).toHaveBeenCalledExactlyOnceWith(actor, "hand-pose");
    expect(screen.getByRole("status").textContent).toContain("잠긴");
  });
});
