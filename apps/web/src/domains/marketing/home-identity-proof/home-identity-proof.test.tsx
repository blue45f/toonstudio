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
import { resolveCanvasTokenColor, strokeWidths } from "./home-sketch-pad-canvas";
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

describe("바로 그려 보는 칸 — 닿는 즉시 그리기·저장 정직성", () => {
  it("저장 확인 중에도 종이를 바로 보여 주고, 포인터 가드와 포커스 유지 지우기를 지킨다", async () => {
    stubMockCanvasContext();
    let resolveProbe: ((result: persistence.HomeDemoPersistenceProbeResult) => void) | undefined;
    vi.spyOn(persistence, "probeHomeDemoPersistence").mockImplementationOnce(
      () => new Promise((resolve) => { resolveProbe = resolve; }),
    );

    render(<HomeTenSecondProofStrip />);
    expect(document.querySelector('[data-proof-card="local-sketch"]')?.getAttribute("data-persistence")).toBe("pending");
    await act(async () => { resolveProbe?.({ supported: true, reason: "ok" }); });
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());

    const pad = screen.getByRole("img", { name: "스케치 종이" });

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

    // 지우기 뒤 같은 자리에 '되돌리기'가 서고, 되돌리면 지우기 단추로 초점이 돌아온다.
    const clearWrite = vi.spyOn(persistence, "clearHomeDemoStrokes");
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(strokeCount()).toBe("0"));
    await waitFor(() => expect(clearWrite).toHaveBeenCalledTimes(1));
    await act(async () => {
      expect(await clearWrite.mock.results[0]?.value).toBe(true);
    });
    expect(await loadHomeDemoStrokes()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(strokeCount()).toBe("2");
    const clearBtn = screen.getByRole("button", { name: "지우기" });
    expect(document.activeElement).toBe(clearBtn);
    expect(clearBtn.hasAttribute("disabled")).toBe(false);
  });

  it("손가락은 누르는 순간 바로 그리고, 켜기·끝내기 단추를 거치지 않는다", async () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    const pad = screen.getByRole("img", { name: "스케치 종이" });
    expect(screen.queryByRole("button", { name: "여기서 그려 보기" })).toBeNull();
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 5, pointerType: "touch", button: 0, isPrimary: true, buttons: 1 });
    expect(document.querySelector('[data-proof-card="local-sketch"]')?.getAttribute("data-drawing")).toBe("true");
    fireEvent.pointerMove(pad, { clientX: 40, clientY: 40, pointerId: 5, pointerType: "touch", buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 40, clientY: 40, pointerId: 5, pointerType: "touch" });
    await waitFor(() => expect(strokeCount()).toBe("1"));
    expect(screen.queryByRole("button", { name: "그리기 끝내기" })).toBeNull();
    const css = readFileSync("apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css", "utf8");
    expect(css).toMatch(/\.hip-pad-canvas \{[^}]*touch-action: none/u);
  });

  it("유령 선은 빈 종이에서 한 번 그어 보이고, 움직임을 줄이면 정지하며, 첫 획이 생기면 사라진다", async () => {
    stubMockCanvasContext();
    const first = render(<HomeTenSecondProofStrip />);
    const ghost = () => document.querySelector(".hip-pad-ghost");
    expect(ghost()?.getAttribute("data-ghost")).toBe("draw");
    expect(ghost()?.getAttribute("aria-hidden")).toBe("true");
    first.unmount();
    render(<HomeTenSecondProofStrip ghost={false} />);
    expect(ghost()?.getAttribute("data-ghost")).toBe("still");
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(ghost()).toBeNull();
    // 안내 문단이 없다: 보이는 글은 문제가 있을 때만 나온다.
    expect(document.querySelectorAll(".hip-pad-meta")).toHaveLength(0);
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
    const existing = persistence.createSampleDemoStroke(0, "cobalt");
    expect(await saveHomeDemoStrokes([existing])).toBe(true);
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
      expect(saved[1]?.pigment).toBe("ink");
    });
  });

  it("잘 남았다는 소식은 화면 읽기에만 알리고, 지운 선을 되살리면 저장도 되살린다", async () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    const kept = await screen.findByText("이 브라우저에 남았어요");
    expect(kept.className).toBe("sr-only");
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(strokeCount()).toBe("0");
    expect(screen.getByRole("button", { name: "투명 PNG 받기" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(strokeCount()).toBe("1");
    await screen.findByText("이 브라우저에 남았어요");
    expect(await loadHomeDemoStrokes()).toHaveLength(1);
  });

  it("투명 파일을 만들지 못해도 화면의 선과 받기 단추는 그대로 둔다", async () => {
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

  it("지연된 저장 응답이 지우기 이후 거짓 보관 소식을 되살리지 않고, 저장 실패를 솔직히 알린다", async () => {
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
    expect(screen.queryByText("이 브라우저에 남았어요")).toBeNull();

    saveSpy.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();

    vi.spyOn(persistence, "clearHomeDemoStrokes").mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();
  });

  it("저장할 수 없는 브라우저에서는 남는다고 약속하지 않고, Canvas 구형 브라우저 색 폴백을 보장한다", async () => {
    vi.stubGlobal("indexedDB", undefined);
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="no"]')).not.toBeNull());
    expect(screen.getByText("이 브라우저엔 남지 않아요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    expect(strokeCount()).toBe("1");
    expect(screen.queryByText("이 브라우저에 남았어요")).toBeNull();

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

  it("색은 먹·주황·군청 셋이고 방향키로 고르며, 곡선과 고른 색을 그대로 남긴다", async () => {
    const quadraticSpy = vi.fn();
    const widths: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) =>
        contextId === "2d"
          ? ({
              fillStyle: "",
              strokeStyle: "",
              get lineWidth() { return widths.at(-1) ?? 1; },
              set lineWidth(next: number) { widths.push(next); },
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
    expect(card?.getAttribute("data-active-pigment")).toBe("ink");

    const swatches = screen.getAllByRole("radio");
    expect(swatches.map((swatch) => swatch.getAttribute("aria-label"))).toEqual(["먹", "주황", "군청"]);
    expect(swatches.filter((swatch) => swatch.tabIndex === 0)).toHaveLength(1);
    swatches[0]?.focus();
    fireEvent.keyDown(swatches[0] as HTMLElement, { key: "End" });
    const cobalt = screen.getByRole("radio", { name: "군청" });
    expect(document.activeElement).toBe(cobalt);
    expect(cobalt.getAttribute("aria-checked")).toBe("true");
    expect(card?.getAttribute("data-active-pigment")).toBe("cobalt");

    fireEvent.click(screen.getByRole("button", { name: "예시 선 긋기" }));
    await waitFor(() => expect(strokeCount()).toBe("1"));
    expect(quadraticSpy).toHaveBeenCalled();
    // 긋는 빠르기를 따라 굵기가 바뀐다(한 획 안에서 굵기가 하나가 아니다).
    expect(new Set(widths.filter((width) => width > 3)).size).toBeGreaterThan(1);
    await waitFor(async () => {
      const persisted = await loadHomeDemoStrokes();
      expect(persisted).toHaveLength(1);
      expect(persisted[0]?.pigment).toBe("cobalt");
    });
  });

  it("빠르기 굵기는 느린 곳이 굵고 획 끝은 가늘어진다", () => {
    const slow = Array.from({ length: 12 }, (_, index) => ({ x: 0.1 + index * 0.002, y: 0.5 }));
    const fast = Array.from({ length: 12 }, (_, index) => ({ x: 0.05 + index * 0.08, y: 0.5 }));
    const slowWidths = strokeWidths(slow);
    const fastWidths = strokeWidths(fast);
    expect(slowWidths[6] ?? 0).toBeGreaterThan(fastWidths[6] ?? 0);
    expect(slowWidths[0] ?? 0).toBeLessThan(slowWidths[6] ?? 0);
    expect(slowWidths.at(-1) ?? 0).toBeLessThan(slowWidths[6] ?? 0);
  });

  it("영어 모드에서 패드의 글자와 접근성 이름에 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-persistence="yes"]')).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Add a sample line" }));
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    for (const element of document.querySelectorAll("[aria-label], [title]")) {
      expect(`${element.getAttribute("aria-label") ?? ""} ${element.getAttribute("title") ?? ""}`).not.toMatch(/[가-힣]/u);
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
    // 누르는 자리는 44px 이상(2.75rem).
    expect(css).toMatch(/\.hip-swatch \{[^}]*inline-size: 2\.75rem/u);
    expect(css).toMatch(/\.hip-pad-action \{[^}]*min-block-size: 2\.75rem/u);
  });
});
