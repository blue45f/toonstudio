// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioReverseAssetKitPanelProps } from "../reverse-kit/StudioReverseAssetKitPanel";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { StudioStageAssistantLibrary } from "./StudioStageAssistantLibrary";

const { bind } = vi.hoisted(() => ({
  bind: vi.fn<(props: StudioReverseAssetKitPanelProps) => void>(),
}));
vi.mock("../reverse-kit/StudioReverseAssetKitPanel", () => ({
  StudioReverseAssetKitPanel: (props: StudioReverseAssetKitPanelProps) => {
    bind(props);
    return <div role="region" aria-label="입체화" />;
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Importer = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

function prepare() {
  const source = new AbortController();
  const stage = new AbortController();
  const entered = vi.fn(() => ({ signal: stage.signal, isCurrent: () => !stage.signal.aborted, allowInitialCamera: false }));
  const insert = vi.fn<Importer>().mockResolvedValue(true);
  const physics = { current: { customModels: [] } };
  const host = createHost({ beginStageImport: entered, importMarketplaceModelFiles: insert, physicsRuntimeSourceRef: physics });
  const browse = vi.fn();
  const done = vi.fn();
  const element = (key: string, busy = false, goal: "background" | "props" = "props") =>
    <StudioStageAssistantLibrary h={{ ...host, cutDocumentKey: key }} goal={goal} busy={busy} onAdd={vi.fn()}
      genre={null} onGenreChange={vi.fn()} preview={null} onBrowse={browse} onFilePlaced={done}>
      <p>기본 목록</p>
    </StudioStageAssistantLibrary>;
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
  return { host, element, ui, open, source, stage, entered, insert, physics, browse, done };
}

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
