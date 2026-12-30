// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import { globalProSourceError } from "./useStudioCutGlobalProActions";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS } from "./cut-production-types";
import type { StudioCutProductionModel, CutRunOutput } from "./useStudioCutProductionPipeline";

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
  it("외부 참조와 AI 레이어를 무출처 로컬 파생물로 처리하지 않는다", () => {
    const rgba = createCutRgbaBuffer(4, 4);
    const output: CutRunOutput = {
      width: 4, height: 4, usedEngine: "local", usedModelLabel: "local", beforePreviewUrl: "", afterPreviewUrl: "",
      layers: [{ id: "art", name: "art", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba,
        visible: true, opacity: 1, blendMode: "normal", clipBelow: false, source: { isServerAi: false } }],
    };
    expect(globalProSourceError({ output, referenceRgba: null, busy: false })).toBeNull();
    expect(globalProSourceError({ output: null, referenceRgba: null, busy: false })).not.toBeNull();
    expect(globalProSourceError({ output, referenceRgba: rgba, busy: false })).toMatch(/권리와 출처/u);
    expect(globalProSourceError({ output: { ...output, usedEngine: "byok" }, referenceRgba: null, busy: false })).toMatch(/권리와 출처/u);
    expect(globalProSourceError({ output: { ...output, layers: [{ ...output.layers[0]!, source: { isServerAi: true } }] }, referenceRgba: null, busy: false })).toMatch(/권리와 출처/u);
  });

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
    expect((screen.getByRole("button", { name: "2D 퍼펫 변형 삽입 (₩0)" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: "5단계 컷 작화" }));
    fireEvent.click(screen.getByRole("button", { name: "5단계 컷 작화 실행" }));
    fireEvent.click(screen.getByRole("tab", { name: "3D 마네킹 · 보조" }));
    fireEvent.click(screen.getByText(/5\. 프로 작화 도구/u));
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

  it("대본·출고 프로 서랍에서 실제 작화 입력으로 분할과 스냅샷을 만들고 허위 제작 이력을 기록하지 않는다", async () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const downloads = vi.fn((_blob: Blob) => "blob:global-pro-artifact");
    URL.createObjectURL = downloads;
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="script" onClose={vi.fn()} />);

      fireEvent.click(screen.getByText(/4\. 언어별 식자/u));
      fireEvent.change(screen.getByLabelText("고유명사 용어집"), { target: { value: "서연=Seoyeon, 민재=Minjae" } });
      fireEvent.click(screen.getByRole("button", { name: "말풍선 스마트 자동 식자 적용 (₩0)" }));
      expect(commit).toHaveBeenCalledTimes(1);
      const typesetEls = commit.mock.calls[0]![0] as El[];
      const updatedBubble = typesetEls.find((e) => e.id === "bubble-1");
      expect(updatedBubble?.type === "bubble" ? updatedBubble.text : "").toContain("Seoyeon");
      expect(updatedBubble?.type === "bubble" ? updatedBubble.text : "").toContain("Minjae");

      expect((screen.getByRole("button", { name: "영역 마스크·로컬 복원 삽입 (₩0)" }) as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByRole("button", { name: "현재 작화 래스터 스마트 분할 PNG" }) as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByRole("button", { name: "현재 레이어 스냅샷 · JSON" }) as HTMLButtonElement).disabled).toBe(true);
      expect(clickSpy).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("tab", { name: "5단계 컷 작화" }));
      fireEvent.click(screen.getByRole("button", { name: "5단계 컷 작화 실행" }));
      fireEvent.click(screen.getByRole("tab", { name: "대본 · 소재 · 화풍" }));
      fireEvent.click(screen.getByText(/4\. 언어별 식자/u));
      fireEvent.click(screen.getByRole("button", { name: "영역 마스크·로컬 복원 삽입 (₩0)" }));
      fireEvent.click(screen.getByRole("button", { name: "세로 스크롤 아웃페인트 확장 (₩0)" }));
      fireEvent.click(screen.getByRole("button", { name: "실험적 시각 신호 필터 삽입 (₩0)" }));
      expect(commit).toHaveBeenCalledTimes(4);
      expect(screen.getAllByText(/PSNR/u).length).toBeGreaterThanOrEqual(1);

      fireEvent.click(screen.getByRole("button", { name: "현재 작화 래스터 스마트 분할 PNG" }));
      fireEvent.click(screen.getByRole("button", { name: "현재 레이어 스냅샷 · JSON" }));
      const pngs = downloads.mock.calls.map(([blob]) => blob).filter((blob) => blob.type === "image/png");
      expect(pngs).toHaveLength(2);
      expect(pngs.every((blob) => blob.size <= 2048 * 1024)).toBe(true);
      expect(clickSpy.mock.calls.length).toBe(pngs.length + 1);
      const jsonBlob = downloads.mock.calls.map(([blob]) => blob).find((blob) => blob.type.startsWith("application/json"));
      expect(jsonBlob).toBeDefined();
      const json = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(jsonBlob!);
      });
      expect(JSON.parse(json)).toMatchObject({ reportKind: "toonstudio-layer-snapshot", layers: expect.any(Array) });
      expect(json).not.toMatch(/humanEditedRatio|humanStageCount|timestampIso|toonstudio-process-provenance/u);
      expect(screen.getAllByText(/현재 작화 결과 1컷.*말풍선 미합성/u).length).toBeGreaterThan(0);
      expect(screen.getByText(/작업 이력·권리 증빙 아님/u)).toBeTruthy();
      const tlImg = screen.getByAltText("현재 레이어 스냅샷 시트 미리보기") as HTMLImageElement;
      expect(tlImg.src.startsWith("data:image/png;base64,")).toBe(true);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
