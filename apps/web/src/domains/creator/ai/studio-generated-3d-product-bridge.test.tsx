// @vitest-environment jsdom

import { StrictMode, useContext, useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAuthSession, persistSession } from "@/platform/auth-session-bridge";
import { useApp } from "@/shared/lib/store";

import { StudioStageGeneratedModel } from "../bg3d/StudioStageGeneratedModel";
import type { StudioStageSpawnerHostLike } from "../bg3d/studio-stage-actor-spawner";
import { StudioGeneratedModelContext, useStudioGenerated3dHostBridge } from "./studio-generated-3d-product-bridge";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/shared/lib/toast-store", () => ({ toast }));

const revisionId = `3drev_${"a".repeat(24)}`;
const input = () => ({ ownerId: "artist", revisionId, placement: { classification: "character" as const, heightMeters: 1.68 }, blob: new Blob([new Uint8Array(32)]) });
type ImportFiles = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;

function ImportButton({ open, id }: { readonly open: () => void; readonly id: string }) {
  const bridge = useContext(StudioGeneratedModelContext);
  return <button onClick={() => {
    if (bridge?.begin(input())) open();
  }}>{id}</button>;
}

function host() {
  const controller = new AbortController();
  return {
    importMarketplaceModelFiles: vi.fn<ImportFiles>().mockResolvedValue(true),
    beginStageImport: () => ({
      signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: true,
    }),
    controller,
  };
}
type Props = {
  readonly receiver: ReturnType<typeof host>;
  readonly document?: string;
  readonly owner?: string | null;
  readonly ready?: boolean;
  readonly enabled?: boolean;
  readonly id?: string;
};

function Editor({ receiver, document = "work/one", owner = "artist", ready = true, enabled = true, id = "넣기" }: Props) {
  const [open, setOpen] = useState(false);
  const bridge = useStudioGenerated3dHostBridge(document, owner, open, enabled);
  return <StudioGeneratedModelContext.Provider value={bridge}>
    {open ? <>
      <StudioStageGeneratedModel key={id} host={receiver} ready={ready} />
      <button onClick={() => setOpen(false)}>닫기</button>
    </> : <ImportButton id={id} open={() => setOpen(true)} />}
    <button onClick={() => setOpen(true)}>빈 장면 열기</button>
  </StudioGeneratedModelContext.Provider>;
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const initialSession = getAuthSession();
const original = useApp.getState();
function switchAccount(id: string | null) {
  persistSession(id ? { user: { id } } : null);
  useApp.setState(state => ({ userId: id, authGeneration: state.authGeneration + 1 }));
}
beforeEach(() => { switchAccount("artist"); });
afterEach(() => {
  cleanup();
  toast.mockClear();
  persistSession(initialSession);
  useApp.setState({ userId: original.userId, authGeneration: original.authGeneration });
});

describe("생성한 모델을 현재 원고의 장면으로 전달", () => {
  it("간편 장면에서는 소재 탭 없이 실제 가져오기 함수가 GLB를 딱 한 번 받는다", async () => {
    const receiver = host();
    render(<StrictMode><Editor receiver={receiver} /></StrictMode>);
    click("넣기");
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(receiver.importMarketplaceModelFiles).toHaveBeenCalledTimes(1);
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    expect(call?.[0]).toHaveLength(1);
    expect(call?.[0][0]).toMatchObject({ name: revisionId + ".glb", type: "model/gltf-binary", size: 32 });
    expect(call?.[1]).toEqual({ status: "unknown", commercialUse: false, aiGenerated: "yes" });
    expect(call?.[3]).toBe("floor");
    expect(call?.[4]).toEqual([{ classification: "character", heightMeters: 1.68, source: "studio-generated", label: "AI 인물" }]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("기록이 늦게 끝나 수신 패널이 교체돼도 이미 놓은 모델을 다시 배치하지 않는다", async () => {
    const receiver = host();
    const pending = Promise.withResolvers<boolean>();
    receiver.importMarketplaceModelFiles.mockReturnValue(pending.promise);
    const editor = render(<StrictMode><Editor receiver={receiver} /></StrictMode>);
    click("넣기");
    await waitFor(() => expect(receiverCalls(receiver)).toBe(1));
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    act(() => call[8]?.());
    editor.rerender(<StrictMode><Editor receiver={receiver} id="새 패널" /></StrictMode>);
    await act(async () => { pending.reject(new Error("usage")); });
    expect(receiverCalls(receiver)).toBe(1);
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["저장", "실패"])("배치 뒤 사용 정보가 늦게 %s되어도 취소나 중복 삽입을 허용하지 않는다", async result => {
    const receiver = host();
    const pending = Promise.withResolvers<boolean>();
    receiver.importMarketplaceModelFiles.mockReturnValue(pending.promise);
    render(<Editor receiver={receiver} />);
    click("넣기");
    await waitFor(() => expect(receiverCalls(receiver)).toBe(1));
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    expect(screen.getByRole("button", { name: "취소" })).toBeTruthy();
    act(() => call[8]?.());
    expect(screen.queryByRole("button", { name: "취소" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("모델을 놓았어요");
    expect(call[2]?.aborted).toBe(false);
    await act(async () => {
      if (result === "실패") pending.reject(new Error("usage"));
      else pending.resolve(true);
    });
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(toast).toHaveBeenCalledOnce();
    expect(receiverCalls(receiver)).toBe(1);
  });

  it("기기 GLB의 상업 이용과 AI 제작 여부를 단정하지 않고 파일 출처를 보존한다", async () => {
    switchAccount(null);
    const receiver = host();
    const file = new File([new Uint8Array(24)], "room.glb");
    const { result } = renderHook(() => useStudioGenerated3dHostBridge("panel", null, true, true));
    act(() => { expect(result.current.begin({ file, ownerId: null, placement: { classification: "prop", heightMeters: 3 } })).toBe(true); });
    render(<StudioGeneratedModelContext.Provider value={result.current}>
      <StudioStageGeneratedModel host={receiver} ready />
    </StudioGeneratedModelContext.Provider>);
    await waitFor(() => expect(receiver.importMarketplaceModelFiles).toHaveBeenCalledTimes(1));
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    expect(call?.[0]).toEqual([file]);
    expect(call?.[1]).toEqual({ status: "unknown", commercialUse: false });
    expect(call?.[4]).toEqual([{ classification: "prop", heightMeters: 3, source: "user-file" }]);
  });

  it("생성 배경은 연결 인물 뒤로 배치하되 저장 분류와 AI 제작 표기는 유지한다", async () => {
    const actor = { elementId: "lead", runtimeKey: "lead", placementHash: "sha256:lead", label: "주연",
      stageTransform: { position: [1, 0, -2], rotationY: 0.3 } } as const;
    const receiver = { ...host(), sharedCharacters: [actor] };
    const { result } = renderHook(() => useStudioGenerated3dHostBridge("page", "artist", true, true));
    act(() => { expect(result.current.begin({ ...input(), placement: { classification: "set", heightMeters: 3, yawOffsetDegrees: -90 } })).toBe(true); });
    render(<StudioGeneratedModelContext.Provider value={result.current}>
      <StudioStageGeneratedModel host={receiver} ready />
    </StudioGeneratedModelContext.Provider>);
    await waitFor(() => expect(receiver.importMarketplaceModelFiles).toHaveBeenCalledOnce());
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    expect(call[1]).toEqual({ status: "unknown", commercialUse: false, aiGenerated: "yes" });
    expect(call[4]).toMatchObject([{ source: "studio-generated", classification: "prop", heightMeters: 3, yawOffsetRadians: -Math.PI / 2,
      stageLayout: { role: "set", x: 1, z: -2, obstacles: [{ cast: true }] } }]);
    expect(call[5]).toBeUndefined();
  });

  it("가져오기 중 장면을 교체하면 복원 전의 자리를 확정하지 않는다", async () => {
    const physicsRuntimeSourceRef = { current: { customModels: [{ id: "first" }] } };
    const receiver = { ...host(), physicsRuntimeSourceRef };
    const checks: (boolean | undefined)[] = [];
    receiver.importMarketplaceModelFiles.mockImplementation(async (...args) => {
      checks.push(args[7]?.());
      physicsRuntimeSourceRef.current = { customModels: [{ id: "other" }] };
      const canCommit = args[7]?.();
      checks.push(canCommit);
      return canCommit ?? true;
    });
    render(<Editor receiver={receiver} />);
    click("넣기");
    await screen.findByRole("alert");
    expect(checks).toEqual([true, false]);
    expect(receiver.importMarketplaceModelFiles).toHaveBeenCalledOnce();
    expect(toast).not.toHaveBeenCalled();
  });

  it("AI 재질 입력을 보존하고 복원 중인 대상 장면이 준비될 때까지 기다린다", async () => {
    const a = host(), b = host();
    const editors = (ready: boolean) => <>
      <input aria-label="재질" type="file" />
      <input data-studio-bg3d-model-import="ready" aria-label="다른 소재" type="file" />
      <Editor receiver={a} ready={ready} /><Editor receiver={b} id="다른 원고" />
    </>;
    const view = render(editors(false));
    click("넣기");
    await act(async () => { await Promise.resolve(); });
    expect(receiverCalls(a)).toBe(0);
    expect(screen.getByRole("status").textContent).toContain("준비");
    view.rerender(editors(true));
    await waitFor(() => expect(receiverCalls(a)).toBe(1));
    expect(receiverCalls(b)).toBe(0);
    for (const label of ["재질", "다른 소재"]) {
      expect(screen.getByLabelText<HTMLInputElement>(label).files).toHaveLength(0);
    }
  });

  it.each(["닫기", "취소"])("%s 뒤에 열린 장면으로 지연 요청을 넘기지 않는다", async name => {
    const receiver = host();
    const view = render(<Editor receiver={receiver} ready={false} />);
    click("넣기");
    click(name);
    view.rerender(<Editor receiver={receiver} />);
    click("빈 장면 열기");
    await act(async () => { await Promise.resolve(); });
    expect(receiverCalls(receiver)).toBe(0);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([{ document: "work/two" }, { owner: "reader" }, { owner: null }, { enabled: false }])(
    "가져오는 중 원고·계정·편집 권한이 바뀌면 반영을 차단한다 %j", async next => {
      const receiver = host();
      const pending = Promise.withResolvers<boolean>();
      receiver.importMarketplaceModelFiles.mockReturnValue(pending.promise);
      const view = render(<Editor receiver={receiver} />);
      click("넣기");
      await waitFor(() => expect(receiverCalls(receiver)).toBe(1));
      const call = receiver.importMarketplaceModelFiles.mock.calls[0];
      expect(call?.[7]?.()).toBe(true);
      expect(toast).not.toHaveBeenCalled();
      view.rerender(<Editor receiver={receiver} {...next} />);
      expect(call?.[2]?.aborted).toBe(true);
      expect(call?.[7]?.()).toBe(false);
      await act(async () => pending.resolve(true));
      expect(toast).not.toHaveBeenCalled();
    },
  );

  it.each(["원고", "보관함"])("%s 세션만 교체돼도 열린 장면의 이전 가져오기를 즉시 중단한다", async source => {
    const receiver = host();
    const pending = Promise.withResolvers<boolean>();
    receiver.importMarketplaceModelFiles.mockReturnValue(pending.promise);
    render(<Editor receiver={receiver} />);
    click("넣기");
    await waitFor(() => expect(receiverCalls(receiver)).toBe(1));
    const call = receiver.importMarketplaceModelFiles.mock.calls[0];
    act(() => {
      if (source === "원고") useApp.setState(state => ({ authGeneration: state.authGeneration + 1 }));
      else { persistSession(null); persistSession({ user: { id: "artist" } }); }
      expect(call?.[2]?.aborted).toBe(true);
      expect(call?.[7]?.()).toBe(false);
    });
    await act(async () => pending.resolve(true));
    expect(toast).not.toHaveBeenCalled();
    expect(receiverCalls(receiver)).toBe(1);
  });

  it("계정이 다른 원고를 거절하고 재로그인한 뒤에는 새로 누른 요청만 받는다", () => {
    const { result } = renderHook(() => useStudioGenerated3dHostBridge("page", "artist", true, true));
    const earlier = result.current.begin;
    act(() => { switchAccount("reader"); });
    expect(result.current.begin(input())).toBe(false);
    act(() => { switchAccount("artist"); });
    act(() => {
      expect(earlier(input())).toBe(false);
      expect(result.current.begin(input())).toBe(true);
    });
    expect(result.current.incoming?.ownerId).toBe("artist");
  });

  it("로그인 전에는 이 기기에서 고른 GLB만 현재 원고에 전달하고 로그인하면 요청을 취소한다", () => {
    switchAccount(null);
    const { result, rerender } = renderHook((owner: string | null) =>
      useStudioGenerated3dHostBridge("panel", owner, true, true), { initialProps: null as string | null });
    const file = new File([new Uint8Array(24)], "room.glb");
    const request = { file, ownerId: null, placement: { classification: "prop" as const, heightMeters: 3 } };
    expect(result.current.begin({ ...input(), ownerId: null })).toBe(false);
    expect(result.current.begin({ ...request, file: new File([new Uint8Array(24)], "other.obj") })).toBe(false);
    act(() => { expect(result.current.begin(request)).toBe(true); });
    const current = result.current.incoming;
    expect(current?.file).toBe(file);
    expect(current?.origin).toBe("user-file");
    rerender("artist");
    expect(current?.controller.signal.aborted).toBe(true);
    expect(result.current.incoming).toBeNull();
  });

  it("잘못된 리비전, 빈 파일, 다른 계정, 만료된 원고와 중복 요청은 거절한다", () => {
    const { result, rerender } = renderHook((scope: string) => useStudioGenerated3dHostBridge(scope, "artist", true, true), {
      initialProps: "page-one",
    });
    const stale = result.current.begin;
    for (const revisionId of ["", "other", "3drev_short", "3drev_" + "a".repeat(65)]) {
      expect(stale({ ...input(), revisionId })).toBe(false);
    }
    for (const yawOffsetDegrees of [NaN, -180, 360, 45, Infinity, "90"]) {
      const invalid = input();
      Object.assign(invalid.placement, { yawOffsetDegrees });
      expect(stale(invalid)).toBe(false);
    }
    expect(stale({ ...input(), placement: { classification: "set", heightMeters: 0.049 } })).toBe(false);
    for (const heightMeters of [0, 0.009, -1, NaN, Infinity, 12.01]) {
      expect(stale({ ...input(), placement: { classification: "prop", heightMeters } })).toBe(false);
    }
    expect(stale({ ...input(), ownerId: "reader" })).toBe(false);
    expect(stale({ ...input(), blob: new Blob([]) })).toBe(false);
    rerender("page-two");
    rerender("page-one");
    expect(stale(input())).toBe(false);
    act(() => {
      expect(result.current.begin(input())).toBe(true);
      expect(result.current.begin(input())).toBe(false);
    });
    expect(result.current.incoming?.file.size).toBe(32);
  });

  it("파일 검증 실패를 성공으로 표시하지 않고 같은 모델로 재시도한다", async () => {
    const receiver = host();
    receiver.importMarketplaceModelFiles.mockResolvedValueOnce(false);
    render(<Editor receiver={receiver} />);
    click("넣기");
    expect((await screen.findByRole("alert")).textContent).toContain("넣지 못했어요");
    expect(toast).not.toHaveBeenCalled();
    click("다시 시도");
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(receiverCalls(receiver)).toBe(2);
    expect(receiver.importMarketplaceModelFiles.mock.calls[0]?.[0][0]).toBe(receiver.importMarketplaceModelFiles.mock.calls[1]?.[0][0]);
  });
});

function receiverCalls(receiver: ReturnType<typeof host>) {
  return receiver.importMarketplaceModelFiles.mock.calls.length;
}
