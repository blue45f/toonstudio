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
    { id: "frame-1", type: "frame", x: 0, y: 0, width: 320, height: 420, bgColor: "#FFFFFF" },
    { id: "frame-2", type: "frame", x: 0, y: 480, width: 320, height: 420, bgColor: "#141820" },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "speech",
      text: "정말 고마워요! 목걸이도 잘 챙겼어요.",
      x: 24,
      y: 28,
      width: 210,
      height: 70,
      fill: "#FFFFFF",
      textFill: "#111111",
      rotation: 0,
      tail: "left",
    },
    {
      id: "bubble-2",
      type: "bubble",
      variant: "shout",
      text: "거기 서! 안 돌려줄 거야?",
      x: 24,
      y: 510,
      width: 200,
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
    canvasH: 1200,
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

describe("StudioCutProductionCharacterTab", () => {
  it("표정 오버레이·손 파츠·바람 주름·4면 턴어라운드·VRM/립싱크 JSON 내려받기와 연속성 점검을 수행한다", () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:wave-char");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="character" onClose={vi.fn()} />);

      const dialog = screen.getByRole("dialog");
      expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw/iu);
      expect(screen.getByText("DNA 잠금 대기")).toBeTruthy();
      expect(screen.getByText(/연속성 \d+점/u)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "표정 레이어 삽입" }));
      expect(commit).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "손 파츠 삽입" }));
      expect(commit).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByRole("button", { name: "바람·주름 레이어 삽입" }));
      expect(commit).toHaveBeenCalledTimes(3);

      fireEvent.click(screen.getByRole("button", { name: "4면 턴어라운드 시트 삽입" }));
      expect(commit).toHaveBeenCalledTimes(4);
      const turnaroundInserted = (commit.mock.calls[3]![0] as El[]).find((el) => el.type === "image" && el.id.startsWith("turnaround-"));
      expect(turnaroundInserted?.type === "image" ? turnaroundInserted.height : 0).toBeLessThan(turnaroundInserted?.type === "image" ? turnaroundInserted.width : 1);

      for (const call of commit.mock.calls) {
        const els = call[0] as El[];
        for (const el of els) {
          if (el.type === "image") expect(el.aiProvenance).toBeUndefined();
        }
      }

      fireEvent.click(screen.getByRole("button", { name: "6컷 표정 시트·VRM 파일" }));
      expect(screen.getByAltText("6컷 표정 시트 미리보기")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "립싱크 타임라인 내려받기" }));
      expect(clickSpy).toHaveBeenCalledTimes(2);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
