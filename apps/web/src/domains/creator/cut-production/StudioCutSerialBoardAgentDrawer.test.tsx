// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SERIAL_ASSET_DRAWER_SQLITE_KEY,
  SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE,
} from "./serial-asset-drawer-store";
import { SHARED_WORLDVIEW_KIND, SERIAL_PRODUCTION_BOARD_NAMESPACE, SERIAL_PRODUCTION_BOARD_KEY } from "./serial-production-agent-and-qa-engine";
import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import type { StudioCutProductionModel } from "./useStudioCutProductionPipeline";

import type { El } from "../studio-element-model";

const kvDb = vi.hoisted(() => ({
  rows: new Map<string, string | null>(),
  deferredGets: new Map<string, () => Promise<string | null>>(),
  getCalls: [] as string[],
}));
vi.mock("../workspace/local-database-runtime", () => ({
  retryFailedStudioLocalDatabaseOpen: async () => true,
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (namespace: string, key: string) => {
      const fullKey = `${namespace}:${key}`;
      kvDb.getCalls.push(fullKey);
      const deferred = kvDb.deferredGets.get(fullKey);
      if (deferred) return deferred();
      return kvDb.rows.get(fullKey) ?? null;
    },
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
  kvDb.deferredGets.clear();
  kvDb.getCalls.length = 0;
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

      // 트랙을 변경하면 이전 결과에 stale 배너가 표시되고, 내보내기는 최신 트랙으로 재계산하되 stale 배너를 유지한다.
      fireEvent.change(screen.getByLabelText("제작 공정 트랙 선택"), { target: { value: "enterprise-shortform" } });
      expect(screen.getByText(/입력이 바뀌어 이전 검수 결과예요/u)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "납품 시트 마크다운 내려받기" }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "납품 시트 JSON 내려받기" }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(2));
      expect(screen.getByText(/입력이 바뀌어 이전 검수 결과예요/u)).toBeTruthy();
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

      // 세계관 JSON 가져오기 시 팔레트·시대·규칙 요약 카드가 표시되고, 동일 제목으로 재내보내면 병합 보존된다.
      const importInput = screen.getByLabelText("세계관 JSON 가져오기") as HTMLInputElement;
      const sampleBundle = JSON.stringify({
        bundleKind: SHARED_WORLDVIEW_KIND,
        exportedAtIso: "2027-01-02T00:00:00.000Z",
        titleKo: "공유 궁궐 바이블",
        inferredEraKo: "조선·사극",
        soundtrackCueKo: "저음 드론",
        stylePaletteHexes: ["#1F4435"],
        characters: [
          { nameKo: "서연", speechStyleKo: "반말", dominantToneKo: "경계", traitTags: ["추진력"] },
          { nameKo: "도현", speechStyleKo: "존댓말", dominantToneKo: "차분", traitTags: ["분석형"] },
        ],
        worldRules: [
          { category: "복선", labelKo: "보름달 봉인", noteKo: "보름달에 열림" },
          { category: "장소", labelKo: "금서고", noteKo: "밤에만 출입 가능" },
        ],
        worldContextText: "서연: \"이 봉인은 열리지 않아.\"",
      });
      const file = new File([sampleBundle], "worldview.json", { type: "application/json" });
      fireEvent.change(importInput, { target: { files: [file] } });
      await waitFor(() => {
        expect(screen.getByLabelText("불러온 세계관 바이블 요약").textContent).toContain("공유 궁궐 바이블");
      });

      fireEvent.click(screen.getByRole("button", { name: "세계관 JSON 내보내기" }));
      const reexported = JSON.parse(await readBlob(downloads.mock.calls[3]![0]!)) as {
        inferredEraKo: string;
        soundtrackCueKo: string;
        stylePaletteHexes: string[];
        characters: Array<{ nameKo: string }>;
        worldRules: Array<{ labelKo: string }>;
      };
      expect(reexported.inferredEraKo).toBe("조선·사극");
      expect(reexported.soundtrackCueKo).toBe("저음 드론");
      expect(reexported.stylePaletteHexes).toContain("#1F4435");
      expect(reexported.characters.map((c) => c.nameKo)).toEqual(expect.arrayContaining(["서연", "도현"]));
      expect(reexported.worldRules.map((r) => r.labelKo)).toEqual(expect.arrayContaining(["보름달 봉인", "금서고"]));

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

  it("늦은 마운트 로드가 사용자 입력을 덮어쓰지 않고, 회차 번호 빈 값 편집·불러오기·마감일 삭제를 동작시킨다", async () => {
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    const drawerKey = `${SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE}:${SERIAL_ASSET_DRAWER_SQLITE_KEY}`;
    kvDb.rows.set(drawerKey, JSON.stringify({
      schemaVersion: 1,
      entries: [{
        id: "asset-1",
        labelKo: "기준 화풍",
        savedAtIso: "2027-01-02T00:00:00.000Z",
        paletteHexes: ["#1F4435"],
        lineWeightPx: 2,
        lineColorHex: "#1E1C24",
        celShadingScore: 70,
        contrastRatio: 4.8,
        horizonYRatio: 0.56,
        directingPromptHint: "선명한 외곽선",
        angleLabelsKo: ["정면"],
      }],
    }));

    let resolveBoardLoad: ((value: string | null) => void) | undefined;
    kvDb.deferredGets.set(boardKey, () => new Promise<string | null>((resolve) => {
      resolveBoardLoad = resolve;
    }));
    const boardPayload = JSON.stringify({
      schemaMarker: 1,
      episodes: [{
        id: "ep-7",
        episodeNumber: 7,
        titleKo: "일곱 번째 봉인",
        trackId: "drama-storyboard",
        stage: "storyboard",
        dueDateIso: "2027-05-20",
        cutCount: 4,
        assignedRoleKo: "연출 팀장",
        linkedAssetCount: 1,
        qaScore: 88,
        qaStatus: "ready",
        notesKo: "",
        updatedAtIso: "2027-01-02T00:00:00.000Z",
      }],
    });
    kvDb.rows.set(boardKey, boardPayload);

    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));

    const epInput = screen.getByLabelText<HTMLInputElement>("회차 번호");
    const titleInput = screen.getByLabelText<HTMLInputElement>("회차 제목");

    // 편집 중 빈 값으로 지워도 즉시 1로 리셋되지 않고 onBlur에서 클램핑된다.
    fireEvent.change(epInput, { target: { value: "" } });
    expect(epInput.value).toBe("");
    fireEvent.blur(epInput);
    expect(epInput.value).toBe("1");

    fireEvent.change(epInput, { target: { value: "99999" } });
    expect(epInput.value).toBe("99999");
    fireEvent.blur(epInput);
    expect(epInput.value).toBe("9999");

    // 사용자가 제목과 회차 번호를 수정한 뒤 늦은 마운트 로드가 도착해도 덮어쓰지 않는다.
    fireEvent.change(epInput, { target: { value: "3" } });
    fireEvent.change(titleInput, { target: { value: "내가 쓰던 제목" } });
    resolveBoardLoad?.(boardPayload);
    kvDb.deferredGets.delete(boardKey);

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).toContain("일곱 번째 봉인");
    });
    expect(epInput.value).toBe("3");
    expect(titleInput.value).toBe("내가 쓰던 제목");

    // 리스트 행 '불러오기' 클릭 시 트랙·회차번호·제목·마감일·담당이 폼으로 채워지고 '기존 회차 불러오기'도 노출된다.
    fireEvent.click(screen.getByRole("button", { name: "7화 일곱 번째 봉인 불러오기" }));
    expect(epInput.value).toBe("7");
    expect(titleInput.value).toBe("일곱 번째 봉인");
    expect(screen.getByLabelText<HTMLInputElement>("회차 마감일").value).toBe("2027-05-20");
    expect(screen.getByLabelText<HTMLInputElement>("담당 역할").value).toBe("연출 팀장");
    expect(screen.getByLabelText<HTMLSelectElement>("제작 공정 트랙 선택").value).toBe("drama-storyboard");
    expect(screen.getByRole("button", { name: "기존 회차 불러오기" })).toBeTruthy();

    // 마감일을 비우고 저장하면 기존 마감일이 삭제된다.
    fireEvent.change(screen.getByLabelText("회차 마감일"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "회차 정보 덮어쓰기" }));
    await waitFor(() => {
      const saved = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes[0];
      expect(saved.dueDateIso).toBe("");
      expect(saved.linkedAssetCount).toBe(1);
    });
  });

  it("director.drawerEntries가 비어 있을 때 resolveAssetDrawerCount가 에셋 서랍을 1회 폴백 조회한다", async () => {
    const drawerKey = `${SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE}:${SERIAL_ASSET_DRAWER_SQLITE_KEY}`;
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    kvDb.rows.set(drawerKey, JSON.stringify({
      schemaVersion: 1,
      entries: [{
        id: "asset-fallback",
        labelKo: "폴백 에셋",
        savedAtIso: "2027-01-02T00:00:00.000Z",
        paletteHexes: ["#112233"],
        lineWeightPx: 2,
        lineColorHex: "#1E1C24",
        celShadingScore: 70,
        contrastRatio: 4.5,
        horizonYRatio: 0.5,
        directingPromptHint: "테스트",
        angleLabelsKo: ["정면"],
      }],
    }));
    // 첫 번째 호출(director mount effect)은 빈 결과처럼 보이게 지연시키고,
    // 에이전트 실행 시점 폴백 조회는 실제 1건을 반환하도록 구성한다.
    let callIdx = 0;
    kvDb.deferredGets.set(drawerKey, async () => {
      callIdx += 1;
      if (callIdx === 1) return null;
      return kvDb.rows.get(drawerKey) ?? null;
    });

    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    await waitFor(() => expect(callIdx).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "자율 제작 에이전트 일괄 실행 (₩0)" }));
    await waitFor(() => {
      const saved = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes;
      expect(saved?.[0]?.linkedAssetCount).toBe(1);
    });
    expect(callIdx).toBe(2);
    // 방금 실행한 직후에는 폴백 개수와 스냅샷 키가 일치해 stale 배너가 뜨지 않아야 한다.
    expect(screen.queryByText(/입력이 바뀌어 이전 검수 결과예요/u)).toBeNull();
    // 재실행 시 이미 조회한 폴백 캐시를 재사용해 추가 조회하지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "자율 제작 에이전트 일괄 실행 (₩0)" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("자율 에이전트 5단계 완료");
    });
    expect(callIdx).toBe(2);
  });

  it("회차를 불러오지 않고 빈 마감일 상태로 에이전트 실행 또는 덮어쓰기를 해도 기존 마감일이 유지된다", async () => {
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    kvDb.rows.set(boardKey, JSON.stringify({
      schemaMarker: 1,
      episodes: [
        {
          id: "ep-1",
          episodeNumber: 1,
          titleKo: "보존 대상 1화",
          trackId: "webtoon-serial",
          stage: "storyboard",
          dueDateIso: "2027-06-15",
          cutCount: 4,
          assignedRoleKo: "총괄 PD",
          linkedAssetCount: 0,
          qaScore: 80,
          qaStatus: "ready",
          notesKo: "",
          updatedAtIso: "2027-01-02T00:00:00.000Z",
        },
        {
          id: "ep-2",
          episodeNumber: 2,
          titleKo: "보존 대상 2화",
          trackId: "webtoon-serial",
          stage: "storyboard",
          dueDateIso: "2027-07-20",
          cutCount: 4,
          assignedRoleKo: "총괄 PD",
          linkedAssetCount: 0,
          qaScore: 80,
          qaStatus: "ready",
          notesKo: "",
          updatedAtIso: "2027-01-02T00:00:00.000Z",
        },
      ],
    }));

    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    await waitFor(() => {
      expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).toContain("보존 대상 1화");
    });

    const epInput = screen.getByLabelText<HTMLInputElement>("회차 번호");
    const dueInput = screen.getByLabelText<HTMLInputElement>("회차 마감일");

    // 1화를 불러오지 않고 회차 번호만 맞춰 덮어쓰기 → 기존 마감일 보존
    fireEvent.change(epInput, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "회차 정보 덮어쓰기" }));
    await waitFor(() => {
      const ep1 = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "ep-1");
      expect(ep1.titleKo).toBe("3화 초안");
      expect(ep1.dueDateIso).toBe("2027-06-15");
    });

    // 자율 에이전트 실행 시에도 기존 마감일 보존
    fireEvent.click(screen.getByRole("button", { name: "자율 제작 에이전트 일괄 실행 (₩0)" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("자율 에이전트 5단계 완료");
    });
    const ep1AfterAgent = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "ep-1");
    expect(ep1AfterAgent.dueDateIso).toBe("2027-06-15");

    // 1화 마감일을 입력했다가 비운 뒤 2화로 이동하면 touched 상태가 초기화되어 2화 마감일이 보존된다.
    fireEvent.change(dueInput, { target: { value: "2027-08-01" } });
    fireEvent.change(dueInput, { target: { value: "" } });
    fireEvent.change(epInput, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "회차 정보 덮어쓰기" }));
    await waitFor(() => {
      const ep2 = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "ep-2");
      expect(ep2.titleKo).toBe("3화 초안");
      expect(ep2.dueDateIso).toBe("2027-07-20");
    });

    // 2화를 명시적으로 불러온 뒤 마감일을 비워 덮어쓰면 마감일이 실제로 삭제된다.
    fireEvent.click(screen.getByRole("button", { name: /2화 .* 불러오기/u }));
    fireEvent.change(dueInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "회차 정보 덮어쓰기" }));
    await waitFor(() => {
      const ep2Cleared = JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "ep-2");
      expect(ep2Cleared.dueDateIso).toBe("");
    });
  });

  it.each([
    { axis: "회차 번호", other: "2", original: "1", action: "회차 정보 덮어쓰기" },
    { axis: "제작 공정 트랙 선택", other: "enterprise-shortform", original: "webtoon-serial", action: "자율 제작 에이전트 일괄 실행 (₩0)" },
  ])("$axis 변경 후 복귀한 회차의 마감일은 $action 에서 보존된다", async ({ axis, other, original, action }) => {
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    const readEpisode = () => JSON.parse(kvDb.rows.get(boardKey) ?? "{}").episodes.find((row: { id: string }) => row.id === "ep-original");
    kvDb.rows.set(boardKey, JSON.stringify({
      schemaMarker: 1,
      episodes: [{
        id: "ep-original", episodeNumber: 1, titleKo: "보존 대상",
        trackId: "webtoon-serial", stage: "storyboard", dueDateIso: "2027-06-15",
        cutCount: 4, assignedRoleKo: "총괄 PD", linkedAssetCount: 0,
        qaScore: 80, qaStatus: "ready", notesKo: "", updatedAtIso: "2027-01-02T00:00:00.000Z",
      }],
    }));
    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    fireEvent.click(await screen.findByRole("button", { name: /1화 .* 불러오기/u }));
    const due = screen.getByLabelText<HTMLInputElement>("회차 마감일");
    expect(due.value).toBe("2027-06-15");
    // 아직 저장하지 않은 삭제 의도는 폼이 다른 회차로 이동하면서 해제된다.
    fireEvent.change(due, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(axis), { target: { value: other } });
    fireEvent.change(screen.getByLabelText(axis), { target: { value: original } });
    fireEvent.change(screen.getByLabelText("회차 제목"), { target: { value: "복귀 후 수정" } });
    fireEvent.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(readEpisode().titleKo).toBe("복귀 후 수정"));
    expect(readEpisode().dueDateIso).toBe("2027-06-15");

    // 실제 데이터를 다시 불러와 이동 없이 명시적으로 비우면 삭제할 수 있다.
    await waitFor(() => expect(screen.getByRole("button", { name: action }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /1화 .* 불러오기/u }));
    expect(due.value).toBe("2027-06-15");
    fireEvent.change(due, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(readEpisode().dueDateIso).toBe(""));
  });

  it("납품 시트 JSON·마크다운 내보내기 시 director.drawerEntries가 비어 있어도 에셋 서랍 폴백 개수를 반영한다", async () => {
    const drawerKey = `${SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE}:${SERIAL_ASSET_DRAWER_SQLITE_KEY}`;
    kvDb.rows.set(drawerKey, JSON.stringify({
      schemaVersion: 1,
      entries: [{
        id: "asset-export-fallback",
        labelKo: "내보내기 폴백 에셋",
        savedAtIso: "2027-01-02T00:00:00.000Z",
        paletteHexes: ["#224466"],
        lineWeightPx: 2,
        lineColorHex: "#1E1C24",
        celShadingScore: 72,
        contrastRatio: 4.8,
        horizonYRatio: 0.5,
        directingPromptHint: "테스트",
        angleLabelsKo: ["정면"],
      }],
    }));
    // mount 조회는 빈 결과처럼 반환하고, 내보내기 폴백 조회에서 1건을 반환한다.
    let callIdx = 0;
    kvDb.deferredGets.set(drawerKey, async () => {
      callIdx += 1;
      if (callIdx === 1) return null;
      return kvDb.rows.get(drawerKey) ?? null;
    });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const downloads = vi.fn((_blob: Blob) => "blob:export-fallback");
    URL.createObjectURL = downloads;
    URL.revokeObjectURL = vi.fn();

    const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });

    try {
      render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
      fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
      await waitFor(() => expect(callIdx).toBe(1));

      fireEvent.click(screen.getByRole("button", { name: "납품 시트 JSON 내려받기" }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "납품 시트 마크다운 내려받기" }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(2));

      expect(callIdx).toBe(2);
      const exportedJson = JSON.parse(await readBlob(downloads.mock.calls[0]![0]!)) as { linkedAssetCount: number };
      const exportedMd = await readBlob(downloads.mock.calls[1]![0]!);
      expect(exportedJson.linkedAssetCount).toBe(1);
      expect(exportedMd).toContain("연결 에셋: 1건");
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("회차 번호를 비우거나 범위 밖 값을 입력한 직후 늦은 보드 로드가 도착해도 제목과 회차 번호를 덮어쓰지 않는다", async () => {
    const boardKey = `${SERIAL_PRODUCTION_BOARD_NAMESPACE}:${SERIAL_PRODUCTION_BOARD_KEY}`;
    const deferredResolvers: Array<(value: string | null) => void> = [];
    kvDb.deferredGets.set(boardKey, () => new Promise<string | null>((resolve) => {
      deferredResolvers.push(resolve);
    }));
    const boardPayload = JSON.stringify({
      schemaMarker: 1,
      episodes: [{
        id: "ep-7",
        episodeNumber: 7,
        titleKo: "늦게 도착한 7화",
        trackId: "webtoon-serial",
        stage: "storyboard",
        dueDateIso: "2027-05-20",
        cutCount: 4,
        assignedRoleKo: "총괄 PD",
        linkedAssetCount: 0,
        qaScore: 85,
        qaStatus: "ready",
        notesKo: "",
        updatedAtIso: "2027-01-02T00:00:00.000Z",
      }],
    });
    kvDb.rows.set(boardKey, boardPayload);

    // 케이스 1: 빈 값으로 지운 상태에서 늦은 보드 로드 도착
    const firstRender = render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    const epInput1 = screen.getByLabelText<HTMLInputElement>("회차 번호");
    const titleInput1 = screen.getByLabelText<HTMLInputElement>("회차 제목");

    fireEvent.change(epInput1, { target: { value: "" } });
    expect(epInput1.value).toBe("");
    await waitFor(() => expect(deferredResolvers).toHaveLength(1));
    deferredResolvers[0]?.(boardPayload);

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).toContain("늦게 도착한 7화");
    });
    expect(epInput1.value).toBe("");
    expect(titleInput1.value).toBe("1화 초안");
    firstRender.unmount();

    // 케이스 2: 범위 밖 값 입력 상태에서 늦은 보드 로드 도착
    render(<StudioCutProductionDialog model={makeModel()} initialTab="serial3d" onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(/6\. 연재 회차 관리/u));
    const epInput2 = screen.getByLabelText<HTMLInputElement>("회차 번호");
    const titleInput2 = screen.getByLabelText<HTMLInputElement>("회차 제목");

    fireEvent.change(epInput2, { target: { value: "99999" } });
    expect(epInput2.value).toBe("99999");
    await waitFor(() => expect(deferredResolvers).toHaveLength(2));
    deferredResolvers[1]?.(boardPayload);

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "저장된 연재 회차 목록" }).textContent).toContain("늦게 도착한 7화");
    });
    expect(epInput2.value).toBe("99999");
    expect(titleInput2.value).toBe("1화 초안");
  });
});
