// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import { serializeConsistencyAssetsArchive } from "./cut-script-consistency-workbench-engine";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

const kvDb = vi.hoisted(() => ({ rows: new Map<string, string | null>(), failWrite: false }));
vi.mock("../workspace/local-database-runtime", () => ({
  retryFailedStudioLocalDatabaseOpen: async () => true,
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (namespace: string, key: string) => kvDb.rows.get(`${namespace}:${key}`) ?? null,
    kvCompareAndSet: async (namespace: string, key: string, expected: string | null, next: string | null) => {
      if (kvDb.failWrite) throw new Error("SQLite write blocked");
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
    { id: "frame-2", type: "frame", x: 0, y: 560, width: 320, height: 480, bgColor: "#FFFFFF" },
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
  kvDb.failWrite = false;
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

describe("StudioCutProductionScriptStyleTab", () => {
  it("7포맷 대본 작성·1:1 매핑, 3분류 소재 2단계 ✕ 삭제, 5구도 10장 페어 시트, 빈 컷 초안 배치를 실행한다", async () => {
    const commit = vi.fn();
    render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="script" onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/Tripo|Google Flow|aid-raw|plotr|tooning/iu);

    fireEvent.change(screen.getByLabelText("제작 포맷 선택"), { target: { value: "short-drama" } });
    fireEvent.click(screen.getByRole("button", { name: "태그로 대본 초안 작성" }));
    expect(screen.getByRole("status").textContent).toContain("숏드라마");

    fireEvent.click(screen.getByRole("button", { name: "방향대로 고쳐 쓰기" }));
    expect(screen.getByRole("status").textContent).toContain("냉소");

    fireEvent.click(screen.getByRole("button", { name: "대본 1:1 그대로 넣기 (₩0)" }));
    expect(screen.getByRole("status").textContent).toContain("1:1 매핑");

    const empty = screen.getAllByRole("button", { name: /슬롯 삭제/u })[0]!;
    const name = empty.getAttribute("aria-label")!.replace(" 슬롯 삭제", "");
    const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4KsAAAAASUVORK5CYII=";
    const archive = serializeConsistencyAssetsArchive([{ id: "from-file", category: "character", name, descriptionKo: "실제 파일 소재", imageDataUrl, referencedCutIds: [] }]);
    const file = new File([archive], "other-project.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => archive });
    fireEvent.change(screen.getByLabelText("타 작품 소재 JSON 가져오기"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("선택한 소재 파일 이름 매칭: 1칸 채움"));
    expect((screen.getByAltText(`${name} 소재`) as HTMLImageElement).src).toBe(imageDataUrl);

    // 2단계 ✕: 채워진 슬롯은 이미지 먼저 비우고, 다시 누르면 슬롯 삭제
    const clearButtons = screen.getAllByRole("button", { name: /이미지 비우기/u });
    expect(clearButtons.length).toBeGreaterThan(0);
    fireEvent.click(clearButtons[0]!);
    expect(screen.getByRole("status").textContent).toContain("이미지만 비우고");
    const deleteButtons = screen.getAllByRole("button", { name: /슬롯 삭제/u });
    fireEvent.click(deleteButtons[0]!);
    expect(screen.getByRole("status").textContent).toContain("슬롯을 삭제");

    fireEvent.click(screen.getByRole("button", { name: "5구도 10장 페어 시트 생성" }));
    const sheetImg = screen.getByAltText("5구도 선화 및 무선화 채색 10장 페어 시트") as HTMLImageElement;
    expect(sheetImg.src.startsWith("data:image/png;base64,")).toBe(true);
    expect(sheetImg.className).toContain("bg-[#FAF8F3]");

    fireEvent.click(screen.getByRole("button", { name: /빈 컷 마네킹 초안 배치/u }));
    expect(commit).toHaveBeenCalledTimes(1);
    const committed = commit.mock.calls[0]![0] as El[];
    const addedImages = committed.filter((e) => e.type === "image");
    expect(addedImages.length).toBeGreaterThanOrEqual(8);
    for (const img of addedImages) {
      if (img.type === "image") expect(img.aiProvenance).toBeUndefined();
    }
  });

  it("다인물 A·B 핀 마킹 분리 채색, SQLite 커스텀 화풍 저장·교체·삭제 및 바이블 JSON 다운로드를 실행한다", async () => {
    const commit = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:bible-json");
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel(commit)} initialTab="script" onClose={vi.fn()} />);

      fireEvent.change(screen.getByLabelText("채색 층 분리 모드"), { target: { value: "base-shadow-2step" } });
      fireEvent.click(screen.getByRole("button", { name: "인물 A·B 예시 핀 분리 채색 (₩0)" }));
      expect(screen.getByRole("status").textContent).toContain("base-shadow-2step");

      fireEvent.click(screen.getByRole("button", { name: "화풍 학습·저장" }));
      await screen.findByText("내 연재 기본 화풍");
      expect(kvDb.rows.get("studio-custom-art-style-library:preset-entries")).toContain("내 연재 기본 화풍");

      fireEvent.click(screen.getByRole("button", { name: "구도 유지 교체" }));
      expect(screen.getByRole("status").textContent).toContain("화풍만 교체했어요");

      fireEvent.click(screen.getByRole("button", { name: "전 컷 화풍 동기화" }));
      expect(commit).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "작품 바이블 JSON" }));
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status").textContent).toContain("휴대형 작품 바이블 검증·저장 완료");

      fireEvent.click(screen.getByRole("button", { name: "삭제" }));
      await waitFor(() => expect(screen.queryByText("내 연재 기본 화풍")).toBeNull());
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
