// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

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
    { id: "frame-1", type: "frame", x: 0, y: 0, width: 320, height: 420, bgColor: "#F6F0E6" },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "speech",
      text: "전하, 궁궐의 옥새를 찾았사옵니다!",
      x: 24,
      y: 28,
      width: 220,
      height: 70,
      fill: "#FFFFFF",
      textFill: "#111111",
      rotation: 0,
      tail: "left",
    },
  ];
}

function makeModel(commit = vi.fn()): StudioCutProductionModel {
  return {
    canvasW: 640,
    canvasH: 1000,
    elements: makeElements(),
    selected: null,
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    commit,
    captureStudioMutationTicket: vi.fn(() => ({ version: 1 }) as never),
    canApplyStudioMutation: vi.fn(() => true),
  };
}

beforeEach(() => {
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

describe("StudioCutProductionWorldviewTab", () => {
  it("성장·노화, 계절·시간대, 시대/화풍 변환, 3D→2D 평면화 및 작품 위키 내려받기를 수행한다", async () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:worldview");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="worldview" onClose={vi.fn()} />);

      const dialog = screen.getByRole("dialog");
      expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw/iu);

      fireEvent.click(screen.getByRole("button", { name: "5단계 성장 스트립 보기" }));
      expect(screen.getByAltText("5단계 성장 타임라인 미리보기")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "연령 레이어 삽입" }));
      expect(commit).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "계절·시간대 배경 삽입" }));
      expect(commit).toHaveBeenCalledTimes(2);

      // 5단계 컷 작화 후 시대·화풍 일괄 변환 활성화 확인
      fireEvent.click(screen.getByRole("tab", { name: "5단계 컷 작화" }));
      fireEvent.click(screen.getByRole("button", { name: "5단계 컷 작화 실행" }));
      await screen.findByAltText("채색 완료 미리보기");

      fireEvent.click(screen.getByRole("tab", { name: "세계관 · 변주 · 3D→2D" }));
      fireEvent.click(screen.getByRole("button", { name: "현재 컷에 시대 변환 적용" }));
      fireEvent.click(screen.getByRole("button", { name: "화풍 일괄 변환" }));

      // 샘플 컷 불러온 뒤 3D→2D 평면화 및 4층 컷 삽입
      fireEvent.click(screen.getByRole("tab", { name: "연재 역자산화 · 3D 재촬영" }));
      fireEvent.click(screen.getByRole("button", { name: "샘플 컷 불러오기" }));
      await screen.findByRole("button", { name: "작품 화풍 DNA 잠금 적용" });

      fireEvent.click(screen.getByRole("tab", { name: "세계관 · 변주 · 3D→2D" }));
      fireEvent.click(screen.getByRole("button", { name: "3D→2D 평면화 실행" }));
      expect(await screen.findByAltText("3D 2D 평면화 미리보기")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "4층 컷에 삽입" }));
      expect(commit).toHaveBeenCalledTimes(3);

      fireEvent.click(screen.getByRole("button", { name: "작품 위키 마크다운 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "9:16 숏폼·분기 씨앗 내려받기" }));
      expect(clickSpy).toHaveBeenCalledTimes(2);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
