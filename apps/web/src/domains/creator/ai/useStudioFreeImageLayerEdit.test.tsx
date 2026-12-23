// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { resetStudioFreeLayerEditSessionForTest, setStudioFreeLayerEditRightsConfirmed } from "./studio-free-image-layer-edit-session";
import { useStudioFreeImageLayerEdit } from "./useStudioFreeImageLayerEdit";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

const runtime = vi.hoisted(() => ({
  snapshot: vi.fn(),
  rasterize: vi.fn(),
  erase: vi.fn(),
  edit: vi.fn(),
  expand: vi.fn(),
  relight: vi.fn(),
}));
vi.mock("./studio-free-image-layer-edit", () => ({
  snapshotStudioFreeLayerSource: runtime.snapshot,
  rasterizeStudioFreeLayerSelectionMask: runtime.rasterize,
  eraseStudioFreeLayerOnDevice: runtime.erase,
  editStudioFreeLayerWithFreeImage: runtime.edit,
  expandStudioFreeLayerWithFreeImage: runtime.expand,
}));

vi.mock("./studio-free-image-relight", () => ({ relightStudioFreeLayerWithFreeImage: runtime.relight }));

const server = vi.hoisted(() => ({
  status: null as unknown,
  quota: null as unknown,
  getStatus: vi.fn(async () => undefined),
}));
vi.mock("../workspace/server-ai-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../workspace/server-ai-client")>()),
  useStudioServerFreeImageStatus: () => server.status,
  useStudioServerFreeImageQuota: () => server.quota,
  readStudioServerFreeImageQuota: () => server.quota,
  getStudioServerAiStatus: server.getStatus,
}));

const auth = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => (auth.signedIn
    ? { status: "authenticated", ready: true, data: { user: { id: "artist-1" } } }
    : { status: "unauthenticated", ready: true, data: null }),
}));

type ImageLayer = Extract<El, { type: "image" }>;
const SRC = "data:image/png;base64,b3JpZ2luYWw=";
const IMAGE: ImageLayer = { id: "art", type: "image", src: SRC, x: 0, y: 0, width: 400, height: 300, rotation: 0 };
const OTHER: ImageLayer = { ...IMAGE, id: "other", src: "data:image/png;base64,b3RoZXI=" };
const MASK = "data:image/png;base64,bWFzaw==";
const RESULT = "data:image/png;base64,cmVzdWx0";
const PROVENANCE: StudioAiGeneratedAssetProvenance = {
  action: "edited", provider: "cloudflare", model: "klein", transport: "server", promptVersion: 1, createdAt: "2026-12-01T00:00:00.000Z",
};
const READY_STATUS = {
  configured: true, model: "schnell", width: 1024, height: 1024, userDailyLimit: 10,
  references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 },
};

interface Harness {
  readonly model: StudioInspectorAsideModel;
  readonly commit: Mock<(elements: El[]) => boolean>;
  readonly resetPixelSelectionState: Mock<(selection: unknown) => void>;
  readonly setSelectedId: Mock<(id: string | null) => void>;
}

function harness(selected: ImageLayer, overrides: Record<string, unknown> = {}, commitResult = true): Harness {
  const commit = vi.fn((_elements: El[]) => commitResult);
  const resetPixelSelectionState = vi.fn((_selection: unknown) => undefined);
  const setSelectedId = vi.fn((_id: string | null) => undefined);
  const model = {
    selected,
    selectedReadableImageSource: selected.src,
    elements: [selected],
    groups: [],
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    currentPageId: "page-1",
    pixelSel: null,
    commit,
    resetPixelSelectionState,
    setSelectedId,
    undoDocument: vi.fn(),
    canUndoDocument: true,
    ...overrides,
  } as unknown as StudioInspectorAsideModel;
  return { model, commit, resetPixelSelectionState, setSelectedId };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function renderReady(initial: Harness, mode: "remove" | "fill" | "expand" | "relight" = "remove") {
  const rendered = renderHook(({ model }) => useStudioFreeImageLayerEdit(model, mode), { initialProps: { model: initial.model } });
  await waitFor(() => expect(rendered.result.current.snapshot.status).toBe("ready"));
  act(() => rendered.result.current.setMask(MASK));
  return rendered;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  server.status = READY_STATUS;
  server.quota = null;
  auth.signedIn = true;
  runtime.snapshot.mockImplementation(async (src: string) => ({ ok: true, dataUrl: src, width: 800, height: 600 }));
  runtime.rasterize.mockReturnValue(null);
});

afterEach(() => {
  resetStudioFreeLayerEditSessionForTest();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("그림 레이어 AI 편집 훅", () => {
  it("기기에서 지우기는 백업과 함께 commit을 한 번 부르고 선택 이력을 새로 만든다", async () => {
    const pixelSel = { featherPx: 0, invert: false, subpaths: [] };
    const target = harness(IMAGE, { pixelSel });
    runtime.erase.mockResolvedValue({ ok: true, src: RESULT });
    const { result } = await renderReady(target);

    await act(async () => {
      await result.current.eraseOnDevice();
    });

    expect(runtime.erase).toHaveBeenCalledWith(expect.objectContaining({ sourceDataUrl: SRC, maskDataUrl: MASK }));
    expect(runtime.edit).not.toHaveBeenCalled();
    expect(target.commit).toHaveBeenCalledTimes(1);
    const committed = target.commit.mock.calls[0]?.[0] ?? [];
    expect(committed.map((el) => el.id)).toEqual(["art-ai-edit-original", "art"]);
    expect(committed[1]).toMatchObject({ src: RESULT });
    expect(committed[1] && "aiProvenance" in committed[1]).toBe(false);
    expect(target.resetPixelSelectionState).toHaveBeenCalledWith(pixelSel);
    expect(result.current.notice).toEqual({ kind: "applied" });
  });

  it("AI 채우기는 권리를 확인하기 전에는 보내지 않는다", async () => {
    const { result } = await renderReady(harness(IMAGE), "fill");
    act(() => result.current.setPrompt("노을 하늘"));
    await act(async () => {
      await result.current.runAi("fill");
    });
    expect(result.current.notice).toEqual({ kind: "rightsRequired" });
    expect(runtime.edit).not.toHaveBeenCalled();
  });

  it("대화 상자가 다른 대상을 보는 사이 온 결과는 보관하고, 같은 대상으로 돌아오면 적용한다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const first = harness(IMAGE);
    const pending = deferred<unknown>();
    runtime.edit.mockReturnValue(pending.promise);
    const rendered = await renderReady(first, "fill");
    act(() => rendered.result.current.setPrompt("노을 하늘"));
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = rendered.result.current.runAi("fill");
    });
    await waitFor(() => expect(rendered.result.current.aiRunning).toBe(true));

    const elsewhere = harness(OTHER);
    rendered.rerender({ model: elsewhere.model });
    await act(async () => {
      pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE } });
      await running;
    });
    expect(first.commit).not.toHaveBeenCalled();
    expect(elsewhere.commit).not.toHaveBeenCalled();

    const back = harness(IMAGE);
    rendered.rerender({ model: back.model });
    await waitFor(() => expect(rendered.result.current.entry?.status).toBe("ready"));
    const entry = rendered.result.current.entry;
    if (!entry) throw new Error("보관한 결과가 없어요.");
    await act(async () => {
      rendered.result.current.applyEntry(entry);
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(back.commit).toHaveBeenCalledTimes(1);
    expect((back.commit.mock.calls[0]?.[0] ?? [])[1]).toMatchObject({ src: RESULT, aiProvenance: PROVENANCE });
    expect(rendered.result.current.entry).toBeUndefined();
  });

  it("commit이 거절되면 결과를 보관한 채 알리고, 적용하거나 버리기 전에는 같은 레이어의 AI를 다시 보내지 않는다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const refused = harness(IMAGE, {}, false);
    runtime.edit.mockResolvedValue({ ok: true, data: { src: RESULT, provenance: PROVENANCE } });
    const { result } = await renderReady(refused, "remove");
    await act(async () => {
      await result.current.runAi("remove");
    });
    await waitFor(() => expect(result.current.notice).toEqual({ kind: "refused" }));
    expect(refused.commit).toHaveBeenCalledTimes(1);
    expect(result.current.entry).toMatchObject({ status: "ready", result: { src: RESULT } });
    expect(result.current.aiLock).toBe("pendingResult");
    await act(async () => {
      await result.current.runAi("remove");
    });
    expect(runtime.edit).toHaveBeenCalledTimes(1);
    const kept = result.current.entry;
    if (!kept) throw new Error("보관한 결과가 없어요.");
    act(() => result.current.discard(kept));
    expect(result.current.aiLock).toBeNull();
  });

  it("결과를 만든 뒤 그림이 바뀌었으면 덮어쓰지 않고 새 레이어로만 넣는다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const before = harness(IMAGE);
    const pending = deferred<unknown>();
    runtime.edit.mockReturnValue(pending.promise);
    const rendered = await renderReady(before, "remove");
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = rendered.result.current.runAi("remove");
    });
    const changed = harness({ ...IMAGE, src: "data:image/png;base64,Y2hhbmdlZA==" }, { selectedReadableImageSource: SRC });
    rendered.rerender({ model: changed.model });
    await act(async () => {
      pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE } });
      await running;
    });
    await waitFor(() => expect(rendered.result.current.notice).toEqual({ kind: "stale" }));
    expect(changed.commit).not.toHaveBeenCalled();
    const entry = rendered.result.current.entry;
    expect(entry?.stale).toBe(true);
    if (!entry) return;
    // 새 레이어도 문서를 고치므로 검토 잠금 중에는 넣지 않는다.
    const reviewing = harness({ ...IMAGE, src: "data:image/png;base64,Y2hhbmdlZA==" }, { selectedReadableImageSource: SRC, activeSurfaceReviewLocked: true });
    rendered.rerender({ model: reviewing.model });
    act(() => rendered.result.current.applyAsNewLayer(entry));
    expect(reviewing.commit).not.toHaveBeenCalled();
    expect(rendered.result.current.notice).toEqual({ kind: "target", code: "reviewLocked" });
    rendered.rerender({ model: changed.model });
    act(() => rendered.result.current.applyAsNewLayer(entry));
    const inserted = changed.commit.mock.calls[0]?.[0] ?? [];
    expect(inserted.map((el) => el.id)[0]).toBe("art");
    expect(inserted[1]).toMatchObject({ src: RESULT, name: "AI 편집 결과", hidden: false, locked: false });
    expect(changed.setSelectedId).toHaveBeenCalledWith(inserted[1]?.id);
    expect(rendered.result.current.entry).toBeUndefined();
  });

  it("오늘 장수를 다 썼거나 무료 이미지 AI가 준비되지 않으면 AI를 잠그고 보내지 않는다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    server.quota = { userRemaining: 0, userDailyLimit: 10, utcDate: "2026-12-01" };
    const { result } = await renderReady(harness(IMAGE));
    expect(result.current.aiLock).toBe("exhausted");
    await act(async () => {
      await result.current.runAi("remove");
    });
    expect(runtime.edit).not.toHaveBeenCalled();

    // 서비스 전체 한도·제공자 속도 제한은 하루 잠금이 아니라 잠시 쉼이다.
    server.quota = { coolingDownUntil: Date.now() + 60_000, utcDate: "2026-12-01" };
    const cooling = await renderReady(harness(IMAGE));
    expect(cooling.result.current.aiLock).toBe("coolingDown");
    server.status = null;
    const unavailable = await renderReady(harness(IMAGE));
    expect(unavailable.result.current.aiLock).toBe("unavailable");
    expect(server.getStatus).toHaveBeenCalled();
  });

  it("로그인하지 않았으면 AI를 잠그고 그림을 보내지 않지만, 기기에서 지우기는 된다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    auth.signedIn = false;
    const target = harness(IMAGE);
    runtime.erase.mockResolvedValue({ ok: true, src: RESULT });
    const { result } = await renderReady(target);
    expect(result.current.aiLock).toBe("signedOut");
    await act(async () => {
      await result.current.runAi("remove");
    });
    expect(runtime.edit).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.eraseOnDevice();
    });
    expect(target.commit).toHaveBeenCalledTimes(1);
  });

  it("서비스 전체 한도·속도 제한 오류는 UTC 자정이 아니라 잠시 뒤 다시 하라고 알린다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    runtime.edit.mockImplementation(async () => {
      server.quota = { coolingDownUntil: Date.now() + 60_000, utcDate: "2026-12-01" };
      return { ok: false, code: "free_exhausted", error: "무료 이미지 AI에 요청이 몰렸거나 오늘 서비스 전체 한도를 다 썼어요. 잠시 뒤 다시 시도해 보세요. 계속 막히면 UTC 자정 이후에 쓰거나 통합 AI 설정에서 내 이미지 API 키를 연결하세요." };
    });
    const { result } = await renderReady(harness(IMAGE));
    await act(async () => {
      await result.current.runAi("remove");
    });
    await waitFor(() => expect(result.current.notice).toEqual({
      kind: "server",
      text: "무료 이미지 AI 요청이 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요. 기기에서 지우기는 계속 쓸 수 있어요.",
    }));
    expect(result.current.entry).toBeUndefined();
  });

  it("기기 지우기가 끝난 뒤 반영 전에 대화 상자가 닫히면 커밋하지 않는다", async () => {
    const target = harness(IMAGE);
    runtime.erase.mockResolvedValue({ ok: true, src: RESULT });
    const rendered = await renderReady(target);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    let erasing: Promise<void> = Promise.resolve();
    act(() => {
      erasing = rendered.result.current.eraseOnDevice();
    });
    await waitFor(() => expect(frames).toHaveLength(1));
    rendered.unmount();
    await act(async () => {
      frames[0]?.(0);
      await erasing;
    });
    expect(target.commit).not.toHaveBeenCalled();
  });

  it("마스터 편집 중이면 막고 기기 지우기도 하지 않는다", async () => {
    const master = harness(IMAGE, { masterEditMode: true });
    const { result } = await renderReady(master);
    expect(result.current.blocked).toBe("masterEdit");
    await act(async () => {
      await result.current.eraseOnDevice();
    });
    expect(result.current.notice).toEqual({ kind: "target", code: "masterEdit" });
    expect(runtime.erase).not.toHaveBeenCalled();
    expect(master.commit).not.toHaveBeenCalled();
  });

  it("페이지 너비까지 넓힐 때는 이 페이지의 너비를 쓴다", async () => {
    const { result } = await renderReady(harness(IMAGE, { canvasW: 600 }), "expand");
    act(() => result.current.setExpandRequest({ kind: "page" }));
    // 화면에서 200만큼 모자라고 원본은 두 배로 촘촘하다: 800 + 400.
    expect(result.current.expandPlan).toMatchObject({ ok: true, width: 1200, height: 600 });
  });

  it("넓히기는 계획한 여백으로 보내고 프레임을 함께 반영한다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const target = harness(IMAGE);
    runtime.expand.mockResolvedValue({ ok: true, data: { src: RESULT, provenance: PROVENANCE, width: 800, height: 900 } });
    const { result } = await renderReady(target, "expand");
    act(() => result.current.setExpandRequest({ kind: "sides", sides: { top: false, bottom: true, left: false, right: false }, ratio: 0.5 }));
    expect(result.current.expandPlan).toMatchObject({ ok: true, width: 800, height: 900 });
    await act(async () => {
      await result.current.runAi("expand");
    });
    await waitFor(() => expect(target.commit).toHaveBeenCalledTimes(1));
    expect(runtime.expand).toHaveBeenCalledWith(expect.objectContaining({ padding: { left: 0, right: 0, top: 0, bottom: 300 } }));
    expect((target.commit.mock.calls[0]?.[0] ?? [])[1]).toMatchObject({ src: RESULT, x: 0, y: 0, width: 400, height: 450 });
    expect(target.resetPixelSelectionState).toHaveBeenCalledWith(null);
  });

  it("넓히기 결과를 기다리는 사이 옮기거나 키웠으면 반영할 때의 위치·크기로 프레임을 다시 계산한다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const pending = deferred<unknown>();
    runtime.expand.mockReturnValue(pending.promise);
    const rendered = await renderReady(harness(IMAGE), "expand");
    act(() => rendered.result.current.setExpandRequest({ kind: "sides", sides: { top: false, bottom: true, left: false, right: false }, ratio: 0.5 }));
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = rendered.result.current.runAi("expand");
    });
    await waitFor(() => expect(rendered.result.current.aiRunning).toBe(true));
    // 요청 때는 (0, 0) 400×300이었고, 결과가 오기 전에 (40, 50) 800×600으로 옮기고 키웠다(같은 그림).
    const moved = harness({ ...IMAGE, x: 40, y: 50, width: 800, height: 600 });
    rendered.rerender({ model: moved.model });
    await act(async () => {
      pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE, width: 800, height: 900 } });
      await running;
    });
    await waitFor(() => expect(moved.commit).toHaveBeenCalledTimes(1));
    expect((moved.commit.mock.calls[0]?.[0] ?? [])[1]).toMatchObject({ src: RESULT, x: 40, y: 50, width: 800, height: 900 });
  });

  it("넓히기 결과를 기다리는 사이 기울였으면 반영하지 않고 결과를 남긴다", async () => {
    setStudioFreeLayerEditRightsConfirmed(true);
    const pending = deferred<unknown>();
    runtime.expand.mockReturnValue(pending.promise);
    const rendered = await renderReady(harness(IMAGE), "expand");
    act(() => rendered.result.current.setExpandRequest({ kind: "sides", sides: { top: false, bottom: true, left: false, right: false }, ratio: 0.5 }));
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = rendered.result.current.runAi("expand");
    });
    await waitFor(() => expect(rendered.result.current.aiRunning).toBe(true));
    const skewed = harness({ ...IMAGE, skewX: 10 });
    rendered.rerender({ model: skewed.model });
    await act(async () => {
      pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE, width: 800, height: 900 } });
      await running;
    });
    await waitFor(() => expect(rendered.result.current.notice).toEqual({ kind: "target", code: "skewed" }));
    expect(skewed.commit).not.toHaveBeenCalled();
    expect(rendered.result.current.entry).toMatchObject({ status: "ready", result: { src: RESULT } });
  });
});

describe("AI 조명 보정의 사용자 적용 경계", () => {
  it("마스크 없이 생성하고 자동 적용하지 않으며 수동 삽입 한 번으로 원본을 보존한다", async () => {
    const initial = harness(IMAGE);
    runtime.relight.mockResolvedValue({ ok: true, data: { src: RESULT, provenance: PROVENANCE } });
    const { result } = await renderReady(initial, "relight");
    act(() => { result.current.setMask(""); setStudioFreeLayerEditRightsConfirmed(true); });
    await act(() => result.current.runAi("relight"));
    await waitFor(() => expect(result.current.entry?.status).toBe("ready"));
    expect(runtime.relight).toHaveBeenCalledTimes(1);
    expect(runtime.edit).not.toHaveBeenCalled(); expect(initial.commit).not.toHaveBeenCalled();
    const entry = result.current.entry;
    if (!entry) throw new Error("missing preview");
    act(() => result.current.applyAsNewLayer(entry));
    expect(initial.commit).toHaveBeenCalledTimes(1);
    const elements = initial.commit.mock.calls[0]?.[0];
    expect(elements?.find((element) => element.id === IMAGE.id)).toMatchObject({ src: SRC, hidden: true });
    expect(elements?.find((element) => element.id !== IMAGE.id)).toMatchObject({ src: RESULT, aiProvenance: PROVENANCE });
    expect(initial.resetPixelSelectionState).toHaveBeenCalledWith(null);
    expect(result.current.entry).toBeUndefined();
  });

  it("원고·페이지·선택이 바뀌었다 돌아와도 이전 결과를 넣지 않는다", async () => {
    const initial = harness(IMAGE), pending = deferred<{ ok: true; data: { src: string; provenance: StudioAiGeneratedAssetProvenance } }>();
    runtime.relight.mockReturnValue(pending.promise);
    const { result, rerender } = await renderReady(initial, "relight");
    act(() => setStudioFreeLayerEditRightsConfirmed(true));
    let work: Promise<void> | undefined;
    act(() => { work = result.current.runAi("relight"); });
    await waitFor(() => expect(runtime.relight).toHaveBeenCalledTimes(1));
    rerender({ model: { ...initial.model, elements: [OTHER], selected: OTHER, selectedReadableImageSource: OTHER.src, currentPageId: "page-2" } });
    rerender({ model: initial.model });
    await act(async () => { pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE } }); await work; });
    expect(initial.commit).not.toHaveBeenCalled(); expect(result.current.entry).toBeUndefined();
  });

  it("닫으면 진행 요청을 중단하고 늦은 응답은 문서를 고치지 않는다", async () => {
    const initial = harness(IMAGE), pending = deferred<{ ok: true; data: { src: string; provenance: StudioAiGeneratedAssetProvenance } }>();
    const signals: AbortSignal[] = [];
    runtime.relight.mockImplementation((input: { signal: AbortSignal }) => { signals.push(input.signal); return pending.promise; });
    const { result, unmount } = await renderReady(initial, "relight");
    act(() => setStudioFreeLayerEditRightsConfirmed(true));
    let work: Promise<void> | undefined;
    act(() => { work = result.current.runAi("relight"); });
    await waitFor(() => expect(signals).toHaveLength(1));
    unmount();
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => { pending.resolve({ ok: true, data: { src: RESULT, provenance: PROVENANCE } }); await work; });
    expect(initial.commit).not.toHaveBeenCalled();
  });

  it("생성 뒤 생긴 협업 잠금과 commit 거절에서도 결과를 강제로 넣지 않는다", async () => {
    const initial = harness(IMAGE, {}, false);
    runtime.relight.mockResolvedValue({ ok: true, data: { src: RESULT, provenance: PROVENANCE } });
    const { result, rerender } = await renderReady(initial, "relight");
    act(() => setStudioFreeLayerEditRightsConfirmed(true));
    await act(() => result.current.runAi("relight"));
    await waitFor(() => expect(result.current.entry?.status).toBe("ready"));
    const entry = result.current.entry;
    if (!entry) throw new Error("missing preview");
    rerender({ model: { ...initial.model, collaborationDocumentLocked: true } });
    act(() => result.current.applyAsNewLayer(entry));
    expect(initial.commit).not.toHaveBeenCalled();
    expect(result.current.notice).toEqual({ kind: "target", code: "collabLocked" });
    rerender({ model: initial.model });
    act(() => result.current.applyAsNewLayer(entry));
    expect(initial.commit).toHaveBeenCalledTimes(1);
    expect(result.current.notice).toEqual({ kind: "refused" });
    expect(result.current.entry?.status).toBe("ready");
  });
});
