// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { StudioStageArrivals, StudioStagePoseArrival } from "./StudioStagePoseArrival";
import { placePosedStageFigures } from "./studio-stage-posed-figures";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import {
  mannequinStageDestination, offerMannequinStage, posedStageFigures, readMannequinStage, releaseMannequinStage,
} from "../scene-3d/studio-mannequin-stage-handoff";
import { studioDocumentHref } from "../project/document-workspace";

const view = { position: [1, 2, 4], target: [0, 1, 0], fovDegrees: 30 } as const;
const guest: SessionContextValue = { data: null, ready: true, status: "unauthenticated", update: async () => null };
type Importer = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;
const ko = (label: string) => label;
const fixtures = new Set<ReturnType<typeof transfer>>();

function transfer(href = "/studio/canvas") {
  const destination = mannequinStageDestination(href);
  if (!destination) throw new Error("데생 인형을 보낼 작업실이 없습니다.");
  const { figures, view: camera } = posedStageFigures([
    { bytes: new ArrayBuffer(80), min: [-1, -0.25, -0.5], max: [-0.25, 1.5, 0.5] },
    { bytes: new ArrayBuffer(72), min: [0.5, 0, -0.75], max: [1, 1.5, 0.25] },
  ], view);
  const handoff = { id: crypto.randomUUID(), owner: null, figures, view: camera, target: destination.target };
  offerMannequinStage(handoff);
  return { ...destination, handoff, state: { poseStageId: handoff.id } };
}

const create = (href?: string) => {
  const fixture = transfer(href);
  fixtures.add(fixture);
  return fixture;
};
function stage() {
  const controller = new AbortController();
  const importModels = vi.fn<Importer>().mockResolvedValue(true);
  const host: StudioStageSpawnerHostLike = {
    importMarketplaceModelFiles: importModels,
    beginStageImport: () => ({
      signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: true,
    }),
  };
  return { controller, host, importModels };
}

afterEach(() => {
  cleanup();
  for (const { handoff } of fixtures) releaseMannequinStage(handoff);
  fixtures.clear();
});

describe("포즈를 배경 장면에 이어 놓기", () => {
  it("현재 포즈만 해당 원고와 계정에서 사용한다", () => {
    const doc = (id: string) => studioDocumentHref({ projectId: "project-a", documentId: id, workspace: "comic" });
    const first = create(doc("doc-a"));
    const other = mannequinStageDestination(doc("doc-b"));
    if (!other) throw new Error("두 번째 원고를 열지 못했습니다.");
    const at = (href: string, state: unknown = first.state) => {
      const { pathname, search } = new URL(href, "https://studio.invalid");
      return { pathname, search, state };
    };
    expect(readMannequinStage(at(first.href), null)).toBe(first.handoff);
    expect(readMannequinStage(at(first.href), "other")).toBeNull();
    expect(readMannequinStage(at(other.href), null)).toBeNull();
    expect(readMannequinStage(at(first.href, {}), null)).toBeNull();
    expect(readMannequinStage(at(doc("doc-a")), null)).toBeNull();
    const latest = create(doc("doc-a"));
    releaseMannequinStage(first.handoff);
    expect(readMannequinStage(at(first.href), null)).toBeNull();
    expect(readMannequinStage(at(latest.href, latest.state), null)).toBe(latest.handoff);
    expect(mannequinStageDestination("https://example.org/studio/canvas")).toBeNull();
    expect(mannequinStageDestination("/studio/work/actor-a/canvas")?.href).toBe("/studio/work/actor-a/bg3d");
  });

  it("유효하지 않은 몸 경계로 두 인형 중 한 명만 넘어가지 않는다", () => {
    expect(() => posedStageFigures([], view)).toThrow();
    expect(() => posedStageFigures([{ bytes: new ArrayBuffer(16), min: [0, 0, 0], max: [1, Infinity, 1] }], view)).toThrow();
  });

  it("빈 장면 준비 후 한 번만 가져오고 두 인형과 카메라를 같은 바닥 기준으로 옮긴다", async () => {
    const { host, importModels } = stage();
    const { href, state } = create();
    const pending = vi.fn();
    function Trace() {
      const location = useLocation();
      return <output>{location.pathname}</output>;
    }
    const panel = (ready: boolean) => <StrictMode><SessionContext value={guest}>
      <MemoryRouter initialEntries={[{ pathname: href, state }]}>
        <Routes><Route path="/studio/bg3d" element={<>
          <Trace /><StudioStageArrivals host={host} targetKey="cut-a" empty engineReady={ready} pendingPose ready={ready} onPendingChange={pending} />
        </>} /></Routes>
      </MemoryRouter>
    </SessionContext></StrictMode>;
    const mounted = render(panel(false));
    expect(pending).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole("button", { name: "포즈 인형 추가" })).toBeNull();
    expect(mounted.container.querySelector("[data-stage-incoming]")?.hasAttribute("hidden")).toBe(true);
    expect(importModels).not.toHaveBeenCalled();
    mounted.rerender(panel(true));
    await waitFor(() => expect(importModels).toHaveBeenCalledTimes(1));
    const args = importModels.mock.calls[0];
    if (!args) throw new Error("인형 가져오기가 실행되지 않았습니다.");
    expect(pending).toHaveBeenLastCalledWith(false);
    expect(args[0].map(file => file.name)).toEqual(["figure.glb", "partner.glb"]);
    expect(args[4]).toMatchObject([
      { classification: "character", heightMeters: 1.75, position: [-0.625, 0, 0] },
      { classification: "character", heightMeters: 1.5, position: [0.75, 0.25, -0.25] },
    ]);
    expect(args[5]).toEqual({ ...view, position: [1, 2.25, 4], target: [0, 1.25, 0] });
    expect(readMannequinStage({ pathname: href, state }, null)).toBeNull();
    mounted.unmount();
    render(panel(true));
    expect(importModels).toHaveBeenCalledTimes(1);
  });

  it("배치 직후 소재 저장을 기다리며 빈 화면을 다시 열어도 인형을 두 번 넣지 않는다", async () => {
    const { host, importModels } = stage();
    const { href, state } = create();
    let failSave: () => void = () => { throw new Error("소재 저장을 시작하기 전입니다."); };
    importModels.mockImplementationOnce(() => new Promise<boolean>((_, reject) => {
      failSave = () => reject(new Error("소재 저장 실패"));
    }));
    const panel = (key: string) => <StrictMode><SessionContext value={guest}>
      <MemoryRouter initialEntries={[{ pathname: href, state }]}>
        <StudioStagePoseArrival key={key} host={host} targetKey="cut-a" empty ready />
      </MemoryRouter>
    </SessionContext></StrictMode>;
    const mounted = render(panel("first"));
    await waitFor(() => expect(importModels).toHaveBeenCalledTimes(1));
    const args = importModels.mock.calls[0];
    if (!args?.[8]) throw new Error("배치 완료를 받을 수 없습니다.");
    const committed = args[8];
    expect(args[7]?.()).toBe(true);
    act(() => { committed(); });
    expect(readMannequinStage({ pathname: href, state }, null)).toBeNull();
    expect(args[7]?.()).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    mounted.rerender(panel("reopened"));
    await act(async () => { failSave(); });
    expect(args[2]?.aborted).toBe(false);
    expect(importModels).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  it.each(["false", "throw"])("장면 이력에 배치한 뒤 소재 저장이 %s로 끝나도 한 번만 완료한다", async outcome => {
    const { host, importModels } = stage();
    const { handoff } = create();
    const placed = vi.fn();
    importModels.mockImplementationOnce(async (...args) => {
      if (!args[7]?.()) return false;
      args[8]?.();
      if (outcome === "throw") throw new Error("소재 저장 실패");
      return false;
    });
    const place = () => placePosedStageFigures(host, handoff, true, () => true, ko, undefined, placed);
    await expect(place()).resolves.toBe(true);
    await expect(place()).resolves.toBe(false);
    expect(placed).toHaveBeenCalledTimes(1);
    expect(importModels).toHaveBeenCalledTimes(1);
  });

  it("같은 컷 안에서 빈자리 좌표가 그대로여도 장면이 바뀌면 배치를 보류한다", async () => {
    const { host, importModels } = stage();
    const { handoff, href, state } = create();
    const physicsRuntimeSourceRef = { current: { customModels: [] } };
    importModels.mockImplementationOnce(async (...args) => {
      expect(args[7]?.()).toBe(true);
      physicsRuntimeSourceRef.current = { ...physicsRuntimeSourceRef.current };
      return args[7]?.() ?? true;
    });
    const place = () => placePosedStageFigures({ ...host, physicsRuntimeSourceRef }, handoff, true, () => true, ko);
    await expect(place()).resolves.toBe(false);
    expect(readMannequinStage({ pathname: href, state }, null)).toBe(handoff);
    await expect(place()).resolves.toBe(true);
    expect(importModels).toHaveBeenCalledTimes(2);
  });

  it.each(["false", "throw"])("편집하던 장면은 직접 추가하며 배치 전 %s에도 카메라와 다시 시도할 모형을 지킨다", async outcome => {
    const { host, importModels } = stage();
    if (outcome === "throw") importModels.mockRejectedValueOnce(new Error("인형을 읽지 못했습니다."));
    else importModels.mockResolvedValueOnce(false);
    const { href, state, handoff } = create();
    render(<SessionContext value={guest}><MemoryRouter initialEntries={[{ pathname: href, state }]}>
      <StudioStagePoseArrival host={host} targetKey="cut-a" empty={false} ready />
    </MemoryRouter></SessionContext>);
    expect(importModels).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "포즈 인형 추가" }));
    await screen.findByRole("alert");
    expect(readMannequinStage({ pathname: href, state }, null)).toBe(handoff);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(readMannequinStage({ pathname: href, state }, null)).toBeNull());
    expect(importModels).toHaveBeenCalledTimes(2);
    for (const args of importModels.mock.calls) expect(args[5]).toBeUndefined();
  });

  it.each(["컷", "세션"])("준비를 기다리던 중 %s이 바뀌면 돌아와도 이전 요청을 자동으로 받지 않는다", async change => {
    const { host, importModels } = stage();
    const { href, state } = create();
    const session = { epoch: 1 };
    const sessionRef = { current: session };
    const panel = (targetKey: string, ready: boolean) => <StrictMode><SessionContext value={guest}>
      <MemoryRouter initialEntries={[{ pathname: href, state }]}>
        <StudioStagePoseArrival host={host} targetKey={targetKey} sessionRef={sessionRef} empty ready={ready} />
      </MemoryRouter>
    </SessionContext></StrictMode>;
    const mounted = render(panel("cut-a", false));
    expect(await screen.findByRole("button", { name: "포즈 인형 추가" })).toHaveProperty("disabled", true);
    if (change === "세션") sessionRef.current = { epoch: 2 };
    mounted.rerender(panel(change === "컷" ? "cut-b" : "cut-a", true));
    await waitFor(() => expect(readMannequinStage({ pathname: href, state }, null)).toBeNull());
    sessionRef.current = session;
    mounted.rerender(panel("cut-a", true));
    expect(importModels).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "포즈 인형 추가" })).toBeNull();
  });

  it.each(["컷", "세션"])("인형을 읽는 중 %s이 바뀌면 배치 신호와 커밋 직전 검사를 함께 취소한다", async change => {
    const { host, importModels } = stage();
    const { href, state } = create();
    let finish: () => void = () => { throw new Error("인형을 읽기 전입니다."); };
    importModels.mockImplementationOnce((...args) => new Promise<boolean>(resolve => {
      finish = () => resolve(args[7]?.() ?? false);
    }));
    const sessionRef = { current: { epoch: 1 } };
    const panel = (targetKey: string) => <SessionContext value={guest}>
      <MemoryRouter initialEntries={[{ pathname: href, state }]}>
        <StudioStagePoseArrival host={host} targetKey={targetKey} sessionRef={sessionRef} empty ready />
      </MemoryRouter>
    </SessionContext>;
    const mounted = render(panel("cut-a"));
    await waitFor(() => expect(importModels).toHaveBeenCalledTimes(1));
    const args = importModels.mock.calls[0];
    if (!args) throw new Error("검사할 배치 요청이 없습니다.");
    expect(args[2]?.aborted).toBe(false);
    expect(args[7]?.()).toBe(true);
    if (change === "세션") sessionRef.current = { epoch: 2 };
    mounted.rerender(panel(change === "컷" ? "cut-b" : "cut-a"));
    expect(args[7]?.()).toBe(false);
    await waitFor(() => expect(args[2]?.aborted).toBe(true));
    await act(async () => { finish(); });
    expect(readMannequinStage({ pathname: href, state }, null)).toBeNull();
    expect(importModels).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  it("다른 계정·다른 화면·종료한 작업은 가져오기 전과 완료 직전에 거절한다", async () => {
    const { controller, host, importModels } = stage();
    const { handoff } = create();
    expect(await placePosedStageFigures(host, { ...handoff, owner: "someone" }, false, () => true, ko)).toBe(false);
    expect(await placePosedStageFigures(host, handoff, true, () => false, ko)).toBe(false);
    expect(importModels).not.toHaveBeenCalled();
    importModels.mockImplementation(async (...args) => {
      expect(args[7]?.()).toBe(true);
      controller.abort();
      return args[7]?.() ?? true;
    });
    expect(await placePosedStageFigures(host, handoff, true, () => true, ko)).toBe(false);
  });
});
