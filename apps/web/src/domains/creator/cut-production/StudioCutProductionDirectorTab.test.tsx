// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

const drawerDb = vi.hoisted(() => ({ row: null as string | null, fail: false, openFailed: false, retryCount: 0 }));
vi.mock("../workspace/local-database-runtime", () => ({
  retryFailedStudioLocalDatabaseOpen: async () => {
    drawerDb.retryCount += 1;
    drawerDb.openFailed = false;
    return true;
  },
  acquireStudioLocalDatabase: async () => {
    if (drawerDb.openFailed) throw new Error("cached SQLite open rejection");
    return {
      kvGet: async () => drawerDb.row,
      kvCompareAndSet: async (_namespace: string, _key: string, expected: string | null, next: string | null) => {
        if (drawerDb.fail) throw new Error("SQLite write failed");
        if (drawerDb.row !== expected) return false;
        drawerDb.row = next;
        return true;
      },
    };
  },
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
    { id: "frame-2", type: "frame", x: 0, y: 500, width: 320, height: 420, bgColor: "#FFFFFF" },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "shout",
      text: "지금 막아야 해! 위험해!",
      x: 240,
      y: 20,
      width: 150,
      height: 70,
      fill: "#FFFFFF",
      textFill: "#111111",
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
  drawerDb.row = null;
  drawerDb.fail = false;
  drawerDb.openFailed = false;
  drawerDb.retryCount = 0;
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

describe("StudioCutProductionDirectorTab & AssetDrawer", () => {
  it("서랍 개방 실패 뒤 명시적 다시 읽기가 실패한 DB 세대를 해제한다", async () => {
    drawerDb.openFailed = true;
    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    expect(await screen.findByText(/이 기기의 에셋 서랍을 열지 못했어요/u)).toBeTruthy();
    expect(drawerDb.retryCount).toBe(0);
    const retry = screen.getByRole("button", { name: "서랍 다시 읽기" });
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(retry);
    expect(await screen.findByText(/아직 저장된 항목이 없어요/u)).toBeTruthy();
    expect(drawerDb.retryCount).toBe(1);
    expect(drawerDb.openFailed).toBe(false);
  });
  it("연출·특수효과 탭에서 5컷 구성, 대화 핑퐁, 장르 VFX/효과음 삽입 및 빨간 핀 점검을 수행한다", () => {
    const commit = vi.fn();
    render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="director" onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw/iu);
    expect(screen.getByText(/호흡 \d+점 · 엔딩 훅 \d+점/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "5컷 장면 구성 삽입" }));
    expect(commit).toHaveBeenCalledTimes(1);
    const fiveCutElements = commit.mock.calls[0]![0] as El[];
    expect(fiveCutElements.filter((el) => el.type === "frame").length).toBe(7);

    fireEvent.click(screen.getByRole("button", { name: "180° 대화 핑퐁 삽입" }));
    expect(commit).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "효과 · 반사광 · 효과음 삽입" }));
    expect(commit).toHaveBeenCalledTimes(3);
    const vfxCommitted = commit.mock.calls[2]![0] as El[];
    expect(vfxCommitted.some((el) => el.type === "text" && Boolean(el.sfxPresetId))).toBe(true);
    for (const el of vfxCommitted) {
      if (el.type === "image") expect(el.aiProvenance).toBeUndefined();
    }

    fireEvent.click(screen.getByRole("button", { name: "컷 안으로 맞추기" }));
    expect(commit).toHaveBeenCalledTimes(4);

    // 세로 거터 확대 수정 버튼이 24px로 축소하지 않고 88px 이상으로 넓히는지 확인한다.
    fireEvent.click(screen.getByRole("button", { name: "세로 여백 넓히기" }));
    expect(commit).toHaveBeenCalledTimes(5);
    const expanded = commit.mock.calls[4]![0] as El[];
    const f1 = expanded.find((el) => el.id === "frame-1");
    const f2 = expanded.find((el) => el.id === "frame-2");
    expect(f1?.type === "frame" && f2?.type === "frame" ? f2.y - (f1.y + f1.height) : 0).toBeGreaterThanOrEqual(88);
    expect(f1?.type === "frame" ? f1.points : undefined).toBeUndefined();
  });

  it("연재 역자산화 탭에서 에셋 서랍 저장·적용·삭제, 군중 스탬프, 다국어 보정 및 2.5D 모션 내려받기를 수행한다", async () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:parallax-json");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="serial3d" onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole("button", { name: "샘플 컷 불러오기" }));
      const saveBtn = await screen.findByRole("button", { name: "현재 DNA 서랍에 저장" });
      await screen.findByRole("button", { name: "작품 화풍 DNA 잠금 적용" });
      await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false));
      drawerDb.fail = true;
      fireEvent.click(saveBtn);
      expect(await screen.findByText(/SQLite 저장소 작업을 완료하지 못했어요/u)).toBeTruthy();
      expect(drawerDb.row).toBeNull();
      expect(screen.queryByRole("button", { name: "샘플 연재 컷 적용" })).toBeNull();

      drawerDb.fail = false;
      fireEvent.click(saveBtn);
      await screen.findByRole("button", { name: "샘플 연재 컷 적용" });
      expect(drawerDb.row).toContain("샘플 연재 컷");

      fireEvent.click(screen.getByRole("button", { name: "원근 군중·소품 배치" }));
      expect(commit).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "말풍선 안전 글자 크기 보정" }));
      expect(commit).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByRole("button", { name: "2.5D 모션 JSON 내려받기" }));
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "샘플 연재 컷 삭제" }));
      expect(await screen.findByText(/아직 저장된 항목이 없어요/u)).toBeTruthy();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
