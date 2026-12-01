// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { HomeVividHero } from "../HomeVividHero";
import {
  clearHomeDemoStrokes,
  COMPANION_DEVICES_ROUTE,
  HONEST_COMPARE_ROUTE,
  loadHomeDemoStrokes,
  probeHomeDemoPersistence,
  projectSceneWireframe,
  saveHomeDemoStrokes,
  TRY_STUDIO_ROUTE,
} from "./home-identity-proof-data";
import { HomeHonestCompareAndDevicesBand } from "./HomeHonestCompareAndDevicesBand";
import { HomeTenSecondProofStrip } from "./HomeTenSecondProofStrip";

const SOURCE_FILES = [
  "apps/web/src/domains/marketing/home-identity-proof/home-demo-persistence.ts",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof-data.ts",
  "apps/web/src/domains/marketing/home-identity-proof/HomeTenSecondProofStrip.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/HomeHonestCompareAndDevicesBand.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css",
] as const;

const FORBIDDEN_FRONT_DOOR_COPY = /운영비\s*0원|105개\s*엔진|WASM64|\bOPFS\b|\bWAL\b/u;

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
    .mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("홈 10초 인터랙티브 증명 — 3D 구도 투영과 컷 적용", () => {
  it("3개 장면 프리셋과 카메라 각도를 결정론적 SVG 선분·톤 면으로 투영한다", () => {
    const classroomA = projectSceneWireframe("classroom", -20, 5);
    const classroomB = projectSceneWireframe("classroom", 25, 15);
    const rooftop = projectSceneWireframe("rooftop", 120, -90);
    const cafe = projectSceneWireframe("cafe", 0, 0);

    expect(classroomA.segments.length).toBeGreaterThan(10);
    expect(classroomA.polygons.length).toBeGreaterThan(0);
    expect(classroomA.vanishingX).not.toBe(classroomB.vanishingX);
    expect(classroomA.horizonY).not.toBe(classroomB.horizonY);
    expect(rooftop.segments.length).toBeGreaterThan(10);
    expect(cafe.segments.length).toBeGreaterThan(10);
  });

  it("프리셋과 카메라 슬라이더를 바꾼 뒤 컷에 넣기를 누르면 인접 웹툰 컷에 선화·톤을 반영한다", async () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);

    const card = document.querySelector<HTMLElement>('[data-proof-card="angle-to-panel"]');
    expect(card).not.toBeNull();
    if (!card) throw new Error("Demo 1 카드가 필요합니다.");

    expect(card.querySelector('[data-panel-stamped="false"]')).not.toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "도심 옥상" }));
    const yawSlider = within(card).getByRole("slider", { name: "카메라 좌우 회전 각도" });
    const pitchSlider = within(card).getByRole("slider", { name: "카메라 상하 높낮이 각도" });
    fireEvent.change(yawSlider, { target: { value: "30" } });
    fireEvent.change(pitchSlider, { target: { value: "12" } });

    fireEvent.click(within(card).getByRole("button", { name: "이 구도로 컷에 넣기" }));

    const stampedBox = card.querySelector('[data-panel-stamped="true"]');
    expect(stampedBox).not.toBeNull();
    expect(stampedBox?.querySelectorAll("polygon").length).toBeGreaterThan(0);
    expect(within(card).getByText(/도심 옥상 \(30° \/ 12°\)/u)).toBeTruthy();
  });
});

describe("홈 10초 인터랙티브 증명 — IndexedDB 기기 우선 저장 및 시크릿 모드 차단 대응", () => {
  it("IndexedDB 지원 환경에서는 그린 획이 다시 마운트(새로고침) 후에도 유지되고 지우기로 초기화된다", async () => {
    stubMockCanvasContext();
    const probe = await probeHomeDemoPersistence();
    expect(probe).toEqual({ supported: true, reason: "ok" });

    const firstMount = render(<HomeTenSecondProofStrip />);
    await waitFor(() => {
      expect(document.querySelector('[data-proof-card="local-sketch"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-proof-count="3"]')).not.toBeNull();

    const sketchCard = document.querySelector<HTMLElement>('[data-proof-card="local-sketch"]');
    if (!sketchCard) throw new Error("Demo 2 카드가 필요합니다.");

    // 포인터 그리기 + 키보드 샘플 획 모두 IndexedDB에 기록한다.
    const pad = within(sketchCard).getByLabelText("로컬 저장 확인용 미니 스케치 패드");
    fireEvent.pointerDown(pad, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: 80, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(pad, { clientX: 80, clientY: 60, pointerId: 1 });
    fireEvent.click(within(sketchCard).getByRole("button", { name: "샘플 획 긋기" }));

    await waitFor(async () => {
      const persisted = await loadHomeDemoStrokes();
      expect(persisted).toHaveLength(2);
    });

    // 새로고침 시뮬레이션: 언마운트 후 새로 마운트해도 2획이 복원되어야 한다.
    firstMount.unmount();
    render(<HomeTenSecondProofStrip />);
    await waitFor(() => {
      expect(screen.getByText("2획 기록")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(async () => {
      expect(screen.getByText("0획 기록")).toBeTruthy();
      expect(await loadHomeDemoStrokes()).toHaveLength(0);
    });
  });

  it("IndexedDB가 없거나 시크릿 모드처럼 quota가 0이면 fail-closed로 로컬 저장 데모를 숨긴다", async () => {
    vi.stubGlobal("indexedDB", undefined);
    expect(await probeHomeDemoPersistence()).toEqual({ supported: false, reason: "no-indexeddb" });
    expect(await saveHomeDemoStrokes([{ id: "a", points: [{ x: 0.1, y: 0.1 }] }])).toBe(false);
    expect(await clearHomeDemoStrokes()).toBe(false);

    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("navigator", {
      ...window.navigator,
      storage: {
        estimate: vi.fn(async () => ({ quota: 0, usage: 0 })),
      },
    });
    expect(await probeHomeDemoPersistence()).toEqual({ supported: false, reason: "restricted-quota" });

    render(<HomeTenSecondProofStrip />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('[data-proof-card="local-sketch"]')).toBeNull();
    expect(document.querySelector('[data-proof-count="2"]')).not.toBeNull();
  });
});

describe("홈 10초 인터랙티브 증명 — 대사 말풍선 + 꼬리 4방향 + PD 레드라인", () => {
  it("대사를 입력하고 꼬리 방향을 바꾸며 PD 레드라인 메모를 토글할 수 있다", () => {
    stubMockCanvasContext();
    render(<HomeTenSecondProofStrip />);

    const card = document.querySelector<HTMLElement>('[data-proof-card="dialogue-redline"]');
    if (!card) throw new Error("Demo 3 카드가 필요합니다.");

    const input = within(card).getByRole("textbox", { name: "컷 대사 입력" });
    fireEvent.change(input, { target: { value: "지금 바로 다음 컷으로 넘어가자!" } });
    expect(within(card).getByText("지금 바로 다음 컷으로 넘어가자!")).toBeTruthy();

    fireEvent.click(within(card).getByRole("button", { name: "오른쪽 위" }));
    expect(card.querySelector(".hip-balloon")?.getAttribute("data-tail")).toBe("top-right");

    expect(card.querySelector('[data-pd-redline="visible"]')).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "PD 레드라인 보기" }));
    expect(card.querySelector('[data-pd-redline="visible"]')?.textContent).toContain(
      "3컷 대사 1줄 줄이면 모바일 호흡이 더 살아나요",
    );

    fireEvent.click(within(card).getByRole("button", { name: "PD 레드라인 숨기기" }));
    expect(card.querySelector('[data-pd-redline="visible"]')).toBeNull();

    // 프리셋 선택 시 사용자 입력 대신 프리셋 대사로 복귀한다.
    fireEvent.click(within(card).getByRole("button", { name: "긴장 전환" }));
    expect(within(card).getByText("잠깐, 방금 복도에서 그 소리 들었어?")).toBeTruthy();
  });

  it("영어 로케일에서는 증명 밴드와 정직 비교 밴드에 한글이 남지 않는다", async () => {
    stubMockCanvasContext();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <HomeTenSecondProofStrip />
        <HomeHonestCompareAndDevicesBand />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.querySelector('[data-proof-card="local-sketch"]')).not.toBeNull();
    });
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    for (const element of document.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});

describe("정직한 3행 비교표 · 보조 기기 스트립 · 과장/내부 용어 금지 및 정적 위생", () => {
  it("타사 강점을 첫 행에 먼저 인정하고 왕복 제거·기기 우선 저장·보조 기기를 실제 라우트로 연결한다", () => {
    render(
      <MemoryRouter>
        <HomeVividHero />
        <HomeHonestCompareAndDevicesBand />
      </MemoryRouter>,
    );

    const rows = document.querySelectorAll<HTMLLIElement>(".hip-compare-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.getAttribute("data-contrast-id")).toBe("honest-limit");
    expect(rows[0]?.getAttribute("data-contrast-kind")).toBe("competitor-lead");
    expect(rows[0]?.textContent).toContain("Clip Studio Paint");
    expect(rows[0]?.textContent).toContain("PSD · CLIP");
    expect(rows[1]?.getAttribute("data-contrast-id")).toBe("workflow-consolidation");
    expect(rows[2]?.getAttribute("data-contrast-id")).toBe("local-first-and-rights");

    expect(screen.getByRole("link", { name: "가입 없이 바로 그려보기" }).getAttribute("href")).toBe(TRY_STUDIO_ROUTE);
    expect(screen.getByRole("link", { name: "경쟁 도구 7종 정직 비교표 보기" }).getAttribute("href")).toBe(HONEST_COMPARE_ROUTE);
    expect(screen.getByRole("link", { name: "내 기기·환경 호환성 확인" }).getAttribute("href")).toBe(COMPANION_DEVICES_ROUTE);

    const devices = document.querySelectorAll("[data-companion-device]");
    expect(devices).toHaveLength(4);
    expect(document.body.textContent).toContain("구형 폰 QR 팔레트");
    expect(document.body.textContent).toContain("3스위치 풋 페달");
    expect(document.body.textContent).toContain("조이콘 · MIDI 다이얼");
    expect(document.body.textContent).toContain("전자잉크 보조 보드");

    // 금지 과장/내부 기술 용어는 공개 첫 화면 어디에도 노출하지 않는다.
    expect(document.body.textContent).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("신규 모듈 파일은 raw hex/rgb/hsl, transition-all, localStorage/sessionStorage, 650줄 초과를 금지한다", () => {
    for (const filePath of SOURCE_FILES) {
      const source = readFileSync(filePath, "utf8");
      const lines = source.split(/\r?\n/u).length;
      expect(lines, `${filePath} 줄 수`).toBeLessThanOrEqual(650);
      expect(source, `${filePath} hex 색 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source, `${filePath} rgb/hsl 금지`).not.toMatch(/\b(?:rgba?|hsla?)\s*\(/u);
      expect(source, `${filePath} transition-all 금지`).not.toMatch(/transition-all|transition\s*:\s*all/u);
      expect(source, `${filePath} web storage 금지`).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(source, `${filePath} tablist 금지`).not.toContain('role="tablist"');
      expect(source, `${filePath} 금지 용어`).not.toMatch(FORBIDDEN_FRONT_DOOR_COPY);
    }
  });
});
