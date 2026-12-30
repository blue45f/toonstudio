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
    {
      id: "bubble-1",
      type: "bubble",
      variant: "speech",
      text: "서연과 민재가 비 오는 옥상에서 잃어버린 서약서를 두고 오래된 약속을 다시 확인한다.",
      x: 40,
      y: 40,
      width: 140,
      height: 76,
      fill: "#FFFFFF",
      textFill: "#111111",
      fontSize: 20,
      rotation: 0,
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

describe("StudioCutGlobalProDrawers", () => {
  it("마네킹 프로 서랍에서 2인 3D 상호작용·퍼펫 변형·틈새 채우기·LT 스크린톤을 실행하고 로컬 출처만 기록한다", () => {
    const commit = vi.fn();
    render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="mannequin" onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/Clip Studio|Procreate|ibisPaint|Photoshop|Dashtoon|Anifusion|LlamaGen|MagicPoser|DesignDoll|Snaptoon|Blender|Krita|ComfyUI|Mantra|Croppy|Glaze|Nightshade/iu);

    fireEvent.click(screen.getByText(/5\. 프로 작화 도구/u));
    fireEvent.change(screen.getByLabelText("2인 상호작용 프리셋"), { target: { value: "embrace" } });
    fireEvent.click(screen.getByRole("button", { name: "2인 구도·상호 그림자 미리보기 (₩0)" }));
    const duoImg = screen.getByAltText("2인 3D 상호작용 및 상호 그림자 미리보기") as HTMLImageElement;
    expect(duoImg.src.startsWith("data:image/png;base64,")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "2인 3D → 2D 레이어 삽입" }));
    fireEvent.change(screen.getByLabelText("퍼펫 동작 프리셋"), { target: { value: "raise-arm" } });
    fireEvent.click(screen.getByRole("button", { name: "2D 퍼펫 변형 삽입 (₩0)" }));
    fireEvent.click(screen.getByRole("button", { name: "참조 선화 틈새 채우기 삽입 (₩0)" }));
    fireEvent.change(screen.getByLabelText("스크린톤 패턴"), { target: { value: "crosshatch" } });
    fireEvent.click(screen.getByRole("button", { name: /LT 선화·스크린톤 3층 삽입/u }));

    expect(commit).toHaveBeenCalledTimes(4);
    for (const call of commit.mock.calls) {
      for (const el of call[0] as El[]) {
        if (el.type === "image") expect(el.aiProvenance).toBeUndefined();
      }
    }
    const ltImg = screen.getByAltText("LT 스크린톤 명암 미리보기") as HTMLImageElement;
    expect(ltImg.src.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("대본·출고 프로 서랍에서 다국어 자동 식자, 영역 복원·아웃페인트, 스마트 분할, 보호 필터 및 타임랩스 원장을 실행한다", () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:global-pro-artifact");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="script" onClose={vi.fn()} />);

      fireEvent.click(screen.getByText(/4\. 글로벌 로컬화/u));
      fireEvent.click(screen.getByRole("button", { name: "말풍선 스마트 자동 식자 적용 (₩0)" }));
      expect(commit).toHaveBeenCalledTimes(1);
      const typesetEls = commit.mock.calls[0]![0] as El[];
      const updatedBubble = typesetEls.find((e) => e.id === "bubble-1");
      expect(updatedBubble?.type === "bubble" ? updatedBubble.text : "").toContain("Seoyeon");
      expect(updatedBubble?.type === "bubble" ? updatedBubble.text : "").toContain("Minjae");

      fireEvent.click(screen.getByRole("button", { name: "영역 마스크·로컬 복원 삽입 (₩0)" }));
      fireEvent.click(screen.getByRole("button", { name: "세로 스크롤 아웃페인트 확장 (₩0)" }));
      fireEvent.click(screen.getByRole("button", { name: "무단 수집 방지 보호 필터 삽입 (₩0)" }));
      expect(commit).toHaveBeenCalledTimes(4);
      expect(screen.getAllByText(/PSNR/u).length).toBeGreaterThanOrEqual(1);

      fireEvent.click(screen.getByRole("button", { name: "말풍선 회피 스마트 분할 PNG" }));
      fireEvent.click(screen.getByRole("button", { name: "공정 시트 미리보기 · 출처 원장 JSON" }));
      expect(clickSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      const tlImg = screen.getByAltText("제작 공정 타임랩스 콘택트 시트 미리보기") as HTMLImageElement;
      expect(tlImg.src.startsWith("data:image/png;base64,")).toBe(true);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
