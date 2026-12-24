// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import { createStudioProjectDocument } from "../project/project-document-store";
import type { PageState } from "../project/page-state";
import { studioAutosaveKey, writeStudioLifecycleAutosave } from "../studio-autosave";
import { StudioProjectDeliveryPanel } from "./StudioProjectDeliveryPanel";

const PROJECT = "project-delivery";
const GUEST: SessionContextValue = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

function renderPanel() {
  return render(
    <SessionContext.Provider value={GUEST}>
      <MemoryRouter>
        <StudioProjectDeliveryPanel projectId={PROJECT} />
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

function createEpisode(size: { readonly width: number | null; readonly height: number | null } = { width: 800, height: 1_280 }) {
  createStudioProjectDocument(window.localStorage, PROJECT, {
    id: "episode-1",
    title: "EP01 원고",
    kind: "webtoon",
    defaultWorkspace: "comic",
    ...size,
    pageCount: 1,
    createdAt: "2026-09-16T00:00:00.000Z",
  });
}

function savePages(...pages: readonly Partial<PageState>[]) {
  writeStudioLifecycleAutosave(window.localStorage, studioAutosaveKey({ userId: null, workId: "episode-1" }), {
    version: 6,
    savedAt: "2026-10-01T00:00:00.000Z",
    pagesList: pages.map((page, index) => ({ id: `page-${index + 1}`, name: "", bg: "#fff", bgGrad: null, elements: [], canvasH: 1_280, ...page }) as PageState),
  }, { preservePrimary: false });
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("StudioProjectDeliveryPanel", () => {
  it("지어낸 명세서와 «복원 가능성 검사», 보내지 않는 예약 게시를 보이지 않는다", async () => {
    createEpisode();
    const { container } = renderPanel();
    expect(await screen.findByText("규격 적합")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(container.textContent).not.toMatch(/완전한 사본|복원 가능성|명세서|예약 게시|게시 계정 연결됨|Direct/u);
  });

  it("이 기기에 저장된 원고를 읽어, 여러 쪽을 이어 붙인 크기로 견준다", async () => {
    createEpisode({ width: 720, height: 900 });
    savePages({ canvasW: 800 }, { canvasW: 800 }, { canvasW: 400, canvasH: 640 });
    renderPanel();
    // 폭이 다른 셋째 쪽은 첫 쪽의 폭에 맞춰 640 → 1,280px로 센다.
    expect(await screen.findByText("EP01 원고 · 800 × 3,840px · JPG")).toBeTruthy();
    expect(screen.getByTestId("delivery-size-source").textContent).toContain("3쪽을 이어 붙인 크기");
    expect(screen.queryByText(/720/u)).toBeNull();
  });

  it("저장된 원고가 없으면 문서를 만들 때 정한 크기라고 알린다", async () => {
    createEpisode();
    renderPanel();
    expect(await screen.findByText("EP01 원고 · 800 × 1,280px · JPG")).toBeTruthy();
    expect(screen.getByTestId("delivery-size-source").textContent).toContain("문서를 만들 때 정한 크기");
    expect((screen.getByRole("button", { name: "플랫폼 체크리스트 받기" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("게시 플랫폼"), { target: { value: "naver-webtoon" } });
    expect(await screen.findByText(/캔버스 가로폭\(800px\)/u)).toBeTruthy();
    expect(screen.getAllByText("수정 필요").length).toBeGreaterThan(0);
  });

  it("크기를 모르면 규격에 맞는다고 하지 않는다", async () => {
    createEpisode({ width: null, height: null });
    renderPanel();
    expect(await screen.findByText("원고 크기 정보가 필요해요")).toBeTruthy();
    expect(screen.queryByText("규격 적합")).toBeNull();
    expect(screen.queryByRole("button", { name: "플랫폼 체크리스트 받기" })).toBeNull();
  });

  it("그림과 원본을 실제로 받는 편집기 메뉴를 알려 주고 그 원고를 연다", async () => {
    createEpisode();
    renderPanel();
    await screen.findByText("규격 적합");
    const files = screen.getByRole("region", { name: "실제 파일 받기" });
    expect(files.textContent).toContain("파일 → 게시 패키지");
    expect(files.textContent).toContain("파일 → 아카이브 백업");
    expect(screen.getByRole("link", { name: "원고 열고 파일 받기" }).getAttribute("href"))
      .toBe(`/studio/p/${PROJECT}/d/episode-1?workspace=comic`);
  });

  it("영어로 열면 고정 문구에 한국어가 섞이지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    createEpisode();
    renderPanel();
    const files = await screen.findByRole("region", { name: "Get the actual files" });
    expect(files.textContent).not.toMatch(/[가-힣]/u);
    expect((await screen.findByTestId("delivery-size-source")).textContent).not.toMatch(/[가-힣]/u);
  });
});
