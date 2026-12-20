// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  installStudioAssetLibraryPortForTest,
  type StudioAsset,
  type StudioAssetLibraryPort,
} from "../assets/asset-library";
import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-reader";

import { useI18n } from "@/shared/lib/i18n";

import { StudioWorkAssetsPage } from "./StudioWorkAssetsPage";

vi.mock("../StudioUnifiedAssetPreviewSurface", () => ({
  StudioUnifiedAssetPreviewSurface: ({
    preview,
  }: {
    preview: { kind: string; src?: string };
  }) => (
    <div data-preview-kind={preview.kind}>
      {preview.kind === "image" && preview.src ? <img src={preview.src} alt="" /> : null}
    </div>
  ),
}));

const LOCAL_ASSET: StudioAsset = {
  id: "asset-1",
  name: "주인공 기본 표정",
  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  width: 800,
  height: 600,
  createdAt: 1_700_000_000_000,
};

function fakePort(list: () => Promise<StudioAsset[]>): StudioAssetLibraryPort {
  return {
    save: () => Promise.reject(new Error("unused")),
    list,
    findByContentIdentities: () => Promise.resolve(new Map()),
    delete: () => Promise.resolve(),
    deleteIfIdentityMatches: () => Promise.resolve(false),
    rename: () => Promise.resolve(),
  };
}

function seedProjectLibrary() {
  const timestamp = "2026-10-05T00:00:00.000Z";
  window.localStorage.setItem(
    STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: timestamp,
      projects: [
        {
          id: "work-1",
          title: "회색의 도시",
          kind: "webtoon",
          status: "active",
          statusBeforeTrash: null,
          templateId: null,
          description: "",
          primaryLocale: "ko-KR",
          createdAt: timestamp,
          updatedAt: timestamp,
          lastOpenedAt: timestamp,
          lastOpenedDocumentId: null,
        },
      ],
    }),
  );
}

function renderWorkPage() {
  return render(
    <MemoryRouter>
      <StudioWorkAssetsPage
        editorHref="/studio/work/work-1/canvas"
        remixSourceWorkId={null}
        workId="work-1"
      />
    </MemoryRouter>,
  );
}

function TestManuscript() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => { void navigate(-1); }}>소재 화면으로 돌아가기</button>;
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  installStudioAssetLibraryPortForTest(null);
  window.localStorage.clear();
});

describe("StudioWorkAssetsPage", () => {
  it("shows the work title and both route exits while assets load", async () => {
    seedProjectLibrary();
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    renderWorkPage();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("회색의 도시");
    expect(document.querySelector('[data-studio-route-exit="editor"]')?.getAttribute("href"))
      .toBe("/studio/work/work-1/canvas");
    expect(document.querySelector('[data-studio-route-exit="site"]')?.getAttribute("href"))
      .toBe("/showcase");
    expect(await screen.findByRole("list", { name: "소재 목록" })).toBeTruthy();
  });

  it("previews the selected library asset before showing the exact work destination", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    renderWorkPage();

    fireEvent.click(await screen.findByRole("button", { name: /내 소재/u }));
    const grid = await screen.findByRole("list", { name: "소재 목록" });
    const tile = within(grid).getByRole("button", { name: "주인공 기본 표정 미리보기" });
    expect(tile.getAttribute("aria-haspopup")).toBe("dialog");
    expect(within(grid).getAllByRole("button")).toHaveLength(1);
    expect(grid.querySelector(`img[src="${LOCAL_ASSET.dataUrl}"]`)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "주인공" } });
    fireEvent.click(tile);
    const preview = await screen.findByRole("dialog", { name: "주인공 기본 표정" });
    expect(within(preview).getByRole("link", { name: "작품 원고 열기" }).getAttribute("href")).toBe("/studio/work/work-1/canvas");
    expect(preview.querySelector(`img[src="${LOCAL_ASSET.dataUrl}"]`)).toBeTruthy();
    fireEvent.click(within(preview).getByRole("button", { name: "목록으로" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((screen.getByRole<HTMLInputElement>("searchbox")).value).toBe("주인공");
    expect(screen.getByRole("button", { name: /내 소재/u }).getAttribute("aria-pressed")).toBe("true");
  });

  it("저장한 소재가 없으면 작품 재료와 현재 작품 원고로 가는 링크를 보여 준다", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([])));
    renderWorkPage();

    fireEvent.click(await screen.findByRole("button", { name: /내 소재/u }));
    const empty = await screen.findByRole("region", { name: "아직 저장한 소재가 없어요" });
    expect(within(empty).getByRole("heading", { name: "아직 저장한 소재가 없어요" })).toBeTruthy();
    expect(within(empty).getByRole("link", { name: "작품 재료 열기" }).getAttribute("href"))
      .toBe("/studio/assets");
    expect(within(empty).getByRole("link", { name: "작품 원고 열기" }).getAttribute("href"))
      .toBe("/studio/work/work-1/canvas");
  });

  it("offers a retry when the asset library cannot be read, then recovers", async () => {
    let attempts = 0;
    installStudioAssetLibraryPortForTest(fakePort(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error("storage unavailable"))
        : Promise.resolve([LOCAL_ASSET]);
    }));
    renderWorkPage();

    expect(await screen.findByRole("heading", { name: "내 소재를 불러오지 못했어요" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /다시 시도/u }));
    expect(await screen.findByRole("list", { name: "소재 목록" })).toBeTruthy();
    expect(attempts).toBe(2);
  });

  it("reports an empty search honestly and resets filters", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    renderWorkPage();

    const searchbox = await screen.findByRole("searchbox");
    fireEvent.change(searchbox, { target: { value: "zxqwv없는검색어" } });
    expect(await screen.findByRole("heading", { name: "조건에 맞는 소재가 없어요" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(await screen.findByRole("list", { name: "소재 목록" })).toBeTruthy();
  });

  it("labels remix scope and keeps the selected asset's separate remix destination", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    render(
      <MemoryRouter>
        <StudioWorkAssetsPage
          editorHref="/studio/remix/source-9/canvas"
          remixSourceWorkId="source-9"
          workId={null}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("리믹스 source-9");
    expect(document.querySelector('[data-studio-route-exit="editor"]')?.getAttribute("href"))
      .toBe("/studio/remix/source-9/canvas");
    fireEvent.click(await screen.findByRole("button", { name: /내 소재/u }));
    fireEvent.click(await screen.findByRole("button", { name: "주인공 기본 표정 미리보기" }));
    const preview = await screen.findByRole("dialog", { name: "주인공 기본 표정" });
    expect(within(preview).getByRole("link", { name: "리믹스 원고 열기" }).getAttribute("href")).toBe("/studio/remix/source-9/canvas");
    expect(within(preview).queryByRole("link", { name: "작품 원고 열기" })).toBeNull();
  });

  it("never substitutes a different tile for a missing asset in the same history entry", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    render(
      <MemoryRouter initialEntries={[{ pathname: "/studio/work/work-1/assets", state: {
        studioWorkAssetsView: { editorHref: "/studio/work/work-1/canvas", query: "", category: "mine", selectedId: "local:expired-asset" },
      } }]}>
        <StudioWorkAssetsPage editorHref="/studio/work/work-1/canvas" remixSourceWorkId={null} workId="work-1" />
      </MemoryRouter>,
    );
    const preview = await screen.findByRole("dialog", { name: "선택한 소재를 확인할 수 없어요" });
    expect(within(preview).queryByRole("link")).toBeNull();
    fireEvent.click(within(preview).getByRole("button", { name: "목록으로" }));
    expect(await screen.findByRole("button", { name: "주인공 기본 표정 미리보기" })).toBeTruthy();
  });

  it("원고에서 돌아오면 같은 소재 미리보기와 검색 조건을 복구한다", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    render(
      <MemoryRouter initialEntries={["/studio/work/work-1/assets"]}>
        <Routes>
          <Route path="/studio/work/work-1/assets" element={(
            <StudioWorkAssetsPage editorHref="/studio/work/work-1/canvas" remixSourceWorkId={null} workId="work-1" />
          )} />
          <Route path="/studio/work/work-1/canvas" element={<TestManuscript />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /내 소재/u }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "주인공" } });
    fireEvent.click(await screen.findByRole("button", { name: "주인공 기본 표정 미리보기" }));
    const original = await screen.findByRole("dialog", { name: "주인공 기본 표정" });
    fireEvent.click(within(original).getByRole("link", { name: "작품 원고 열기" }));
    fireEvent.click(await screen.findByRole("button", { name: "소재 화면으로 돌아가기" }));

    const restored = await screen.findByRole("dialog", { name: "주인공 기본 표정" });
    fireEvent.click(within(restored).getByRole("button", { name: "목록으로" }));
    expect(await screen.findByRole("button", { name: "주인공 기본 표정 미리보기" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("주인공");
    expect(screen.getByRole("button", { name: /내 소재/u }).getAttribute("aria-pressed")).toBe("true");
  });

  it("does not reuse a work's selection or search state on a remix", async () => {
    installStudioAssetLibraryPortForTest(fakePort(() => Promise.resolve([LOCAL_ASSET])));
    render(
      <MemoryRouter initialEntries={[{ pathname: "/studio/remix/source-9/assets", state: {
        studioWorkAssetsView: { editorHref: "/studio/work/source-9/canvas", query: "주인공", category: "mine", selectedId: "local:asset-1" },
      } }]}>
        <StudioWorkAssetsPage editorHref="/studio/remix/source-9/canvas" remixSourceWorkId="source-9" workId={null} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("list", { name: "소재 목록" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  });
});
