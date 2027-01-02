// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SHARED_WORLDVIEW_KIND, SERIAL_PRODUCTION_BOARD_NAMESPACE, SERIAL_PRODUCTION_BOARD_KEY } from "./serial-production-agent-and-qa-engine";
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
  return [{ id: "frame-1", type: "frame", x: 0, y: 0, width: 320, height: 480, bgColor: "#FFFFFF" }];
}

function makeModel(commit = vi.fn()): StudioCutProductionModel {
  return {
    canvasW: 640,
    canvasH: 1080,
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

describe("StudioCutSerialBoardAgentDrawer", () => {
  it("실제 작업 훅에서 소설만 남긴 쇼폼은 기존 검수 단계에 차단을 표시하고 수동 완료를 거부한다", async () => {
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    kvDb.rows.set(boardKey, JSON.stringify({ schemaMarker: 1, episodes: [
      { id: "previous", episodeNumber: 1, titleKo: "기존 회차", trackId: "enterprise-shortform",
        stage: "qa-ready", cutCount: 4, qaScore: 90, updatedAtIso: "2027-01-02T00:00:00Z" },
      { id: "manual", episodeNumber: 2, titleKo: "수동 회차", trackId: "enterprise-shortform",
        stage: "lettering", cutCount: 0, qaScore: 0, qaStatus: "blocked", updatedAtIso: "2027-01-02T00:00:00Z" },
    ] }));
    render(<StudioCutProductionDialog model={makeModel()} initialTab="script" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/대본 · 글콘티 입력/u), { target: { value: "" } });
    fireEvent.click(screen.getByRole("tab", { name: "연재 역자산화 · 3D 재촬영" }));
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    await waitFor(() => expect(screen.getByText(/자동 검수 미확인/u)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("제작 공정 트랙 선택"), { target: { value: "enterprise-shortform" } });
    fireEvent.change(screen.getByLabelText("회차 번호"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "자율 제작 에이전트 일괄 실행 (₩0)" }));
    await waitFor(() => {
      const rows = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes;
      expect(rows.find((row: { id: string }) => row.id === "previous")).toMatchObject({ stage: "qa-ready", qaStatus: "blocked", qaScore: 0, cutCount: 0 });
    });
    expect(screen.getByText(/분석된 컷이 없어요/u)).toBeTruthy();
    expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).not.toContain("검수 완료");
    fireEvent.click(screen.getByRole("button", { name: "2화 수동 회차 다음 단계" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("자동 검수를 먼저 통과"));
    expect(JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "manual").stage).toBe("lettering");
  });

  it("7번 탭 6번 서랍에서 자율 에이전트·stale 감지·회차 보드·납품 시트·세계관 공유를 검증한다", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const downloads = vi.fn((_blob: Blob) => "blob:serial-artifact");
    URL.createObjectURL = downloads;
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
      const dialog = screen.getByRole("dialog");
      expect(dialog.textContent).not.toMatch(/Clip Studio|Procreate|ibisPaint|Photoshop|Tripo|Google Flow|aid-raw|plotr|tooning/iu);

      fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
      fireEvent.change(screen.getByLabelText("제작 공정 트랙 선택"), { target: { value: "animation-animatic" } });

      // 수동 회차 추가(대본·소설 단계) → 다음 단계 이동(콘티 단계)
      fireEvent.click(screen.getByRole("button", { name: "회차 보드에 추가" }));
      await waitFor(() => {
        expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" })).toBeTruthy();
      });
      expect(screen.getByRole("button", { name: "회차 정보 덮어쓰기" })).toBeTruthy();

      const advanceBtn = screen.getByRole<HTMLButtonElement>("button", { name: /1화 .* 다음 단계/u });
      expect(advanceBtn.disabled).toBe(false);
      fireEvent.click(advanceBtn);
      await waitFor(() => {
        expect(screen.getByRole("status").textContent).toContain("제작 단계");
        expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).toContain("콘티");
      });

      // 자율 제작 에이전트 실행 시 기존 '콘티' 단계가 보존되고 5단계 로그가 출력된다.
      fireEvent.click(screen.getByRole("button", { name: "자율 제작 에이전트 일괄 실행 (₩0)" }));
      await waitFor(() => {
        expect(screen.getByText("1. 원고·대본 컷 구조 분석")).toBeTruthy();
      });
      const list = screen.getByRole("list", { name: "저장된 연재 회차 목록" });
      expect(list.textContent).toContain("애니메이션 애니매틱");
      expect(list.textContent).toContain("콘티");

      // 트랙을 변경하면 이전 결과에 stale 배너가 표시되고, 내보내기는 최신 트랙으로 재계산된다.
      fireEvent.change(screen.getByLabelText("제작 공정 트랙 선택"), { target: { value: "enterprise-shortform" } });
      expect(screen.getByText(/입력이 바뀌어 이전 검수 결과예요/u)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "납품 시트 마크다운 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "납품 시트 JSON 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "세계관 JSON 내보내기" }));
      expect(clickSpy).toHaveBeenCalledTimes(3);

      const blobs = downloads.mock.calls.map(([blob]) => blob);
      const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(blob);
      });
      const mdText = await readBlob(blobs[0]!);
      const deliverableJson = await readBlob(blobs[1]!);
      const bibleJson = await readBlob(blobs[2]!);
      expect(mdText).toContain("9:16 쇼폼 구성");
      expect(JSON.parse(deliverableJson)).toMatchObject({ schemaKind: "toonstudio-enterprise-deliverable", trackId: "enterprise-shortform" });
      expect(JSON.parse(bibleJson)).toMatchObject({ bundleKind: SHARED_WORLDVIEW_KIND });

      // 세계관 JSON 가져오기 시 팔레트·시대·규칙 요약 카드가 표시된다.
      const importInput = screen.getByLabelText("세계관 JSON 가져오기") as HTMLInputElement;
      const sampleBundle = JSON.stringify({
        bundleKind: SHARED_WORLDVIEW_KIND,
        exportedAtIso: "2027-01-02T00:00:00.000Z",
        titleKo: "공유 궁궐 바이블",
        inferredEraKo: "조선·사극",
        soundtrackCueKo: "저음 드론",
        stylePaletteHexes: ["#1F4435"],
        characters: [{ nameKo: "서연", speechStyleKo: "반말", dominantToneKo: "경계", traitTags: ["추진력"] }],
        worldRules: [{ category: "복선", labelKo: "보름달 봉인", noteKo: "보름달에 열림" }],
        worldContextText: "서연: \"이 봉인은 열리지 않아.\"",
      });
      const file = new File([sampleBundle], "worldview.json", { type: "application/json" });
      fireEvent.change(importInput, { target: { files: [file] } });
      await waitFor(() => {
        expect(screen.getByLabelText("불러온 세계관 바이블 요약").textContent).toContain("공유 궁궐 바이블");
      });

      // 회차 삭제 확인
      fireEvent.click(screen.getByRole("button", { name: /1화 .* 삭제/u }));
      await waitFor(() => {
        expect(screen.getByText(/아직 등록된 연재 회차가 없어요/u)).toBeTruthy();
      });
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
