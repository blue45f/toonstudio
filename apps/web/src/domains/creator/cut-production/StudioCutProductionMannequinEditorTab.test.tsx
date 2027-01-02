// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

const kvDb = vi.hoisted(() => ({ rows: new Map<string, string | null>() }));
vi.mock("../workspace/local-database-runtime", () => ({
  retryFailedStudioLocalDatabaseOpen: async () => true,
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (namespace: string, key: string) => kvDb.rows.get(`${namespace}:${key}`) ?? null,
    kvCompareAndSet: async (namespace: string, key: string, expected: string | null, next: string | null) => {
      const fullKey = `${namespace}:${key}`;
      const current = kvDb.rows.get(fullKey) ?? null;
      if (current !== expected) return false;
      kvDb.rows.set(fullKey, next);
      return true;
    },
  }),
}));

vi.mock("../workspace/server-ai-client", () => ({
  useStudioServerFreeImageStatus: () => ({
    configured: true,
    model: "@cf/black-forest-labs/flux-1-schnell",
    width: 1024,
    height: 1024,
    userDailyLimit: 20,
  }),
  useStudioServerFreeImageQuota: () => ({ userRemaining: 18, userDailyLimit: 20 }),
  generateStudioServerFreeImage: vi.fn(),
  completeStudioServerText: vi.fn(),
}));

vi.mock("../ai/studio-ai-personal-image-route", () => ({
  useStudioPersonalImageRoute: () => false,
  studioPersonalImageRoutes: () => [],
}));

function makeElements(): El[] {
  return [
    { id: "frame-1", type: "frame", x: 0, y: 0, width: 320, height: 480, bgColor: "#FFFFFF" },
    { id: "frame-2", type: "frame", x: 0, y: 500, width: 320, height: 460, bgColor: "#FFFFFF" },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "speech",
      text: "지금 막아야 해!",
      x: 40,
      y: 40,
      width: 140,
      height: 70,
      fill: "#FFFFFF",
      textFill: "#111111",
      rotation: 0,
    },
    {
      id: "bubble-2",
      type: "bubble",
      variant: "speech",
      text: "서둘러!",
      x: 150,
      y: 120,
      width: 120,
      height: 60,
      fill: "#FFFFFF",
      textFill: "#111111",
      rotation: 0,
    },
  ];
}

function makeModel(commit = vi.fn(), selected: El | null = null): StudioCutProductionModel {
  return {
    canvasW: 640,
    canvasH: 1200,
    elements: makeElements(),
    selected,
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    commit,
    captureStudioMutationTicket: vi.fn(() => ({ version: 1 }) as never),
    canApplyStudioMutation: vi.fn(() => true),
  };
}

beforeEach(() => {
  kvDb.rows.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({
      paidOverageBlocked: true,
      tier2CloudPool: { pools: [{ id: "cloudflare", active: true, safeRequestCutoff: 180, usedRequests: 0 }] },
    }),
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("StudioCutProductionMannequinEditorTab", () => {
  it("손그림 콘티 역인식, 21체형·4렌즈·5손가락 마네킹 2D 평면화(aiProvenance 없음) 및 종이 깔기·말풍선·컷선을 실행한다", () => {
    const commit = vi.fn();
    const selected = makeElements().find(el => el.type === "bubble") ?? null;
    render(<StudioCutProductionDialog model={makeModel(commit, selected)} initialTab="mannequin" onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw|plotr|tooning/iu);

    const previewImg = screen.getByAltText("컷 카메라 뷰어 3D 마네킹 미리보기") as HTMLImageElement;
    expect(previewImg.src.startsWith("data:image/png;base64,")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "마네킹 예시 포즈 분석 (₩0)" }));
    expect(screen.getByText(/수평선 \d+%/u)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("체형 프리셋 (5종 · 21개 비례)"), { target: { value: "fist-foreshortening" } });
    fireEvent.change(screen.getByLabelText("광학 렌즈"), { target: { value: "ultra-wide" } });
    fireEvent.click(screen.getByRole("button", { name: "5손가락: 주먹" }));
    fireEvent.click(screen.getByRole("button", { name: "헤어 파츠 변경(색 잠금)" }));
    fireEvent.click(screen.getByRole("button", { name: "템플릿 포즈만 이식" }));
    fireEvent.click(screen.getByRole("button", { name: "3D 마네킹 → 2D 선화·채색 삽입" }));
    expect(commit).toHaveBeenCalledTimes(1);
    const flatCommitted = commit.mock.calls[0]![0] as El[];
    for (const el of flatCommitted) {
      if (el.type === "image") expect(el.aiProvenance).toBeUndefined();
    }

    fireEvent.click(screen.getByRole("button", { name: "종이 깔기" }));
    expect(commit).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "효과 넣기" }));
    expect(commit).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole("button", { name: "말풍선 적용" }));
    expect(commit).toHaveBeenCalledTimes(4);

    fireEvent.click(screen.getByRole("button", { name: "말풍선 병합·분리" }));
    expect(commit).toHaveBeenCalledTimes(5);

    fireEvent.click(screen.getByRole("button", { name: "말풍선 수정 → 대본 역반영" }));
    expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("원본 대본에 역반영"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "방울 효과음 삽입" }));
    expect(commit).toHaveBeenCalledTimes(6);

    fireEvent.click(screen.getByRole("button", { name: "전 컷 컷선 반영" }));
    expect(commit).toHaveBeenCalledTimes(7);

    fireEvent.click(screen.getByRole("button", { name: "스크롤 리듬 자동 조율" }));
    expect(commit).toHaveBeenCalledTimes(8);
  });

  it("전역 자막 SRT, 홍보 클린 판, 2×2 시트, 세로 스트립, 듀얼 PSD, 로컬 링크 QR을 실행한다", () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:export-artifact");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="mannequin" onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole("button", { name: "전역 자막 SRT 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "홍보숏폼 무말풍선 클린 판" }));
      expect(commit).toHaveBeenCalledTimes(1);
      const cleanEls = commit.mock.calls[0]![0] as El[];
      expect(cleanEls.filter((e) => e.type === "bubble").length).toBe(0);

      fireEvent.change(screen.getByLabelText("출고 플랫폼 규격"), { target: { value: "kakao-webtoon" } });
      fireEvent.change(screen.getByLabelText("PSD 저장 방식"), { target: { value: "merged-line-and-color" } });
      fireEvent.click(screen.getByRole("button", { name: "현재 컷 2×2 배치 미리보기 PNG" }));
      fireEvent.click(screen.getByRole("button", { name: "현재 컷 반복 스트립 PNG" }));
      fireEvent.click(screen.getByRole("button", { name: "듀얼 PSD 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "작업 링크 QR SVG" }));
      expect(clickSpy).toHaveBeenCalledTimes(5);
      const qrImg = screen.getByAltText("작업 링크 QR 카드 미리보기") as HTMLImageElement;
      expect(qrImg.src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("링크 QR은 location 쿼리·해시를 제거하고 실제 프로젝트 제목을 쓰며 134바이트 초과 시 오류를 표시한다", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const origHref = window.location.href;
    URL.createObjectURL = vi.fn(() => "blob:qr-test");
    URL.revokeObjectURL = vi.fn();

    try {
      window.history.replaceState({}, "", "/studio/cut-1?token=secret-token#frag-secret");
      const { rerender } = render(
        <StudioCutProductionDialog
          model={{ ...makeModel(vi.fn()), projectTitle: "달빛 연대기" }}
          initialTab="mannequin"
          onClose={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "작업 링크 QR SVG" }));
      const qrImg = screen.getByAltText("작업 링크 QR 카드 미리보기") as HTMLImageElement;
      const decodedSvg = decodeURIComponent(qrImg.src.replace("data:image/svg+xml;charset=utf-8,", ""));
      expect(decodedSvg).toContain("달빛 연대기");
      expect(decodedSvg).not.toContain("현대 로맨스판타지");
      expect(decodedSvg).not.toContain("secret-token");
      expect(decodedSvg).not.toContain("frag-secret");
      expect(decodedSvg).toContain("기존 권한");
      expect(decodedSvg).toContain("권한 부여 아님");
      expect(decodedSvg).not.toContain("편집 가능");

      window.history.replaceState({}, "", `/studio/${"p".repeat(140)}?secret=1`);
      rerender(
        <StudioCutProductionDialog
          model={{ ...makeModel(vi.fn()), projectTitle: "달빛 연대기" }}
          initialTab="mannequin"
          onClose={vi.fn()}
        />,
      );
      const callsBefore = clickSpy.mock.calls.length;
      fireEvent.click(screen.getByRole("button", { name: "작업 링크 QR SVG" }));
      expect(clickSpy.mock.calls.length).toBe(callsBefore);
      expect(screen.queryByAltText("작업 링크 QR 카드 미리보기")).toBeNull();
      expect(screen.getByRole("alert").textContent).toContain("134바이트");
    } finally {
      window.history.replaceState({}, "", origHref);
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
