// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

const mockFreeImageGenerate = vi.fn();
const mockCompleteServerText = vi.fn();

vi.mock("../workspace/server-ai-client", () => ({
  useStudioServerFreeImageStatus: () => ({
    configured: true,
    model: "@cf/black-forest-labs/flux-1-schnell",
    width: 1024,
    height: 1024,
    userDailyLimit: 20,
  }),
  useStudioServerFreeImageQuota: () => ({ userRemaining: 18, userDailyLimit: 20 }),
  generateStudioServerFreeImage: (...args: unknown[]) => mockFreeImageGenerate(...args),
  completeStudioServerText: (...args: unknown[]) => mockCompleteServerText(...args),
}));

vi.mock("../ai/studio-ai-personal-image-route", () => ({
  useStudioPersonalImageRoute: () => false,
  studioPersonalImageRoutes: () => [],
}));

function makeBaseElements(): El[] {
  return [
    { id: "frame-1", type: "frame", x: 0, y: 0, width: 320, height: 420 },
    { id: "frame-2", type: "frame", x: 0, y: 460, width: 320, height: 420 },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "shout",
      text: "피해!",
      x: 30,
      y: 30,
      width: 130,
      height: 70,
      fill: "#ffffff",
      textFill: "#111111",
      rotation: 0,
    },
  ];
}

function makeModel(commit = vi.fn()): StudioCutProductionModel {
  return {
    canvasW: 640,
    canvasH: 1000,
    elements: makeBaseElements(),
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
  mockFreeImageGenerate.mockReset();
  mockCompleteServerText.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({
      paidOverageBlocked: true,
      tier2CloudPool: {
        pools: [
          { id: "cloudflare", active: true, safeRequestCutoff: 180, usedRequests: 0 },
          { id: "anthropic", active: true, safeRequestCutoff: 360, usedRequests: 0 },
        ],
      },
    }),
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("StudioCutProductionDialog", () => {
  it("Tripo·Google Flow 없이 3대 실행 엔진을 노출하고 무료 클라우드 AI 실패 시 숨은 로컬 폴백을 차단한다", async () => {
    mockFreeImageGenerate.mockResolvedValueOnce({
      ok: false,
      code: "login_required",
      error: "로그인이 필요해요.",
    });
    render(<StudioCutProductionDialog model={makeModel()} onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw/iu);
    await waitFor(() => {
      expect(dialog.textContent).toContain("오늘 180/180회");
    });

    fireEvent.click(screen.getByRole("radio", { name: /무료 클라우드 한도/u }));
    fireEvent.click(screen.getByRole("button", { name: "5단계 컷 작화 실행" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("자동 로컬 대체 없이 중단했어요");
    expect(screen.queryByAltText("채색 완료 미리보기")).toBeNull();
    expect(screen.getByRole("button", { name: "온디바이스 레인으로 전환" })).toBeTruthy();
  });

  it("온디바이스 5단계 작화·전 컷 일괄 삽입·일관성 보정 및 5폴더 PSD 다운로드를 수행한다", async () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:test-psd");
    URL.revokeObjectURL = vi.fn();
    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} onClose={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "5단계 컷 작화 실행" }));

      expect(await screen.findByAltText("채색 완료 미리보기")).toBeTruthy();
      expect(screen.getByText(/화풍 일관성 \d+점/u)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "현재 컷 삽입" }));
      expect(commit).toHaveBeenCalledTimes(1);
      const inserted = commit.mock.calls[0]![0] as El[];
      const bubbleIdx = inserted.findIndex((el) => el.id === "bubble-1");
      expect(bubbleIdx).toBeGreaterThan(0);
      for (let i = 0; i < bubbleIdx; i += 1) {
        const el = inserted[i]!;
        if (el.type === "image") expect(el.aiProvenance).toBeUndefined();
      }

      fireEvent.click(screen.getByRole("button", { name: "전 컷 일괄 삽입" }));
      expect(commit).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByRole("button", { name: "5폴더 PSD 내려받기" }));
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("연재 역자산화 탭에서 DNA 잠금 후 3D GLB 6앵글을 생성해 5단계 작화 탭으로 전달한다", async () => {
    render(<StudioCutProductionDialog model={makeModel()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "연재 역자산화 · 3D 재촬영" }));

    fireEvent.click(screen.getByRole("button", { name: "샘플 컷 불러오기" }));
    const lockBtn = await screen.findByRole("button", { name: "작품 화풍 DNA 잠금 적용" });
    fireEvent.click(lockBtn);
    expect(screen.getByRole("button", { name: "작품 화풍 DNA 잠금됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3D GLB 변환 + 6앵글 재촬영" }));
    const sendBtn = await screen.findByRole("button", { name: "밑그림 + 3D 광원 명암으로 5단계 탭 전송" }, { timeout: 10_000 });
    fireEvent.click(sendBtn);

    expect(await screen.findByText(/화풍 DNA 잠금:/u)).toBeTruthy();
    expect(screen.getByText(/3D 밑그림·광원:/u)).toBeTruthy();
  });
});
