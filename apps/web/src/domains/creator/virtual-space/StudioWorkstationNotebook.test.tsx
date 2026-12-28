// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioVirtualSpaceWorkstationLiveModal } from "./StudioVirtualSpaceWorkstationLiveModal";
import { resetWorkstationAudioContextForTest } from "./studio-workstation-drawing";
import { ILLUSTRATED_2D_WORKSTATIONS } from "./studio-virtual-space-illustrated-2d-runtime";
import { WorkstationSpaceContext } from "./use-studio-workstation-notebook";

const fixture = vi.hoisted(() => ({ actor: "owner-a", ready: true, rows: new Map<string, string>(), readError: false, writeError: false }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ ready: fixture.ready, data: fixture.actor ? { user: { id: fixture.actor } } : null }),
  getAuthUserId: () => fixture.actor || null,
}));
vi.mock("../workspace/local-database-runtime", () => ({
  resetFailedStudioLocalDatabaseOwnership: async () => false,
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: () => ({
    async get(key: string) { if (fixture.readError) throw new Error("offline"); return fixture.rows.get(key) ?? null; },
    async set(key: string, value: string) { if (fixture.writeError) throw new Error("quota"); fixture.rows.set(key, value); },
  }) }),
}));
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); });
afterEach(() => { cleanup(); resetWorkstationAudioContextForTest(); vi.restoreAllMocks(); fixture.actor = "owner-a"; fixture.ready = true; fixture.readError = fixture.writeError = false; fixture.rows.clear(); });
const station = ILLUSTRATED_2D_WORKSTATIONS[0];
const surface = (close = () => {}) => <WorkstationSpaceContext.Provider value={{ id: "my-project", personal: false }}>
  <StudioVirtualSpaceWorkstationLiveModal station={station} onClose={close} onSelectStation={() => {}} />
</WorkstationSpaceContext.Provider>;
const stamp = "🔧 구도 리테이크";
const saved = () => screen.findByText(/이 기기의 개인 작업대에 저장돼요/);

it("준비 중인 세션의 작업물을 숨기고 SQLite 읽기 실패를 재시도한다", async () => {
  fixture.ready = false;
  const view = render(surface());
  expect(screen.queryByTestId("workstation-redline-canvas")).toBeNull();
  fixture.ready = true; fixture.readError = true; view.rerender(surface());
  await screen.findByRole("alert");
  expect(screen.queryByTestId("workstation-redline-canvas")).toBeNull();
  fixture.readError = false;
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await saved();
  expect(screen.getByTestId("workstation-redline-canvas")).toBeTruthy();
});
it("저장 실패 시 열린 변경을 보존하고 재시도, 계정 교체, 원소유자 복원을 처리한다", async () => {
  const close = vi.fn();
  const view = render(surface(close));
  await saved();
  fixture.writeError = true;
  fireEvent.click(screen.getByRole("button", { name: stamp }));
  await screen.findByText(/기기에 저장하지 못했어요/);
  expect(screen.getByText("현재 판정: " + stamp)).toBeTruthy();
  fireEvent.click(screen.getByTestId("workstation-live-close-btn"));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("계속 작업"));
  fixture.writeError = false;
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await saved();
  fixture.actor = "owner-b"; view.rerender(surface(close)); await saved();
  expect(screen.getByText("현재 판정: 미판정")).toBeTruthy();
  fixture.actor = "owner-a"; view.rerender(surface(close)); await saved();
  await waitFor(() => expect(screen.getByText("현재 판정: " + stamp)).toBeTruthy());
});

it("효과음·스탬프 탭은 가짜 3D 턴테이블 UI를 제거하고 44px 터치 타깃과 싱글톤 WebAudio를 안전하게 유지한다", async () => {
  const originalAudioContext = window.AudioContext;
  try {
    render(surface());
    await saved();

    const modal = screen.getByTestId("workstation-live-collab-modal");
    expect(modal.textContent).not.toContain("✦");
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByTestId("workstation-live-close-btn").className).toContain("min-h-11");
    expect(screen.getByTestId("workstation-tab-redline").className).toContain("min-h-11");
    expect(screen.getByTestId("workstation-tab-redline").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("workstation-tab-kanban").className).toContain("min-h-11");
    expect(screen.getByTestId("workstation-tab-turntable-sfx").className).toContain("min-h-11");
    expect(screen.getByTestId("workstation-tab-turntable-sfx").getAttribute("aria-selected")).toBe("false");
    const layerBtn = screen.getByTestId("redline-layer-storyboard-btn");
    expect(layerBtn.className).toContain("min-h-11");
    expect(layerBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId(`workstation-stamp-${stamp}-btn`).className).toContain("min-h-11");
    const redPenBtn = screen.getByRole("button", { name: "레드라인" });
    expect(redPenBtn.className).toContain("min-h-11");
    expect(redPenBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("workstation-tab-kanban"));
    expect(screen.getByTestId("kanban-advance-cut-17-btn").className).toContain("min-h-11");

    const sfxTab = screen.getByTestId("workstation-tab-turntable-sfx");
    expect(sfxTab.textContent).toContain("효과음·스탬프");
    fireEvent.click(sfxTab);
    expect(sfxTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText(/턴테이블 회전각/)).toBeNull();
    expect(screen.queryByText(/사이버 네온 역광/)).toBeNull();
    expect(screen.queryByText(/대마법 아스트랄/)).toBeNull();
    expect(screen.getByText("웹툰 효과음").textContent).toBe("웹툰 효과음");

    const boomBtn = screen.getByTestId("sfx-pad-boom-btn");
    const slashBtn = screen.getByTestId("sfx-pad-slash-btn");
    expect(boomBtn.className).toContain("min-h-11");
    expect(slashBtn.className).toContain("min-h-11");
    expect(screen.getByTestId("sfx-pad-heart-btn").className).toContain("min-h-11");
    expect(screen.getByTestId("sfx-pad-coffee-btn").className).toContain("min-h-11");

    // WebAudio 미지원 환경에서도 예외 없이 시각 공지를 갱신한다.
    Object.defineProperty(window, "AudioContext", { configurable: true, writable: true, value: undefined });
    expect(() => fireEvent.click(boomBtn)).not.toThrow();
    expect(screen.getByText(/웹툰 효과음 · 콰아앙—!!/)).toBeTruthy();

    // 모킹된 WebAudio 환경에서는 싱글톤 AudioContext를 재사용하고 소프트 어택 + onended disconnect를 호출한다.
    const linearRampToValueAtTime = vi.fn();
    const oscDisconnect = vi.fn();
    const gainDisconnect = vi.fn();
    const endedHooks: (() => void)[] = [];
    const audioCtor = vi.fn(function MockAudioContext() {
      return {
        state: "running",
        currentTime: 0.2,
        destination: {},
        resume: vi.fn(async () => undefined),
        createOscillator: () => {
          const osc = {
            type: "sine",
            frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
            disconnect: oscDisconnect,
            start: vi.fn(),
            stop: vi.fn(),
            set onended(fn: (() => void) | null) { if (fn) endedHooks.push(fn); },
          };
          return osc;
        },
        createGain: () => ({
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime, exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: gainDisconnect,
        }),
      };
    });
    Object.defineProperty(window, "AudioContext", { configurable: true, writable: true, value: audioCtor });
    fireEvent.click(slashBtn);
    fireEvent.click(screen.getByTestId("sfx-pad-heart-btn"));
    expect(audioCtor).toHaveBeenCalledTimes(1);
    expect(linearRampToValueAtTime).toHaveBeenCalledTimes(2);
    for (const onended of endedHooks) onended();
    expect(oscDisconnect).toHaveBeenCalledTimes(2);
    expect(gainDisconnect).toHaveBeenCalledTimes(2);
  } finally {
    Object.defineProperty(window, "AudioContext", { configurable: true, writable: true, value: originalAudioContext });
  }
});

it("Portal 캔버스 마운트 직후 추가 상호작용 없이 초기 미리보기를 그린다", async () => {
  const fillRect = vi.fn();
  const clearRect = vi.fn();
  const strokeRect = vi.fn();
  const fillText = vi.fn();
  const gradient = { addColorStop: vi.fn() };
  const fakeCtx = {
    clearRect,
    fillRect,
    strokeRect,
    fillText,
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    font: "",
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext);

  render(surface());
  await saved();

  await waitFor(() => {
    expect(screen.getByTestId("workstation-redline-canvas")).toBeTruthy();
    expect(clearRect).toHaveBeenCalled();
    expect(fillRect).toHaveBeenCalled();
    expect(fillText).toHaveBeenCalled();
  });
});
