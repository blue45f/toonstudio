// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCutMotionBookDrawer } from "./StudioCutMotionBookDrawer";
import { StudioCutProductionDialog } from "./StudioCutProductionDialog";
import { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";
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
  ];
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

describe("StudioCutNovelAndMotionBookDrawers", () => {
  it("같은 대본에서 출력을 다시 생성하면 이전 이미지가 내보내지지 않는다", async () => {
    type Args = Parameters<typeof useStudioCutNovelAndMotionBookActions>;
    const studio = { format: "webtoon-scroll", genreKo: "드라마", scriptText: "[컷 1]\n지문: 첫 장면" } as Args[1];
    const worldview = { wikiTitle: "테스트", wikiReport: { worldRules: [], soundtrackCueKo: "" } } as unknown as Args[2];
    const first = "data:image/png;base64,AAAA";
    const second = "data:image/png;base64,BBBB";
    const pipe = (url: string) => ({
      output: { afterPreviewUrl: url },
      setStatusMessage: vi.fn(),
      setErrorMessage: vi.fn(),
    }) as unknown as Args[0];
    const { result, rerender } = renderHook(
      ({ url }) => useStudioCutNovelAndMotionBookActions(pipe(url), studio, worldview),
      { initialProps: { url: first } },
    );
    act(() => result.current.buildMotionBookPreview());
    expect(result.current.bookPackage?.pages[0]?.previewDataUrl).toBe(first);
    rerender({ url: second });
    expect(result.current.bookPackage).toBeNull();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const downloads = vi.fn((_blob: Blob) => "blob:motionbook-artifact");
    URL.createObjectURL = downloads;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      act(() => result.current.downloadMotionBookJson());
      act(() => result.current.downloadMotionBookHtml());
      expect(result.current.bookPackage?.pages[0]?.previewDataUrl).toBe(second);
      const json = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(downloads.mock.calls[0]![0]);
      });
      expect(JSON.parse(json)).toMatchObject({ pages: [{ previewDataUrl: second }, expect.any(Object), expect.any(Object), expect.any(Object)] });
      const html = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(downloads.mock.calls[1]![0]);
      });
      expect(html).toContain(second);
      expect(html).not.toContain(first);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("소설 회차 분할→대본 반영→3갈래 분기 이어붙이기→인터랙티브 모션북 분기 이동 및 HTML/JSON 내보내기를 검증한다", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const downloads = vi.fn((_blob: Blob) => "blob:motionbook-artifact");
    URL.createObjectURL = downloads;
    URL.revokeObjectURL = vi.fn();

    try {
      render(<StudioCutProductionDialog model={makeModel()} initialTab="script" onClose={vi.fn()} />);
      const dialog = screen.getByRole("dialog");
      expect(dialog.textContent).not.toMatch(/Clip Studio|Procreate|ibisPaint|Photoshop|Tripo|Google Flow|aid-raw|plotr|tooning/iu);

      // 1) 소설 회차 웹툰화 & 분기 시나리오 제안
      fireEvent.click(screen.getByText(/5\. 소설 회차 웹툰화/u));
      fireEvent.change(screen.getByLabelText("회당 기준 컷 수"), { target: { value: "4" } });
      fireEvent.click(screen.getByRole("button", { name: "소설 회차별 웹툰화 실행 (₩0)" }));
      const loadButtons = screen.getAllByRole("button", { name: "이 회차 대본에 불러오기" });
      expect(loadButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(loadButtons[0]!);

      fireEvent.click(screen.getByRole("button", { name: "3갈래 분기 시나리오 제안 (₩0)" }));
      const appendButtons = screen.getAllByRole("button", { name: "이 분기 대본에 이어붙이기" });
      expect(appendButtons).toHaveLength(3);
      fireEvent.click(appendButtons[1]!);
      expect(screen.getByRole("status").textContent).toContain("반전·비밀 폭로");

      // 2) 인터랙티브 모션북·그림책 빌더
      fireEvent.click(screen.getByRole("tab", { name: "세계관 · 변주 · 3D→2D" }));
      fireEvent.click(screen.getByText(/5\. 그림책 · 모션북/u));
      fireEvent.click(screen.getByRole("button", { name: "모션북·그림책 미리보기 생성 (₩0)" }));

      // 분기 허브 페이지까지 이동 후 선택지 클릭
      for (let step = 0; step < 15; step += 1) {
        if (screen.queryAllByRole("button", { name: /\[반전·비밀 폭로\]/u }).length > 0) break;
        const nextBtn = screen.getByRole("button", { name: "다음 페이지" }) as HTMLButtonElement;
        if (nextBtn.disabled) break;
        fireEvent.click(nextBtn);
      }
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "다음 페이지" }).disabled).toBe(true);
      const twistChoice = screen.getByRole("button", { name: /\[반전·비밀 폭로\]/u });
      fireEvent.click(twistChoice);
      expect(screen.getByText("분기 결말")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "이전 페이지" }));
      expect(screen.getByText("독자 분기 선택")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "인터랙티브 HTML 내려받기" }));
      fireEvent.click(screen.getByRole("button", { name: "모션북 JSON 내려받기" }));
      expect(clickSpy).toHaveBeenCalledTimes(2);

      const blobs = downloads.mock.calls.map(([blob]) => blob);
      const htmlBlob = blobs.find((b) => b.type.startsWith("text/html"));
      const jsonBlob = blobs.find((b) => b.type.startsWith("application/json"));
      expect(htmlBlob).toBeDefined();
      expect(jsonBlob).toBeDefined();

      const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(blob);
      });
      const htmlText = await readBlob(htmlBlob!);
      const jsonText = await readBlob(jsonBlob!);
      expect(htmlText).not.toContain("innerHTML");
      expect(htmlText).toContain("@media (prefers-reduced-motion: reduce)");
      expect(JSON.parse(jsonText)).toMatchObject({ packageKind: "toonstudio-motionbook-picturebook", branchCount: 3 });
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("미리보기 이미지가 있는 첫 페이지에서도 장면 내레이션을 함께 표시한다", () => {
    type Args = Parameters<typeof useStudioCutNovelAndMotionBookActions>;
    const narration = "빗줄기가 창문을 두드리며 첫 장면이 열린다.";
    const previewUrl = "data:image/png;base64,CCCC";
    const studio = {
      format: "webtoon-scroll",
      genreKo: "드라마",
      scriptText: `[컷 1]\n지문: ${narration}`,
    } as Args[1];
    const worldview = {
      wikiTitle: "내레이션 검증",
      wikiReport: { worldRules: [], soundtrackCueKo: "" },
    } as unknown as Args[2];
    const pipe = {
      output: { afterPreviewUrl: previewUrl },
      setStatusMessage: vi.fn(),
      setErrorMessage: vi.fn(),
    } as unknown as Args[0];

    const { result } = renderHook(() => useStudioCutNovelAndMotionBookActions(pipe, studio, worldview));
    act(() => result.current.buildMotionBookPreview());

    render(<StudioCutMotionBookDrawer storyFlow={result.current} />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("src")).toBe(previewUrl);
    expect(screen.getByText(narration)).toBeTruthy();
  });
});
