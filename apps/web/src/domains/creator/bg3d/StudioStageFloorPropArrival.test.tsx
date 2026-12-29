// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, type PropsWithChildren } from "react";
import { MemoryRouter } from "react-router-dom";
import { Group, PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SessionContext } from "@/domains/auth/public/session/auth-session-store";
import { StudioGeneratedModelContext } from "../ai/studio-generated-3d-product-bridge";
import { isPendingMannequinStage, mannequinStageDestination, offerMannequinStage, releaseMannequinStage } from "../scene-3d/studio-mannequin-stage-handoff";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession, type StudioShared3dCharacterRuntimeStatus } from "../workspace/shared-3d-scene-bridge";
import { StudioBackground3D, type StudioBackground3DProps } from "./StudioBackground3D";
import {
  persistStudioBg3dUnappliedDraftFromHost, resetStudioBg3dUnappliedDraftsForTests,
  type StudioBg3dUnappliedDraftEntry,
} from "./studio-bg3d-draft-session";
import { resolveStudioBg3dOpening } from "./studio-bg3d-opening";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { FloorPropHost } from "./studio-stage-floor-prop-arrival";

const editor = vi.hoisted(() => vi.fn<() => FloorPropHost>());
vi.mock("./useStudioBg3dEditor", () => ({ useStudioBg3dEditor: editor }));
vi.mock("./StudioStageCharacterEdit", () => ({ StageCharacterEditProvider: ({ children }: PropsWithChildren) => children }));
vi.mock("./StudioStageCastArrival", () => ({ StudioStageCastArrival: () => <p>상대역 배치</p> }));
vi.mock("./StudioBg3dEditorModal", () => ({
  StudioBg3dEditorModal: ({ children }: PropsWithChildren) => <div role="dialog" aria-label="배경" tabIndex={-1}>{children}</div>,
}));

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const asset: typeof fetch = async input => {
  const path = new URL(String(input), "https://toonstudio.test").pathname;
  return new Response(Uint8Array.from(readFileSync(join(publicDir, path))));
};
const download = vi.fn(asset);
const prototype = HTMLDialogElement.prototype;
const show = Object.getOwnPropertyDescriptor(prototype, "showModal");
const close = Object.getOwnPropertyDescriptor(prototype, "close");
beforeEach(() => {
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  download.mockReset();
  vi.stubGlobal("fetch", download);
});
afterEach(() => {
  cleanup();
  resetStudioBg3dUnappliedDraftsForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  editor.mockReset();
  if (show) Object.defineProperty(prototype, "showModal", show);
  else Reflect.deleteProperty(prototype, "showModal");
  if (close) Object.defineProperty(prototype, "close", close);
  else Reflect.deleteProperty(prototype, "close");
});

function stage(id = "stage-prop-school-desk") {
  const session = createStudioShared3dSceneSession([{
    elementId: "lead", label: "주연", scene: createStudioVrmSceneDocument(),
    stageTransform: { position: [1, 0, -2], rotationY: 0 },
  }]);
  const lead = session.characters[0];
  if (!lead) throw new Error("주연 누락");
  const incoming = { ...session, enteringElementId: lead.elementId };
  const camera = new PerspectiveCamera();
  const root = new Group();
  root.position.fromArray(lead.stageTransform.position);
  root.userData.studioShared3dCharacterElementId = lead.elementId;
  new Scene().add(camera, root);
  registerStudioSixPassActor(root, lead);
  const controller = new AbortController();
  const begin = vi.fn(() => ({
    signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: true,
  }));
  const importer = vi.fn<NonNullable<FloorPropHost["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
  const retry = vi.fn();
  const statuses = (value: StudioShared3dCharacterRuntimeStatus) => ({ [lead.runtimeKey]: value });
  const host: FloorPropHost = {
    open: true, operation: "insert", sharedStageSessionScopeKey: "page",
    liveSharedSceneSession: incoming, sharedCharacters: session.characters,
    effectiveSelectedSharedCharacterElementId: lead.elementId,
    captureRef: { current: { camera } }, sharedCharacterCaptureElementIds: [lead.elementId],
    engineRuntime: { plan: { status: "available" } }, readinessState: { phase: "ready" },
    sharedCharacterStatuses: statuses("ready"), retryCastLead: retry,
    importMarketplaceModelFiles: importer, beginStageImport: begin,
  };
  editor.mockReturnValue(host);
  const update = (patch: Partial<FloorPropHost> & {
    openedUnappliedDraft?: StudioBg3dUnappliedDraftEntry | null;
    unappliedDraftEligible?: boolean;
  }) => Object.assign(host, patch);
  const consumed = vi.fn();
  const panel = (props: Partial<StudioBackground3DProps> = {}) => <StrictMode>
    <StudioBackground3D open operation="insert" sharedStageSessionScopeKey="page" sharedSceneSession={incoming}
      entryFloorProp={{ id, onConsumed: consumed }} recoveryScope={null} validateRecoveryAccess={async () => true}
      onInsert={vi.fn()} onClose={vi.fn()} {...props} />
  </StrictMode>;
  return { panel, update, statuses, lead, incoming, controller, begin, importer, consumed, retry, root };
}

it.each([
  ["school-desk", "학교 책상", 0.64],
  ["vending-machine", "편의점 자판기", 0.61],
  ["neon-bench", "네온 벤치", 1.02],
  ["rune-chest", "마법 보물상자", 0.61],
] as const)("%s 실물 파일 한 개만 주연 옆 바닥에 놓고 주연과 카메라는 유지한다", async (name, label, radius) => {
  const id = "stage-prop-" + name;
  const { panel, importer, begin, consumed, lead } = stage(id);
  const mounted = render(panel());
  expect(screen.getByText(label)).toBeTruthy();
  await waitFor(() => expect(consumed).toHaveBeenCalledTimes(1));
  mounted.rerender(panel());
  expect(begin).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledTimes(1);
  expect(importer).toHaveBeenCalledTimes(1);
  const call = importer.mock.calls[0];
  expect(call[0].map(file => file.name)).toEqual([id + ".glb"]);
  expect(call[1]).toMatchObject({ status: "public-domain", licenseName: "CC0-1.0" });
  expect(call[3]).toBe("floor");
  const item = call[4]?.[0];
  expect(call[4]).toHaveLength(1);
  expect(item?.classification).toBe("prop");
  expect(item).not.toHaveProperty("gripTarget");
  if (!item?.position) throw new Error("소품 자리 누락");
  expect(item.position[1]).toBe(0);
  expect(Math.hypot(item.position[0] - 1, item.position[2] + 2)).toBeGreaterThan(radius);
  expect(lead.stageTransform.position).toEqual([1, 0, -2]);
  expect(call[5]).toBeUndefined();
  expect(screen.queryByRole("dialog", { name: "소품 배치" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "배경" }));
});

it("엔진 복구와 주연 준비를 기다리고 업로드 상태가 바뀌어도 현재 요청만 유지한다", async () => {
  const { panel, update, statuses, consumed, importer, retry, lead } = stage();
  const work = Promise.withResolvers<boolean>();
  importer.mockReturnValueOnce(work.promise);
  update({ readinessState: { phase: "error" }, sharedCharacterStatuses: statuses("loading") });
  const mounted = render(panel());
  expect(screen.queryByRole("dialog", { name: "소품 배치" })).toBeNull();
  update({ readinessState: { phase: "ready" } });
  mounted.rerender(panel());
  expect(screen.getByRole("status")).toBeTruthy();
  update({ sharedCharacterStatuses: statuses("unavailable") });
  mounted.rerender(panel());
  fireEvent.click(screen.getByRole("button", { name: "인물 다시 불러오기" }));
  expect(retry).toHaveBeenCalledExactlyOnceWith(lead.runtimeKey);
  update({ sharedCharacterStatuses: statuses("ready"), isUploadingModel: true });
  mounted.rerender(panel());
  await act(async () => {});
  expect(download).not.toHaveBeenCalled();
  update({ isUploadingModel: false });
  mounted.rerender(panel());
  await waitFor(() => expect(importer).toHaveBeenCalledTimes(1));
  update({ isUploadingModel: true });
  mounted.rerender(panel());
  update({ isUploadingModel: false });
  mounted.rerender(panel());
  expect(importer.mock.calls[0][2]?.aborted).toBe(false);
  await act(async () => work.resolve(true));
  expect(consumed).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledTimes(1);
});

it("배치 전 실패는 명시적으로 다시 시도하고 성공 후 닫았다 열어도 재배치하지 않는다", async () => {
  const { panel, importer, consumed } = stage();
  importer.mockResolvedValueOnce(false);
  const mounted = render(panel());
  expect(await screen.findByRole("alert")).toBeTruthy();
  mounted.rerender(panel());
  expect(consumed).not.toHaveBeenCalled();
  expect(importer).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await waitFor(() => expect(consumed).toHaveBeenCalledTimes(1));
  mounted.rerender(panel({ open: false }));
  mounted.rerender(panel({ entryFloorProp: undefined }));
  expect(importer).toHaveBeenCalledTimes(2);
});

it.each(["false", "throw"])("장면 확정 뒤 소재 저장이 %s로 끝나도 재시도하지 않는다", async outcome => {
  const { panel, update, consumed, importer } = stage();
  const save = Promise.withResolvers<boolean>();
  importer.mockReturnValueOnce(save.promise);
  const mounted = render(panel());
  await waitFor(() => expect(importer).toHaveBeenCalledTimes(1));
  const commit = importer.mock.calls[0][8];
  if (!commit) throw new Error("배치 완료 신호 누락");
  if (outcome === "throw") {
    // 편집기 갱신이 저장 작업의 finally보다 먼저 렌더된 경우도 이미 한 번 배치됐다.
    update({ customModels: [{ id: "desk" }], canUndo: true });
    mounted.rerender(panel());
  }
  act(() => { commit(); commit(); });
  expect(consumed).toHaveBeenCalledTimes(1);
  if (outcome === "false") expect(importer.mock.calls[0][2]?.aborted).toBe(false);
  await act(async () => {
    if (outcome === "false") save.resolve(false);
    else save.reject(new Error("소재 저장 실패"));
  });
  mounted.rerender(panel());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(importer).toHaveBeenCalledTimes(1);
  expect(consumed).toHaveBeenCalledTimes(1);
});

it.each(["인물만 편집", "Escape", "편집기 닫기", "다른 컷", "인물 교체", "잠금", "세션 취소"])(
  "%s 시에는 가져오기를 취소하고 늦은 결과도 적용하지 않는다", async action => {
    const { panel, importer, controller, update, lead, consumed } = stage();
    const work = Promise.withResolvers<boolean>();
    importer.mockReturnValueOnce(work.promise);
    const mounted = render(panel());
    await waitFor(() => expect(importer).toHaveBeenCalledTimes(1));
    const call = importer.mock.calls[0];
    expect(call[7]?.()).toBe(true);
    const skip = screen.getByRole("button", { name: "인물만 편집" });
    expect(document.activeElement).toBe(skip);
    if (action === "인물만 편집") fireEvent.click(skip);
    if (action === "Escape") fireEvent(screen.getByRole("dialog", { name: "소품 배치" }), new Event("cancel", { cancelable: true }));
    if (action === "편집기 닫기") mounted.unmount();
    if (action === "세션 취소") controller.abort();
    if (action === "다른 컷" || action === "인물 교체" || action === "잠금") {
      if (action === "다른 컷") update({ sharedStageSessionScopeKey: "next-page" });
      if (action === "인물 교체") update({ sharedCharacters: [{ ...lead, runtimeKey: "another-model" }] });
      if (action === "잠금") update({ sharedCharacters: [{ ...lead, locked: true }] });
      expect(call[7]?.()).toBe(false);
      mounted.rerender(panel());
    }
    expect(call[2]?.aborted).toBe(true);
    expect(call[7]?.()).toBe(false);
    await act(async () => work.resolve(true));
    expect(consumed).toHaveBeenCalledTimes(action === "인물만 편집" || action === "Escape" ? 1 : 0);
    expect(importer).toHaveBeenCalledTimes(1);
  },
);

it("45초가 지나면 내려받기부터 중단하고 뒤늦게 받은 파일도 배치하지 않는다", async () => {
  vi.useFakeTimers();
  const { panel, importer, consumed } = stage();
  const file = Promise.withResolvers<Response>();
  download.mockReturnValueOnce(file.promise);
  render(panel());
  await act(async () => {});
  const signal = download.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  act(() => { vi.advanceTimersByTime(45_000); });
  expect(signal?.aborted).toBe(true);
  expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
  await act(async () => file.resolve(new Response()));
  expect(importer).not.toHaveBeenCalled();
  expect(consumed).not.toHaveBeenCalled();
});

it("파일을 읽는 동안 실제 주연이 뷰포트에서 사라지면 원점에 대신 놓지 않는다", async () => {
  const { panel, root, importer } = stage();
  download.mockImplementationOnce((input, options) => {
    root.removeFromParent();
    return asset(input, options);
  });
  render(panel());
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(importer).not.toHaveBeenCalled();
});

it.each(["잠긴 인물", "고정 컷", "촬영 제외", "주연 없음", "다른 배역", "기존 물체", "실행 취소", "편집 잠금", "일반 소품"])(
  "%s은 자동 배치하지 않고 건너뛰기만 허용한다", async reason => {
    const { panel, update, begin, lead, consumed } = stage(reason === "일반 소품" ? "stage-prop-desk-set" : undefined);
    if (reason === "잠긴 인물") update({ sharedCharacters: [{ ...lead, locked: true }] });
    if (reason === "고정 컷") update({ frozenCut: true });
    if (reason === "촬영 제외") update({ sharedCharacterCaptureElementIds: [] });
    if (reason === "주연 없음") update({ sharedCharacters: [] });
    if (reason === "다른 배역") update({ sharedCharacters: [lead, { ...lead, elementId: "another" }] });
    if (reason === "기존 물체") update({ physicsRuntimeSourceRef: { current: { primitives: [{ id: "object" }] } } });
    if (reason === "실행 취소") update({ canRedo: true });
    if (reason === "편집 잠금") update({ physicsInteractionLocked: true });
    const mounted = render(panel());
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    update({ sharedCharacters: [lead] });
    mounted.rerender(panel());
    fireEvent.click(screen.getByRole("button", { name: "장면으로 이동" }));
    await act(async () => {});
    expect(begin).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(consumed).toHaveBeenCalledTimes(1);
  },
);

function openDraft({ incoming, consumed, update }: ReturnType<typeof stage>, withDesk: boolean) {
  const id = "stage-prop-school-desk";
  const entry = findStudioStageActorCatalogEntry(id);
  if (!entry) throw new Error("학교 책상 누락");
  const file = normalizeStudioBg3dGlbAttachment({
    id: "desk-file", name: "다시 고른 가구.glb", mime: STUDIO_BG3D_GLB_MIME, byteSize: entry.byteLength,
    hash: "sha256:" + entry.sha256, source: "local-library",
    rights: { status: "public-domain", commercialUse: true, attributionRequired: false, licenseName: "CC0-1.0" },
  });
  if (!file) throw new Error("책상 첨부 누락");
  const desk: BgCustomModelInstance = {
    id: "my-desk", modelId: "storage-desk", name: "숨긴 가구", visible: false,
    position: [2, 0, 1], rotation: [0, 0.3, 0], scale: [1, 1, 1],
  };
  const attachmentByStorageModelIdRef = { current: new Map([[desk.modelId, file]]) };
  const customModels = withDesk ? [desk] : [];
  const props: StudioBackground3DProps = {
    open: true, operation: "insert", sharedSceneSession: incoming, sharedStageSessionScopeKey: "next",
    floorPropDraftId: id, entryFloorProp: { id, onConsumed: consumed }, unappliedDraftOwnerKey: "owner-document-page",
    recoveryScope: null, validateRecoveryAccess: async () => true, onClose: vi.fn(), onInsert: vi.fn(),
  };
  const previous = {
    ...props, sharedStageSessionScopeKey: "first", unappliedDraftEligible: true, modelRenderer: {},
    sharedCharacters: incoming.characters, primitives: [], customModels, attachmentByStorageModelIdRef,
    viewportApiRef: { current: { readView: () => ({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 36 }) } },
    sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  };
  expect(persistStudioBg3dUnappliedDraftFromHost(previous)).toBe("saved");
  const opening = resolveStudioBg3dOpening(props, null);
  const { restoredDraft, unappliedDraftEligible } = opening.resolution;
  expect(restoredDraft?.cast?.changes).toEqual([]);
  update({ openedUnappliedDraft: restoredDraft, unappliedDraftEligible, initialScene: opening.openingScene,
    floorPropDraftId: id, unappliedDraftOwnerKey: props.unappliedDraftOwnerKey, draftSourceSession: incoming,
    sharedStageSessionScopeKey: "next", attachmentByStorageModelIdRef, customModels });
  return { props, opening, previous, desk };
}

it("초안에서 책상의 이름을 바꾸고 숨겨도 복원 후 다시 다운로드하거나 배치하지 않는다", async () => {
  const current = stage();
  const { panel, update, begin, consumed, importer, statuses, retry, lead } = current;
  const { props, opening } = openDraft(current, true);
  update({ isRestoringScene: true });
  const mounted = render(panel(props));
  expect(screen.queryByRole("button", { name: "이어서 편집" })).toBeNull();
  update({ isRestoringScene: false, sceneRecoveryError: "missing" });
  mounted.rerender(panel(props));
  expect(screen.queryByRole("button", { name: "이어서 편집" })).toBeNull();
  update({ sceneRecoveryError: null, sharedCharacterStatuses: statuses("loading") });
  mounted.rerender(panel(props));
  expect(screen.getByRole("status").textContent).toContain("복원된 인물과 소품을 확인하고 있어요");
  expect(screen.queryByRole("button", { name: "인물 옆에 추가" })).toBeNull();
  update({ sharedCharacterStatuses: statuses("unavailable") });
  mounted.rerender(panel(props));
  expect(screen.getByRole("alert").textContent).toContain("인물을 불러오지 못했어요");
  expect(screen.queryByRole("button", { name: "인물 옆에 추가" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "인물 다시 불러오기" }));
  expect(retry).toHaveBeenCalledExactlyOnceWith(lead.runtimeKey);
  update({ sharedCharacterStatuses: statuses("ready") });
  mounted.rerender(panel(props));
  const proceed = screen.getByRole("button", { name: "이어서 편집" });
  expect(document.activeElement).toBe(proceed);
  expect(screen.getByRole("status").textContent).toContain("소품은 새로 추가하지 않았어요");
  expect(screen.queryByRole("button", { name: "인물 옆에 추가" })).toBeNull();
  expect(screen.getByText("학교 책상")).toBeTruthy();
  fireEvent.click(proceed);
  const resumed = { ...props, entryFloorProp: undefined };
  mounted.rerender(panel(resumed));
  expect(resolveStudioBg3dOpening(resumed, opening)).toBe(opening);
  expect(screen.queryByRole("dialog", { name: "장면 초안" })).toBeNull();
  expect(consumed).toHaveBeenCalledOnce();
  expect(begin).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  expect(importer).not.toHaveBeenCalled();
});

it.each(["없음", "다른 모델"] as const)("저장본의 책상이 실제 복원 장면에 %s 상태면 복원 성공을 표시하거나 중복 추가하지 않는다", async action => {
  const current = stage();
  const { panel, update, begin, consumed, importer } = current;
  const { props, desk } = openDraft(current, true);
  update({ customModels: action === "없음" ? [] : [{ ...desk, modelId: "different-storage" }] });
  render(panel(props));
  expect(screen.getByRole("alert").textContent).toContain("초안의 인물이나 소품 복원을 확인하지 못했어요");
  expect(screen.queryByText(/이 인물과 소품으로 작업하던 장면을 열었어요/)).toBeNull();
  expect(screen.queryByRole("button", { name: "인물 옆에 추가" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "이어서 편집" }));
  await act(async () => {});
  expect(consumed).toHaveBeenCalledOnce();
  expect(begin).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  expect(importer).not.toHaveBeenCalled();
});

it("첫 배치를 취소한 뒤 구도만 저장한 초안은 직접 요청할 때만 가구를 한 번 추가한다", async () => {
  const current = stage();
  const { panel, update, statuses, consumed, importer, begin } = current;
  update({ sharedCharacterStatuses: statuses("loading") });
  const first = render(panel());
  fireEvent.click(screen.getByRole("button", { name: "인물만 편집" }));
  expect(consumed).toHaveBeenCalledOnce();
  first.unmount();
  consumed.mockClear();
  const { props, opening } = openDraft(current, false);
  const mounted = render(panel(props));
  expect(screen.getByRole("status").textContent).toContain("선택한 소품이 없어요");
  expect(screen.getByRole("button", { name: "인물 옆에 추가" }).hasAttribute("disabled")).toBe(true);
  update({ sharedCharacterStatuses: statuses("ready") });
  mounted.rerender(panel(props));
  await act(async () => {});
  expect(begin).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "인물 옆에 추가" }));
  await waitFor(() => expect(consumed).toHaveBeenCalledOnce());
  mounted.rerender(panel(props));
  expect(begin).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledOnce();
  expect(importer).toHaveBeenCalledOnce();
  const call = importer.mock.calls[0];
  expect(call[3]).toBe("floor");
  expect(call[4]).toHaveLength(1);
  expect(call[4]?.[0]?.position?.[1]).toBe(0);
  expect(call[5]).toBeUndefined();
  expect(call[6]).toBeUndefined();
  expect(opening.openingScene.camera.fovDegrees).toBe(36);
  expect(resolveStudioBg3dOpening(props, null).resolution.restoredDraft).toBe(opening.resolution.restoredDraft);
});

it.each(["추가 취소", "인물 잠금", "새 초안", "중복 모델"])("초안에 추가 중 %s 상태가 되면 늦은 결과를 적용하지 않는다", async action => {
  const current = stage();
  const { panel, importer, update, lead, consumed } = current;
  const { props, previous, desk } = openDraft(current, false);
  const work = Promise.withResolvers<boolean>();
  importer.mockReturnValueOnce(work.promise);
  const mounted = render(panel(props));
  fireEvent.click(screen.getByRole("button", { name: "인물 옆에 추가" }));
  await waitFor(() => expect(importer).toHaveBeenCalledOnce());
  const call = importer.mock.calls[0];
  expect(call[7]?.()).toBe(true);
  if (action === "추가 취소") fireEvent.click(screen.getByRole("button", { name: action }));
  if (action === "인물 잠금") update({ sharedCharacters: [{ ...lead, locked: true }] });
  if (action === "새 초안") expect(persistStudioBg3dUnappliedDraftFromHost(previous)).toBe("saved");
  if (action === "중복 모델") update({ customModels: [desk] });
  mounted.rerender(panel(props));
  expect(call[7]?.()).toBe(false);
  expect(call[2]?.aborted).toBe(true);
  await act(async () => work.resolve(true));
  expect(consumed).toHaveBeenCalledTimes(action === "추가 취소" ? 1 : 0);
  expect(importer).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "인물 옆에 추가" })).toBeNull();
});

it("기존 장면·복구 초안·다른 도구의 시작 요청에는 자동 배치를 연결하지 않는다", async () => {
  const { panel, update, begin, incoming } = stage();
  const mounted = render(panel({ operation: "update" }));
  mounted.rerender(panel({ initialScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT }));
  mounted.rerender(panel({ initialDataUrl: "image" }));
  mounted.rerender(panel({ marketplaceModelId: "market" }));
  mounted.rerender(panel({ seedSceneTemplateId: "room" }));
  mounted.rerender(panel({ seedPrimitiveKind: "box" }));
  mounted.rerender(panel({ seedModelSourceId: "asset" }));
  mounted.rerender(panel({ sharedSceneSession: { ...incoming, enteringElementId: undefined } }));
  update({ initialScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
  mounted.rerender(panel());
  await act(async () => {});
  expect(screen.queryByRole("dialog", { name: "소품 배치" })).toBeNull();
  expect(begin).not.toHaveBeenCalled();
});

it("출연진 배치 요청은 소품이 가로채지 않는다", async () => {
  const { incoming, panel, update, begin, consumed } = stage();
  const cast = {
    lead: { position: [0, 0, 0], rotationY: 0 },
    guests: [{ modelId: "partner", position: [1, 0, 0], rotationY: 0, poseId: "relaxed-stand" }],
  } as const;
  const sharedSceneSession = { ...incoming, enteringCast: cast };
  update({ liveSharedSceneSession: sharedSceneSession });
  render(panel({ sharedSceneSession }));
  await act(async () => {});
  expect(screen.getByText("상대역 배치")).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "소품 배치" })).toBeNull();
  expect(consumed).toHaveBeenCalledTimes(1);
  expect(begin).not.toHaveBeenCalled();
});

it("같은 원고로 전달된 포즈 인형은 먼저 처리할 수 있도록 남겨 둔다", async () => {
  const { panel, begin, consumed } = stage();
  const destination = mannequinStageDestination("/studio/canvas");
  if (!destination) throw new Error("장면 주소 누락");
  const handoff = {
    id: "posed", owner: null, target: destination.target, figures: [],
    view: { position: [1, 2, 4], target: [0, 1, 0], fovDegrees: 30 },
  } as const;
  offerMannequinStage(handoff);
  try {
    render(<SessionContext value={{ data: null, ready: true, status: "unauthenticated", update: async () => null }}>
      <MemoryRouter initialEntries={[{ pathname: destination.href, state: { poseStageId: handoff.id } }]}>
        {panel()}
      </MemoryRouter>
    </SessionContext>);
    await act(async () => {});
    expect(isPendingMannequinStage(handoff)).toBe(true);
    expect(begin).not.toHaveBeenCalled();
    expect(consumed).toHaveBeenCalledTimes(1);
  } finally {
    releaseMannequinStage(handoff);
  }
});

it("생성 모델이 도착해 있으면 해당 작업과 결정을 유지한다", async () => {
  const { panel, begin, consumed } = stage();
  const finish = vi.fn();
  const controller = new AbortController();
  render(<StudioGeneratedModelContext value={{
    scope: "page", begin: vi.fn(), finish,
    incoming: { scope: "page", ownerId: null, origin: "user-file", controller, file: new File([], "model.glb"),
      placement: { classification: "prop", heightMeters: 1 } },
  }}>{panel()}</StudioGeneratedModelContext>);
  await act(async () => {});
  expect(begin).not.toHaveBeenCalled();
  expect(consumed).toHaveBeenCalledTimes(1);
  expect(controller.signal.aborted).toBe(false);
  expect(finish).not.toHaveBeenCalled();
});
