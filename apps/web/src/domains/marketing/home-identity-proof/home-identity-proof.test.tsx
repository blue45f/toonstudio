// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import * as persistence from "./home-demo-persistence";
import {
  clearHomeDemoStrokes,
  isValidSketchStroke,
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  MAX_POINTS_PER_STROKE,
  probeHomeDemoPersistence,
  saveHomeDemoStrokes,
} from "./home-demo-persistence";
import { resolveCanvasTokenColor } from "./home-sketch-pad-canvas";
import { HomeTenSecondProofStrip } from "./HomeTenSecondProofStrip";

const SOURCE_FILES = [
  "apps/web/src/domains/marketing/home-identity-proof/home-demo-persistence.ts",
  "apps/web/src/domains/marketing/home-identity-proof/home-sketch-pad-canvas.ts",
  "apps/web/src/domains/marketing/home-identity-proof/HomeTenSecondProofStrip.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css",
] as const;

const FORBIDDEN_FRONT_DOOR_COPY = /무상\s*인프라|운영비\s*0원|105개\s*엔진|WASM64|\bOPFS\b|\bWAL\b/u;
const initialLang = useI18n.getState().lang;

function stubMockCanvasContext() {
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
  return vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(
      ((contextId: string) =>
        contextId === "2d"
          ? (ctx as unknown as CanvasRenderingContext2D)
          : null) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("navigator", {
    ...window.navigator,
    storage: {
      estimate: vi.fn(async () => ({ quota: 256 * 1024 * 1024, usage: 1024 })),
    },
  });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IndexedDB 저장 하드닝 — P1-4 검증·캡, P2-1/P2-2 프로브·누수, P2-9 멀티탭 병합", () => {
  it("NaN·Infinity·범위 초과·2000점 초과 획을 거부하고 200획 상한과 멀티탭 ID 병합을 지킨다", async () => {
    expect(isValidSketchStroke({ id: "bad-nan", points: [{ x: Number.NaN, y: 0.5 }] })).toBe(false);
    expect(isValidSketchStroke({ id: "bad-inf", points: [{ x: Number.POSITIVE_INFINITY, y: 0.5 }] })).toBe(false);
    expect(isValidSketchStroke({ id: "bad-range", points: [{ x: 1.5, y: 0.2 }] })).toBe(false);
    expect(isValidSketchStroke({ id: "bad-empty", points: [] })).toBe(false);
    expect(
      isValidSketchStroke({
        id: "bad-huge",
        points: Array.from({ length: MAX_POINTS_PER_STROKE + 1 }, () => ({ x: 0.5, y: 0.5 })),
      }),
    ).toBe(false);

    // 멀티탭 병합(P2-9): 탭 A 획이 저장된 상태에서 탭 B가 새 획을 저장해도 탭 A 획이 보존된다.
    expect(await saveHomeDemoStrokes([{ id: "tab-a-1", points: [{ x: 0.1, y: 0.1 }] }])).toBe(true);
    expect(await saveHomeDemoStrokes([{ id: "tab-b-1", points: [{ x: 0.8, y: 0.8 }] }])).toBe(true);
    const merged = await loadHomeDemoStrokes();
    expect(merged.map((stroke) => stroke.id)).toEqual(["tab-a-1", "tab-b-1"]);

    // 200획 상한(P1-4): 초과 입력은 최근 200획만 유지한다.
    const bulk = Array.from({ length: MAX_DEMO_STROKES + 25 }, (_, index) => ({
      id: `bulk-${index}`,
      points: [{ x: 0.2, y: 0.3 }],
    }));
    expect(await saveHomeDemoStrokes(bulk)).toBe(true);
    const loaded = await loadHomeDemoStrokes();
    expect(loaded).toHaveLength(MAX_DEMO_STROKES);
    expect(loaded[0]?.id).toBe("bulk-25");

    expect(await clearHomeDemoStrokes()).toBe(true);
    expect(await loadHomeDemoStrokes()).toEqual([]);
  });

  it("동시 프로브 충돌 없이 성공하고(P2-1), estimate 타임아웃 및 지연 open 연결을 닫는다(P2-2)", async () => {
    const concurrent = await Promise.all([
      probeHomeDemoPersistence(),
      probeHomeDemoPersistence(),
      probeHomeDemoPersistence(),
      probeHomeDemoPersistence(),
    ]);
    expect(concurrent.every((result) => result.supported && result.reason === "ok")).toBe(true);

    // storage.estimate가 응답하지 않으면 타임아웃 후 fail-closed 처리한다.
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {
      ...window.navigator,
      storage: { estimate: vi.fn(() => new Promise<StorageEstimate>(() => undefined)) },
    });
    const hangingProbe = probeHomeDemoPersistence();
    await vi.advanceTimersByTimeAsync(900);
    expect(await hangingProbe).toEqual({ supported: false, reason: "restricted-quota" });

    // 지연된 IDB open onsuccess가 타임아웃 뒤에 도착하면 즉시 db.close()를 호출한다.
    const lateClose = vi.fn();
    const captured: { req: { onsuccess?: (() => void) | null; result?: unknown } | null } = { req: null };
    vi.stubGlobal("navigator", { ...window.navigator, storage: undefined });
    vi.stubGlobal("indexedDB", {
      open: () => {
        const req: { onsuccess?: (() => void) | null; result?: unknown } = {
          result: { close: lateClose, onversionchange: null, objectStoreNames: { contains: () => true } },
        };
        captured.req = req;
        return req;
      },
    });
    const slowOpenProbe = probeHomeDemoPersistence();
    await vi.advanceTimersByTimeAsync(1600);
    expect(await slowOpenProbe).toEqual({ supported: false, reason: "blocked" });
    captured.req?.onsuccess?.();
    expect(lateClose).toHaveBeenCalledTimes(1);
  });
});

function strokeCount(): string | null {
  return document.querySelector('[data-proof-card="local-sketch"]')?.getAttribute("data-stroke-count") ?? null;
}

describe("10초 스케치 패드 — 포인터 가드·저장 정직성", () => {
  it("저장 확인 중에도 패드를 바로 보여 주고, 포인터 가드와 포커스 유지 지우기를 지킨다", async () => {
    stubMockCanvasContext();
    let resolveProbe: ((result: persistence.HomeDemoPersistenceProbeResult) => void) | undefined;
    vi.spyOn(persistence, "probeHomeDemoPersistence").mockImplementationOnce(
      () => new Promise((resolve) => { resolveProbe = resolve; }),
    );

    render(<HomeTenSecondProofStrip />);
    // 확인 중에도 같은 자리에 패드가 있어 레이아웃이 튀지 않는다.
    expect(document.querySelector('[data-proof-card="local-sketch"]')?.getAttribute("data-persistence")).toBe("pending");
    await act(async () => { resolveProbe?.({ supported: true, reason: "ok" }); });
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());

    const pad = screen.getByRole("img", { name: "10초 체험용 스케치 패드" });

    // 우클릭(button=2)과 보조 포인터(isPrimary=false)는 무시된다.
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 9, button: 2, isPrimary: true });
    fireEvent.pointerUp(pad, { clientX: 20, clientY: 20, pointerId: 9 });
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 10, button: 0, isPrimary: false });
    fireEvent.pointerUp(pad, { clientX: 20, clientY: 20, pointerId: 10 });
    expect(strokeCount()).toBe("0");

    // 주 포인터 1로 그리는 중 포인터 2 이벤트는 끼어들지 못하며 buttons=0이면 즉시 종료한다.
    fireEvent.pointerDown(pad, { clientX: 16, clientY: 16, pointerId: 1, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerDown(pad, { clientX: 90, clientY: 90, pointerId: 2, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 95, clientY: 95, pointerId: 2, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 48, clientY: 44, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 52, clientY: 48, pointerId: 1, buttons: 0 });
    await waitFor(() => expect(strokeCount()).toBe("1"));

    // lostPointerCapture도 활성 획을 안전하게 마무리한다.
    fireEvent.pointerDown(pad, { clientX: 30, clientY: 30, pointerId: 3, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.lostPointerCapture(pad, { pointerId: 3 });
    await waitFor(() => expect(strokeCount()).toBe("2"));

    // 지우기 버튼은 native disabled 없이 aria-disabled로 포커스를 유지한다.
    const clearWrite = vi.spyOn(persistence, "clearHomeDemoStrokes");
    const clearBtn = screen.getByRole("button", { name: "지우기" });
    clearBtn.focus();
    fireEvent.click(clearBtn);
    await waitFor(() => expect(strokeCount()).toBe("0"));
    expect(clearBtn.getAttribute("aria-disabled")).toBe("true");
    expect(clearBtn.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(clearBtn);

    // The delete is queued behind the stroke writes. Let it finish before swapping the fake DB.
    await waitFor(() => expect(clearWrite).toHaveBeenCalledTimes(1));
    await act(async () => {
      expect(await clearWrite.mock.results[0]?.value).toBe(true);
    });
    expect(await loadHomeDemoStrokes()).toEqual([]);
  });

  it("화면을 다시 열면 직전 지우기를 기다린다. 다음 저장소의 원고는 건드리지 않는다", async () => {
    stubMockCanvasContext();
    const old = persistence.createSampleDemoStroke(0, "ink");
    expect(await saveHomeDemoStrokes([old])).toBe(true);
    const first = render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(strokeCount()).toBe("1"));
    let finish!: (ok: boolean) => void;
    vi.spyOn(persistence, "saveHomeDemoStrokes").mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { finish = resolve; }),
    );
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    first.unmount();
    const returned = loadHomeDemoStrokes();

    vi.stubGlobal("indexedDB", new IDBFactory());
    const other = persistence.createSampleDemoStroke(1, "ink");
    expect(await saveHomeDemoStrokes([other])).toBe(true);
    finish(true);
    expect(await returned).toEqual([]);
    expect(await loadHomeDemoStrokes()).toEqual([other]);
  });

  it("저장 확인 중 그은 선과 원래 있던 선을 합쳐 남긴다", async () => {
    stubMockCanvasContext();
    const existing = persistence.createSampleDemoStroke(0, "ink");
    expect(await saveHomeDemoStrokes([existing])).toBe(true);
    expect(await loadHomeDemoStrokes()).toEqual([existing]);
    let finish: ((result: persistence.HomeDemoPersistenceProbeResult) => void) | undefined;
    vi.spyOn(persistence, "probeHomeDemoPersistence").mockImplementationOnce(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    render(<HomeTenSecondProofStrip />);
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(strokeCount()).toBe("1");
    await act(async () => { finish?.({ supported: true, reason: "ok" }); });
    await waitFor(() => expect(strokeCount()).toBe("2"));
    await waitFor(async () => {
      const saved = await loadHomeDemoStrokes();
      expect(saved).toHaveLength(2);
      expect(saved[0]?.id).toBe(existing.id);
      expect(saved[1]?.pigment).toBe("vermilion");
    });
  });

  it("지우기 직후 선을 되살리면 초점과 저장된 선도 복원한다", async () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    await screen.findByText(/새로고침해도 그대로예요/u);
    const clear = screen.getByRole("button", { name: "지우기" });
    fireEvent.click(clear);
    expect(strokeCount()).toBe("0");
    expect(screen.queryByRole("button", { name: "투명 PNG 받기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "지우기 취소" }));
    expect(document.activeElement).toBe(clear);
    expect(strokeCount()).toBe("1");
    await screen.findByText(/새로고침해도 그대로예요/u);
    expect(await loadHomeDemoStrokes()).toHaveLength(1);
  });

  it("투명 파일을 만들지 못해도 화면의 선과 다운로드 버튼은 그대로 둔다", async () => {
    stubMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementationOnce((send) => send(null));
    render(<HomeTenSecondProofStrip />);
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    const download = screen.getByRole("button", { name: "투명 PNG 받기" });
    fireEvent.click(download);
    expect((await screen.findByRole("alert")).textContent).toContain("그린 선은 그대로예요");
    expect(strokeCount()).toBe("1");
    expect(download.getAttribute("aria-busy")).toBe("false");
  });

  it("손가락은 '여기서 그려 보기'를 누른 뒤에만 그리고, '그리기 끝내기'로 다시 스크롤로 돌아간다", async () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    const pad = screen.getByRole("img", { name: "10초 체험용 스케치 패드" });

    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 4, pointerType: "touch", button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 40, clientY: 40, pointerId: 4, pointerType: "touch" });
    expect(strokeCount()).toBe("0");
    expect(pad.getAttribute("data-touch-draw")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "여기서 그려 보기" }));
    expect(pad.getAttribute("data-touch-draw")).toBe("armed");
    expect(screen.queryByRole("button", { name: "여기서 그려 보기" })).toBeNull();
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 5, pointerType: "touch", button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 40, clientY: 40, pointerId: 5, pointerType: "touch" });
    await waitFor(() => expect(strokeCount()).toBe("1"));

    fireEvent.click(screen.getByRole("button", { name: "그리기 끝내기" }));
    expect(pad.getAttribute("data-touch-draw")).toBeNull();
  });

  it("지연된 저장 응답이 지우기 이후 거짓 보관 문구를 되살리지 않고, 저장 실패를 솔직히 알린다", async () => {
    stubMockCanvasContext();
    let resolveStaleSave: ((ok: boolean) => void) | undefined;
    const saveSpy = vi.spyOn(persistence, "saveHomeDemoStrokes").mockImplementationOnce(
      () => new Promise((resolve) => { resolveStaleSave = resolve; }),
    );

    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await act(async () => { resolveStaleSave?.(true); });
    expect(screen.queryByText(/새로고침해도 그대로예요/u)).toBeNull();

    // 저장 실패 시 실패 안내를 노출한다.
    saveSpy.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();

    // 지우기 실패 시에도 실패 안내를 노출한다.
    vi.spyOn(persistence, "clearHomeDemoStrokes").mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();
  });

  it("저장할 수 없는 브라우저에서는 남는다고 약속하지 않고, Canvas 구형 브라우저 색 폴백을 보장한다", async () => {
    vi.stubGlobal("indexedDB", undefined);
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="no"]')).not.toBeNull());
    expect(screen.getByText("이 브라우저에는 남지 않아요. 가볍게 그려 보세요.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/바로 남아요|새로고침해도/u);
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(strokeCount()).toBe("1");

    // 구형 브라우저처럼 oklch() 대입이 무시되는 Canvas 컨텍스트를 시뮬레이션한다.
    const canvas = document.createElement("canvas");
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: () => "oklch(0.985 0.008 88)",
    } as unknown as CSSStyleDeclaration);
    let storedFill = "black";
    const legacyCtx = {
      get fillStyle() { return storedFill; },
      set fillStyle(next: string) {
        if (!next.startsWith("oklch(")) storedFill = next;
      },
    } as unknown as CanvasRenderingContext2D;
    expect(resolveCanvasTokenColor(canvas, legacyCtx, "--hip-paper", "ivory")).toBe("ivory");
  });

  it("4가지 아티스트 안료 스와치(주홍·코발트·에메랄드·먹색) 클릭·방향키 조작을 반영하고 2차 베지어 곡선 및 IndexedDB 색상을 보존한다", async () => {
    const quadraticSpy = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) =>
        contextId === "2d"
          ? ({
              fillStyle: "",
              strokeStyle: "",
              lineWidth: 1,
              lineCap: "round",
              lineJoin: "round",
              fillRect: vi.fn(),
              strokeRect: vi.fn(),
              beginPath: vi.fn(),
              moveTo: vi.fn(),
              lineTo: vi.fn(),
              quadraticCurveTo: quadraticSpy,
              stroke: vi.fn(),
            } as unknown as CanvasRenderingContext2D)
          : null) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    );
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());

    const card = document.querySelector('[data-proof-card="local-sketch"]');
    expect(card?.getAttribute("data-active-pigment")).toBe("vermilion");

    const palette = screen.getByRole("button", { name: /잉크 색.*주홍/u });
    expect(palette.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "주홍" })).toBeNull();
    expect(screen.queryByRole("button", { name: "지우기" })).toBeNull();
    fireEvent.click(palette);
    expect(palette.getAttribute("aria-expanded")).toBe("true");
    const vermilionBtn = screen.getByRole("button", { name: "주홍" });
    vermilionBtn.focus();
    fireEvent.keyDown(vermilionBtn, { key: "ArrowRight" });
    const cobaltBtn = screen.getByRole("button", { name: "코발트" });
    expect(document.activeElement).toBe(cobaltBtn);
    expect(cobaltBtn.getAttribute("aria-pressed")).toBe("true");
    expect(card?.getAttribute("data-active-pigment")).toBe("cobalt");
    fireEvent.keyDown(cobaltBtn, { key: "Escape" });
    expect(document.activeElement).toBe(palette);
    expect(palette.textContent).toContain("코발트");
    expect(palette.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    await waitFor(() => expect(strokeCount()).toBe("1"));
    expect(quadraticSpy).toHaveBeenCalled();

    const persisted = await loadHomeDemoStrokes();
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.pigment).toBe("cobalt");
  });

  it("영어 모드에서 패드의 글자와 접근성 이름에 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Draw here" }));
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    for (const element of document.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });

  it("모듈은 650줄 이하·raw 색/transition-all/web storage 금지·CSS 터치 안전 규칙을 지킨다", () => {
    for (const filePath of SOURCE_FILES) {
      const source = readFileSync(filePath, "utf8");
      expect(source.split(/\r?\n/u).length, `${filePath} 줄 수`).toBeLessThanOrEqual(650);
      expect(source, `${filePath} hex 색 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source, `${filePath} rgb/hsl 금지`).not.toMatch(/\b(?:rgba?|hsla?)\s*\(/u);
      expect(source, `${filePath} transition-all 금지`).not.toMatch(/transition-all|transition\s*:\s*all/u);
      expect(source, `${filePath} web storage 금지`).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(source, `${filePath} 금지 용어`).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    }
    const css = readFileSync("apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css", "utf8");
    expect(css).toContain("touch-action: none");
    expect(css).toContain("touch-action: pan-y");
    expect(css).toContain("user-select: none");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("scale: none");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("outline: 2px solid Highlight");
  });
});
