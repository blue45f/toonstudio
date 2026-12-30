// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "../cuttoon-editor/studio-artwork-selection";
import type { StudioReverseAssetKitPanelProps } from "../reverse-kit/StudioReverseAssetKitPanel";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { StudioStageAssistantLibrary } from "./StudioStageAssistantLibrary";

type RenderArtwork = typeof import("../cuttoon-editor/studio-artwork-prop-source").renderStudioArtworkProp;
const { bind, renderArtwork } = vi.hoisted(() => ({
  bind: vi.fn<(props: StudioReverseAssetKitPanelProps) => void>(),
  renderArtwork: vi.fn<RenderArtwork>(),
}));
vi.mock("../cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: renderArtwork }));
vi.mock("../reverse-kit/StudioReverseAssetKitPanel", () => ({
  StudioReverseAssetKitPanel: (props: StudioReverseAssetKitPanelProps) => {
    bind(props);
    return <div role="region" aria-label="입체화" />;
  },
}));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const { userId, authGeneration } = useApp.getState();
beforeEach(() => {
  renderArtwork.mockReset().mockResolvedValue({ ok: true, dataUrl: png });
});
afterEach(() => {
  cleanup();
  useApp.setState({ userId, authGeneration });
  vi.clearAllMocks();
});

type Importer = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

function selected(patch: Partial<StudioArtworkSelection> = {}): StudioArtworkSelection {
  return {
    ownerId: userId, documentKey: "drawing", pageId: "sheet", locked: false,
    elements: [{ type: "image", id: "phone", src: png, x: 0, y: 0, width: 77, height: 96, rotation: 0 }],
    ids: ["phone"], groups: [], hidden: new Set(), pixelOwner: () => "phone",
    pixels: { subpaths: [{ mode: "add", points: [{ x: 0.25, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }], featherPx: 0, invert: false },
    captureValidity: () => () => true,
    rasterContext: () => { throw new Error("원고 전체를 읽으면 안 됩니다."); },
    ...patch,
  };
}

function prepare(artwork: StudioArtworkSelection | null = null) {
  const source = new AbortController();
  const stage = new AbortController();
  const entered = vi.fn(() => ({ signal: stage.signal, isCurrent: () => !stage.signal.aborted, allowInitialCamera: false }));
  const insert = vi.fn<Importer>().mockResolvedValue(true);
  const physics = { current: { customModels: [] } };
  const host = createHost({ beginStageImport: entered, importMarketplaceModelFiles: insert, physicsRuntimeSourceRef: physics });
  const browse = vi.fn();
  const done = vi.fn();
  const element = (key: string, busy = false, goal: "background" | "props" = "props", selection = artwork) =>
    <StudioArtworkSelectionContext.Provider value={selection}>
      <StudioStageAssistantLibrary h={{ ...host, cutDocumentKey: key }} goal={goal} busy={busy} onAdd={vi.fn()}
        genre={null} onGenreChange={vi.fn()} preview={null} onBrowse={browse} onFilePlaced={done}>
        <p>기본 목록</p>
      </StudioStageAssistantLibrary>
    </StudioArtworkSelectionContext.Provider>;
  const ui = render(element("first"));
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "원고에서 추출" }));
    await screen.findByRole("region", { name: "입체화" });
    const props = bind.mock.calls.at(-1)?.[0];
    if (!props?.propsOnly || !props.onPlaceProp) throw new Error("소품 추출 경로가 열리지 않았습니다.");
    const place = props.onPlaceProp;
    const file = new File(["glb"], "백자 찻잔.glb", { type: "model/gltf-binary" });
    return (height = 0.72, unknown = false) => place(file,
      { status: unknown ? "unknown" : "owned", commercialUse: true }, source.signal, height);
  };
  const read = async (name = "원고에서 선택한 그림 사용") => {
    fireEvent.click(screen.getByRole("button", { name }));
    await screen.findByRole("button", { name: "다른 파일로 바꾸기" });
    await screen.findByRole("region", { name: "입체화" });
    const props = bind.mock.calls.at(-1)?.[0];
    expect(props?.selectionOnly).toBe(true);
    expect(props?.initialSourceDataUrl).toBe(png);
    const place = props?.onPlaceProp;
    if (!place) throw new Error("선택한 그림의 장면 배치가 연결되지 않았습니다.");
    return () => place(new File(["glb"], "휴대폰.glb", { type: "model/gltf-binary" }),
      { status: "owned", commercialUse: true }, source.signal, 0.14);
  };
  return { host, element, ui, open, read, source, stage, entered, insert, physics, browse, done };
}

describe("편집 중인 원고에서 선택한 그림", () => {
  it("원고 선택이 없거나 잠긴 원고·다른 계정이면 파일만 받고 그림을 읽지 않는다", async () => {
    const { ui, open, element } = prepare();
    await open();
    for (const selection of [null, selected({ ids: [] }), selected({ locked: true }), selected({ ownerId: "other" })]) {
      ui.rerender(element("first", false, "props", selection));
      expect(screen.queryByRole("button", { name: "원고에서 선택한 그림 사용" })).toBeNull();
      expect(bind.mock.calls.at(-1)?.[0].initialSourceDataUrl).toBeUndefined();
    }
    expect(renderArtwork).not.toHaveBeenCalled();
  });

  it("요청한 영역만 미리 보고 직접 배치하면 권리와 높이를 한 번 넘기며 반입 중 상태 전환은 허용한다", async () => {
    const artwork = selected();
    const { open, read, ui, element, insert, done, entered } = prepare(artwork);
    const file = await open();
    expect(renderArtwork).not.toHaveBeenCalled();
    const place = await read();
    expect(renderArtwork).toHaveBeenCalledOnce();
    const call = renderArtwork.mock.calls[0];
    expect(call?.[0]).toBe(artwork);
    expect(call?.[0].pixels).toBe(artwork.pixels);
    expect(call?.[2]()).toBe(true);
    expect(await file()).toBe(false);
    expect(entered).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    const request = Promise.withResolvers<boolean>();
    insert.mockReturnValueOnce(request.promise);
    const pending = place();
    expect(await place()).toBe(false);
    ui.rerender(element("first", true));
    expect(insert).toHaveBeenCalledOnce();
    const args = insert.mock.calls[0];
    expect(args?.[1]).toEqual({ status: "owned", commercialUse: true });
    expect(args?.[4]).toMatchObject([{ source: "studio-generated", classification: "prop", heightMeters: 0.14, label: "휴대폰" }]);
    expect(args?.[7]?.()).toBe(true);
    request.resolve(true);
    expect(await pending).toBe(true);
    expect(done).toHaveBeenCalledOnce();
  });

  it("권리 제한 사유를 알리고 읽기 재시도와 파일 전환 때 이전 배치 요청을 버린다", async () => {
    const { open, read, ui, element, insert } = prepare(selected());
    await open();
    renderArtwork.mockResolvedValueOnce({ ok: false, reason: "rights" });
    fireEvent.click(screen.getByRole("button", { name: "원고에서 선택한 그림 사용" }));
    expect((await screen.findByRole("alert")).textContent).toContain("이용 권리가 제한");
    expect(bind.mock.calls.at(-1)?.[0].initialSourceDataUrl).toBeUndefined();
    const place = await read("원고 선택 다시 읽기");
    expect(screen.queryByRole("alert")).toBeNull();
    const replace = screen.getByRole("button", { name: "다른 파일로 바꾸기" });
    expect(document.activeElement).toBe(replace);
    fireEvent.click(replace);
    expect(renderArtwork.mock.calls[1]?.[1].aborted).toBe(true);
    expect(await place()).toBe(false);
    expect(insert).not.toHaveBeenCalled();
    const file = bind.mock.calls.at(-1)?.[0];
    expect(file?.selectionOnly).toBe(false);
    expect(file?.initialSourceDataUrl).toBeUndefined();
    ui.rerender(element("first", false, "props", null));
    expect(await file?.onPlaceProp?.(new File(["glb"], "파일.glb"), { status: "owned", commercialUse: true },
      new AbortController().signal, 0.14)).toBe(true);
    expect(insert).toHaveBeenCalledOnce();
  });

  it.each(["준비 취소", "선택 영역", "원고", "계정", "세션", "닫기"])("%s 변경 후 늦게 읽힌 원고를 폐기한다", async reason => {
    const artwork = selected();
    const { open, ui, element, insert } = prepare(artwork);
    const late = Promise.withResolvers<Awaited<ReturnType<RenderArtwork>>>();
    renderArtwork.mockReturnValueOnce(late.promise);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "원고에서 선택한 그림 사용" }));
    await waitFor(() => expect(renderArtwork).toHaveBeenCalledOnce());
    const request = renderArtwork.mock.calls[0];
    expect(request?.[2]()).toBe(true);
    if (reason === "준비 취소") fireEvent.click(screen.getByRole("button", { name: "준비 취소" }));
    if (reason === "선택 영역") ui.rerender(element("first", false, "props", { ...artwork, pixels: null }));
    if (reason === "원고") ui.rerender(element("first", false, "props", { ...artwork, documentKey: "second" }));
    if (reason === "계정") act(() => { useApp.setState({ userId: "other" }); });
    if (reason === "세션") act(() => { useApp.setState({ authGeneration: authGeneration + 1 }); });
    if (reason === "닫기") ui.unmount();
    expect(request?.[1].aborted).toBe(true);
    expect(request?.[2]()).toBe(false);
    await act(async () => {
      late.resolve({ ok: true, dataUrl: png });
      await late.promise;
    });
    expect(bind.mock.calls.some(([props]) => props.initialSourceDataUrl)).toBe(false);
    expect(insert).not.toHaveBeenCalled();
  });

  it("화면이 다시 그려지기 전에도 원고가 바뀌면 장면 반입을 시작하지 않는다", async () => {
    let valid = true;
    const { open, read, entered } = prepare(selected({ captureValidity: () => () => valid }));
    await open();
    const place = await read();
    valid = false;
    await act(async () => { expect(await place()).toBe(false); });
    expect(screen.getByRole("alert").textContent).toContain("선택이 바뀌었어요");
    expect(entered).not.toHaveBeenCalled();
  });

  it.each(["선택", "잠금", "원고", "계정", "세션"])("%s 변경 중인 반입을 중단하고 성공 알림을 보내지 않는다", async reason => {
    const artwork = selected();
    const { open, read, ui, element, insert, done } = prepare(artwork);
    const request = Promise.withResolvers<boolean>();
    insert.mockReturnValueOnce(request.promise);
    await open();
    const place = await read();
    const pending = place();
    const call = insert.mock.calls[0];
    expect(call?.[7]?.()).toBe(true);
    if (reason === "선택") ui.rerender(element("first", false, "props", { ...artwork, ids: ["another"] }));
    if (reason === "잠금") ui.rerender(element("first", false, "props", { ...artwork, locked: true }));
    if (reason === "원고") ui.rerender(element("first", false, "props", { ...artwork, pageId: "other" }));
    if (reason === "계정") act(() => { useApp.setState({ userId: "other" }); });
    if (reason === "세션") act(() => { useApp.setState({ authGeneration: authGeneration + 1 }); });
    expect(call?.[2]?.aborted).toBe(true);
    expect(call?.[7]?.()).toBe(false);
    request.resolve(true);
    expect(await pending).toBe(false);
    expect(done).not.toHaveBeenCalled();
  });
});

describe("원고의 소품을 장면에 놓기", () => {
  it("소품에서만 추출을 열고 실제 높이와 원화 권리를 현재 장면 작업 한 번에 전달한다", async () => {
    const { element, ui, open, insert, browse, done } = prepare();
    ui.rerender(element("first", false, "background"));
    expect(screen.queryByRole("button", { name: "원고에서 추출" })).toBeNull();
    expect(bind).not.toHaveBeenCalled();
    ui.rerender(element("first"));
    const place = await open();
    expect(browse).toHaveBeenCalledOnce();
    const first = place();
    expect(await place()).toBe(false);
    expect(await first).toBe(true);
    expect(insert).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledWith([expect.objectContaining({ name: "백자 찻잔.glb" })],
      { status: "owned", commercialUse: true }, expect.any(AbortSignal), "floor",
      [expect.objectContaining({ source: "studio-generated", classification: "prop", heightMeters: 0.72, label: "백자 찻잔" })],
      undefined, undefined, expect.any(Function), expect.any(Function));
    expect(done).toHaveBeenCalledOnce();
  });

  it("원고 권리를 확인하지 않은 채 들어온 상업 이용 표시는 제거하고 저장 후 알림 오류가 나도 배치를 반복하지 않는다", async () => {
    const { open, insert, done } = prepare();
    insert.mockImplementationOnce(async (...args) => {
      args[8]?.();
      throw new Error("알림 실패");
    });
    const place = await open();
    expect(await place(0.4, true)).toBe(true);
    expect(insert.mock.calls[0]?.[1]).toEqual({ status: "unknown", commercialUse: false });
    expect(done).toHaveBeenCalledOnce();
  });

  it.each(["다른 원고", "분석 취소", "장면 전환", "닫기"])("%s 뒤 도착한 결과는 현재 작업에 쓰지 않는다", async kind => {
    const { open, ui, element, source, stage, insert, done } = prepare();
    const request = Promise.withResolvers<boolean>();
    insert.mockReturnValueOnce(request.promise);
    const place = await open();
    const pending = place();
    const call = insert.mock.calls[0];
    expect(call?.[7]?.()).toBe(true);
    if (kind === "다른 원고") ui.rerender(element("second"));
    if (kind === "분석 취소") source.abort();
    if (kind === "장면 전환") stage.abort();
    if (kind === "닫기") ui.unmount();
    expect(call?.[2]?.aborted).toBe(true);
    expect(call?.[7]?.()).toBe(false);
    request.resolve(false);
    expect(await pending).toBe(false);
    expect(done).not.toHaveBeenCalled();
  });

  it("도중에 장면 내용이 바뀌면 준비 중인 배치를 취소하고 다음 요청에서 다시 읽는다", async () => {
    const { open, physics, insert, done } = prepare();
    insert.mockImplementationOnce(async (...args) => {
      physics.current = { customModels: [] };
      return Boolean(args[7]?.());
    });
    const place = await open();
    expect(await place()).toBe(false);
    expect(done).not.toHaveBeenCalled();
    expect(await place()).toBe(true);
    expect(done).toHaveBeenCalledOnce();
  });

  it("높이가 유효하지 않거나 장면이 잠겼을 때는 파일 읽기를 시작하지 않는다", async () => {
    const { open, entered, ui, element } = prepare();
    const place = await open();
    for (const height of [0, -1, Number.NaN, 5, Number.POSITIVE_INFINITY]) expect(await place(height)).toBe(false);
    ui.rerender(element("first", true));
    const props = bind.mock.calls.at(-1)?.[0];
    const file = new File(["glb"], "찻잔.glb");
    expect(await props?.onPlaceProp?.(file, { status: "owned", commercialUse: true },
      new AbortController().signal, 0.4)).toBe(false);
    expect(entered).not.toHaveBeenCalled();
  });
});
