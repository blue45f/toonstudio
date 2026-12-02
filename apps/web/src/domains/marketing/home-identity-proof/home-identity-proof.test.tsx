// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { HomeVividHero } from "../HomeVividHero";
import * as persistence from "./home-demo-persistence";
import {
  clearHomeDemoStrokes,
  COMPANION_DEVICES_MANUAL_ROUTE,
  COMPANION_DEVICES_ROUTE,
  CREATOR_ENGINE_BENEFIT_CARDS,
  HONEST_COMPARE_ROUTE,
  INFRASTRUCTURE_ARCHITECTURE_ROUTE,
  isValidSketchStroke,
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  MAX_POINTS_PER_STROKE,
  probeHomeDemoPersistence,
  projectSceneWireframe,
  saveHomeDemoStrokes,
  SCENE_FOCAL_LENGTH,
  SCENE_VIEWBOX_HEIGHT,
  SCENE_VIEWBOX_WIDTH,
  TRY_STUDIO_ROUTE,
} from "./home-identity-proof-data";
import { resolveCanvasTokenColor } from "./home-sketch-pad-canvas";
import { HomeHonestCompareAndDevicesBand } from "./HomeHonestCompareAndDevicesBand";
import { HomeTenSecondProofStrip } from "./HomeTenSecondProofStrip";

const SOURCE_FILES = [
  "apps/web/src/domains/marketing/home-identity-proof/home-demo-persistence.ts",
  "apps/web/src/domains/marketing/home-identity-proof/home-sketch-pad-canvas.ts",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof-data.ts",
  "apps/web/src/domains/marketing/home-identity-proof/HomeTenSecondProofStrip.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/HomeHonestCompareAndDevicesBand.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css",
] as const;

const FORBIDDEN_FRONT_DOOR_COPY = /무상\s*인프라|운영비\s*0원|105개\s*엔진|WASM64|\bOPFS\b|\bWAL\b/u;
const FORBIDDEN_COMPETITOR_COPY =
  /\b(?:nanobanana|shaper|procreate|figma|photoshop|clip[-\s]?studio|csp|sketchup|joy-?con|canva|notion|plotr|creco)\b|포토샵|노션|카톡|조이콘/iu; // naming-hygiene-allow-test
const FORBIDDEN_OVERCLAIM_COPY =
  /0\.2초|지연\s*없이|zero\s+lag|멈추지\s*않습니다|never\s+stops|끊김\s*없이|continues\s+smoothly|원천\s*격리|5개\s*앱|다섯\s*개\s*앱/iu;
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

describe("홈 10초 인터랙티브 증명 — 3D 구도 투영과 정확한 소실점(P2-4)", () => {
  it("소실점과 지평선이 동일한 focal 공식으로 복도 깊이선 수렴점과 일치한다", () => {
    const yaw = -14;
    const pitch = 4;
    const geometry = projectSceneWireframe("classroom", yaw, pitch);
    const yawRad = (yaw * Math.PI) / 180;
    const pitchRad = (pitch * Math.PI) / 180;
    const expectedVx = Number((SCENE_VIEWBOX_WIDTH / 2 + (Math.tan(yawRad) / Math.cos(pitchRad)) * SCENE_FOCAL_LENGTH).toFixed(1));
    const expectedHy = Number((SCENE_VIEWBOX_HEIGHT / 2 + Math.tan(pitchRad) * SCENE_FOCAL_LENGTH).toFixed(1));

    expect(geometry.vanishingX).toBe(expectedVx);
    expect(geometry.horizonY).toBe(expectedHy);

    // 실제 투영된 복도 좌·우 바닥선(cl-fl, cl-fr)의 교점이 (vanishingX, horizonY)와 일치해야 한다.
    const left = geometry.segments.find((line) => line.id === "cl-fl");
    const right = geometry.segments.find((line) => line.id === "cl-fr");
    if (!left || !right) throw new Error("복도 깊이선이 필요합니다.");
    const denom = (left.x1 - left.x2) * (right.y1 - right.y2) - (left.y1 - left.y2) * (right.x1 - right.x2);
    const ix = ((left.x1 * left.y2 - left.y1 * left.x2) * (right.x1 - right.x2) - (left.x1 - left.x2) * (right.x1 * right.y2 - right.y1 * right.x2)) / denom;
    const iy = ((left.x1 * left.y2 - left.y1 * left.x2) * (right.y1 - right.y2) - (left.y1 - left.y2) * (right.x1 * right.y2 - right.y1 * right.x2)) / denom;
    expect(Math.abs(ix - geometry.vanishingX)).toBeLessThan(1.2);
    expect(Math.abs(iy - geometry.horizonY)).toBeLessThan(1.2);
  });

  it("프리셋과 카메라 슬라이더를 바꾼 뒤 컷에 넣기를 누르면 인접 웹툰 컷에 선화·톤을 반영한다", () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    const card = document.querySelector<HTMLElement>('[data-proof-card="angle-to-panel"]');
    if (!card) throw new Error("Demo 1 카드가 필요합니다.");

    expect(card.querySelector('[data-panel-stamped="false"]')).not.toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "도심 옥상" }));
    fireEvent.change(within(card).getByRole("slider", { name: "카메라 좌우 회전 각도" }), { target: { value: "30" } });
    fireEvent.change(within(card).getByRole("slider", { name: "카메라 상하 높낮이 각도" }), { target: { value: "12" } });
    fireEvent.click(within(card).getByRole("button", { name: "이 구도로 컷에 넣기" }));

    const stampedBox = card.querySelector('[data-panel-stamped="true"]');
    expect(stampedBox?.querySelectorAll("polygon").length).toBeGreaterThan(0);
    expect(within(card).getByText(/도심 옥상 \(30° \/ 12°\)/u)).toBeTruthy();
  });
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

describe("Demo 2 인터랙션 하드닝 — P1-1/P1-2/P1-3, P2-3/P2-5/P2-7/P2-8", () => {
  it("pending 자리표시자에서 재번호 없이 전환(P2-3)되고, 포인터 가드(P1-3)·포커스 유지 지우기(P2-5)를 지킨다", async () => {
    stubMockCanvasContext();
    let resolveProbe: ((result: persistence.HomeDemoPersistenceProbeResult) => void) | undefined;
    vi.spyOn(persistence, "probeHomeDemoPersistence").mockImplementationOnce(
      () => new Promise((resolve) => { resolveProbe = resolve; }),
    );

    render(<HomeTenSecondProofStrip />);
    // 프로브 중에는 3열 고정 자리표시자와 03 번호를 유지해 레이아웃 점프를 막는다.
    expect(document.querySelector('[data-proof-card="local-sketch-pending"]')).not.toBeNull();
    expect(document.querySelector('[data-proof-count="3"]')).not.toBeNull();
    expect(document.querySelector('[data-proof-card="dialogue-redline"]')?.textContent).toContain("03 ·");

    await act(async () => { resolveProbe?.({ supported: true, reason: "ok" }); });
    await waitFor(() => {
      expect(document.querySelector('[data-proof-card="local-sketch"]')).not.toBeNull();
    });

    const card = document.querySelector<HTMLElement>('[data-proof-card="local-sketch"]');
    if (!card) throw new Error("Demo 2 카드가 필요합니다.");
    const pad = within(card).getByRole("img", { name: "로컬 저장 확인용 미니 스케치 패드" });

    // 우클릭(button=2)과 보조 포인터(isPrimary=false)는 무시된다.
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 9, button: 2, isPrimary: true });
    fireEvent.pointerUp(pad, { clientX: 20, clientY: 20, pointerId: 9 });
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 10, button: 0, isPrimary: false });
    fireEvent.pointerUp(pad, { clientX: 20, clientY: 20, pointerId: 10 });
    expect(within(card).getByText("0획 기록")).toBeTruthy();

    // 주 포인터 1로 그리는 중 포인터 2 이벤트는 끼어들지 못하며 buttons=0이면 즉시 종료한다.
    fireEvent.pointerDown(pad, { clientX: 16, clientY: 16, pointerId: 1, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerDown(pad, { clientX: 90, clientY: 90, pointerId: 2, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 95, clientY: 95, pointerId: 2, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 48, clientY: 44, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 52, clientY: 48, pointerId: 1, buttons: 0 });
    await waitFor(() => expect(within(card).getByText("1획 기록")).toBeTruthy());

    // lostPointerCapture도 활성 획을 안전하게 마무리한다.
    fireEvent.pointerDown(pad, { clientX: 30, clientY: 30, pointerId: 3, button: 0, isPrimary: true, buttons: 1 });
    fireEvent.lostPointerCapture(pad, { pointerId: 3 });
    await waitFor(() => expect(within(card).getByText("2획 기록")).toBeTruthy());

    // 지우기 버튼은 native disabled 없이 aria-disabled로 포커스를 유지한다(P2-5).
    const clearBtn = within(card).getByRole("button", { name: "지우기" });
    clearBtn.focus();
    fireEvent.click(clearBtn);
    await waitFor(() => expect(within(card).getByText("0획 기록")).toBeTruthy());
    expect(clearBtn.getAttribute("aria-disabled")).toBe("true");
    expect(clearBtn.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(clearBtn);
  });

  it("지연된 저장 응답이 지우기 이후 거짓 보관 문구를 되살리지 않고, 저장 실패를 솔직히 알린다(P1-1)", async () => {
    stubMockCanvasContext();
    let resolveStaleSave: ((ok: boolean) => void) | undefined;
    const saveSpy = vi.spyOn(persistence, "saveHomeDemoStrokes").mockImplementationOnce(
      () => new Promise((resolve) => { resolveStaleSave = resolve; }),
    );

    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-proof-card="local-sketch"]')).not.toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "샘플 획 긋기" }));
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await act(async () => { resolveStaleSave?.(true); });
    expect(screen.queryByText(/이 브라우저에 보관됨/u)).toBeNull();

    // 저장 실패 시 실패 안내를 노출한다.
    saveSpy.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "샘플 획 긋기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();

    // 지우기 실패 시에도 실패 안내를 노출한다.
    vi.spyOn(persistence, "clearHomeDemoStrokes").mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(await screen.findByText("이 브라우저에 저장하지 못했어요")).toBeTruthy();
  });

  it("스토리지 불가 시 소개 문구에서 브라우저 스케치 약속을 생략하고(P1-2), Canvas 구형 브라우저 색 폴백을 보장한다(P2-8)", async () => {
    vi.stubGlobal("indexedDB", undefined);
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => expect(document.querySelector('[data-proof-count="2"]')).not.toBeNull());
    expect(document.querySelector('[data-proof-card="local-sketch"]')).toBeNull();
    expect(document.body.textContent).not.toContain("새로고침에도 남는 브라우저 스케치");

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
});

describe("Demo 3 접근성(P2-6) · 정직 비교·보조 기기(P1-2/P2-7) · 정적 위생", () => {
  it("PD 레드라인 토글은 일정한 이름과 aria-pressed를 유지하고 live 영역 안에서 노트를 알린다(P2-6)", () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);
    const card = document.querySelector<HTMLElement>('[data-proof-card="dialogue-redline"]');
    if (!card) throw new Error("Demo 3 카드가 필요합니다.");

    const toggle = within(card).getByRole("button", { name: "PD 레드라인" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const note = card.querySelector('[data-pd-redline="visible"]');
    expect(note?.closest('[aria-live="polite"]')).not.toBeNull();
    expect(note?.textContent).toContain("3컷 대사 1줄 줄이면 모바일 호흡이 더 살아나요");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(card.querySelector('[data-pd-redline="visible"]')).toBeNull();
  });

  it("정직 비교·보조 기기 섹션·히어로 문구가 과장·금지 용어 없이 실제 경로와 ARIA 구조를 따른다", async () => {
    stubMockCanvasContext();
    render(
      <MemoryRouter>
        <HomeVividHero />
        <HomeHonestCompareAndDevicesBand />
      </MemoryRouter>,
    );
    expect(document.body.textContent).toContain("PSD 가져오기·내보내기 호환");
    expect(document.body.textContent).not.toContain("CLIP 왕복");
    expect(document.body.textContent).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    expect(screen.getByRole("link", { name: "가입 없이 바로 그려보기" }).getAttribute("href")).toBe(TRY_STUDIO_ROUTE);
    expect(screen.getByRole("link", { name: "경쟁 도구 7종 정직 비교표 보기" }).getAttribute("href")).toBe(HONEST_COMPARE_ROUTE);
    expect(COMPANION_DEVICES_ROUTE).toBe("/devices");
    const infraDisclosure = document.querySelector<HTMLDetailsElement>('[data-home-infra-disclosure="true"]');
    expect(infraDisclosure).not.toBeNull();
    expect(infraDisclosure?.open).toBe(false);
    fireEvent.click(infraDisclosure!.querySelector("summary")!);
    expect(infraDisclosure?.open).toBe(true);
    expect(screen.getByRole("link", { name: "내 기기·환경 호환성 확인" }).getAttribute("href")).toBe("/devices");
    expect(document.querySelector("section.hip-devices")?.getAttribute("aria-labelledby")).toBe("home-companion-devices-title");

    // P1 #4: 공개 밴드 전체에 타사 상표명·과장 수치·무근거 5개 앱 표현이 없어야 한다.
    const band = document.querySelector<HTMLElement>('[data-home-identity-band="honest-compare"]');
    if (!band) throw new Error("정직 비교·창작 엔진 밴드가 필요합니다.");
    expect(band.textContent).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    expect(band.textContent).not.toMatch(FORBIDDEN_COMPETITOR_COPY);
    expect(band.textContent).not.toMatch(FORBIDDEN_OVERCLAIM_COPY);

    // 3대 창작자 체감 혜택 카드(P1 #2) 및 하단 1클릭 진입 링크(P2 #8) 검증
    const showcase = within(band).getByRole("region", { name: /내 장비의 성능과 원고 주권을 그대로 지키는 창작 구조/u });
    expect(CREATOR_ENGINE_BENEFIT_CARDS).toHaveLength(3);
    expect(showcase.querySelectorAll("[data-engine-benefit-card]")).toHaveLength(3);
    expect(showcase.textContent).toContain("내 집 PC를 나만의 4K 원격 렌더 팜으로");
    expect(showcase.textContent).toContain("인터넷이 끊겨도 브라우저 로컬 우선 저장·복구");
    expect(showcase.textContent).toContain("창작자 원고 주권 · 온디바이스 저작권 증명");
    expect(showcase.textContent).toContain("직결 P2P 연결 시 중앙 서버를 거치지 않고");
    expect(showcase.textContent).toContain("기본 비학습 경로로 분리");
    expect(showcase.textContent).toContain("C2PA 원본 서명");

    expect(within(showcase).getByRole("link", { name: "분산 아키텍처·인프라 구성도 보기" }).getAttribute("href")).toBe(
      INFRASTRUCTURE_ARCHITECTURE_ROUTE,
    );
    expect(within(showcase).getByRole("link", { name: "멀티기기 연결 허브" }).getAttribute("href")).toBe("/devices");
    expect(within(showcase).getByRole("link", { name: "보조 디바이스 기술 매뉴얼" }).getAttribute("href")).toBe(
      COMPANION_DEVICES_MANUAL_ROUTE,
    );

    // 집 PC 남는 GPU · 로컬 Ollama(LLaMA) 플래그십 스포트라이트 카드 및 실제 경로 검증
    const gpuSpotlight = band.querySelector<HTMLElement>('[data-home-gpu-spotlight="true"]');
    expect(gpuSpotlight).not.toBeNull();
    expect(gpuSpotlight?.textContent).toContain("집 PC 남는 GPU · 로컬 Ollama(LLaMA) 무료 연결");
    expect(gpuSpotlight?.textContent).toContain("₩0");
    expect(gpuSpotlight?.textContent).toContain("npx toonstudio gpu-pair --serve");
    expect(gpuSpotlight?.querySelector('[data-home-gpu-spotlight-devices-link="true"]')?.getAttribute("href")).toBe(
      "/devices",
    );
    expect(gpuSpotlight?.querySelector('[data-home-gpu-spotlight-integrations-link="true"]')?.getAttribute("href")).toBe(
      "/integrations",
    );

    // 영어 모드에서 한글이 남지 않는다.
    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <HomeVividHero />
        <HomeTenSecondProofStrip />
        <HomeHonestCompareAndDevicesBand />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector('[data-proof-card="local-sketch"]')).not.toBeNull());
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    for (const element of document.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });

  it("신규 모듈은 650줄 이하·raw 색/transition-all/web storage 금지·CSS 터치 안전 규칙을 지킨다", () => {
    for (const filePath of SOURCE_FILES) {
      const source = readFileSync(filePath, "utf8");
      expect(source.split(/\r?\n/u).length, `${filePath} 줄 수`).toBeLessThanOrEqual(650);
      expect(source, `${filePath} hex 색 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source, `${filePath} rgb/hsl 금지`).not.toMatch(/\b(?:rgba?|hsla?)\s*\(/u);
      expect(source, `${filePath} transition-all 금지`).not.toMatch(/transition-all|transition\s*:\s*all/u);
      expect(source, `${filePath} web storage 금지`).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(source, `${filePath} tablist 금지`).not.toContain('role="tablist"');
      expect(source, `${filePath} 금지 용어`).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    }
    const bandSource = readFileSync(
      "apps/web/src/domains/marketing/home-identity-proof/HomeHonestCompareAndDevicesBand.tsx",
      "utf8",
    );
    expect(bandSource).not.toContain("Sparkles");
    const dataSource = readFileSync(
      "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof-data.ts",
      "utf8",
    );
    expect(dataSource).not.toMatch(FORBIDDEN_COMPETITOR_COPY);
    expect(dataSource).not.toMatch(FORBIDDEN_OVERCLAIM_COPY);

    const css = readFileSync("apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css", "utf8");
    expect(css).toContain("touch-action: none");
    expect(css).toContain("user-select: none");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("scale: none");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("outline: 2px solid Highlight");
    expect(css).toContain(".hip-engine-frame");
    expect(css).toContain(".hip-engine-card");
  });
});
