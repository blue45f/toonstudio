// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { CutsStudioPage } from "./CutsStudioPage";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CutsStudioPage 뷰어 딥링크 회차 자동 선택·필터링·SSML 대본 복사", () => {
  it("독자 뷰어에서 ?fromTitle=sky-whale&ep=3 진입 시 일치하는 데모 회차를 자동 선택해 즉시 변환 가능하게 한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/cuts/studio?fromTitle=sky-whale&ep=3&mood=chase"]}>
        <CutsStudioPage />
      </MemoryRouter>,
    );

    const convertBtn = screen.getByRole("button", { name: /클립으로 변환하기/u });
    expect(convertBtn.hasAttribute("disabled")).toBe(false);

    fireEvent.click(convertBtn);
    const copySsmlBtn = screen.getByTestId("cuts-copy-ssml-btn");
    expect(copySsmlBtn.className).toContain("min-h-11");

    fireEvent.click(copySsmlBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copiedSsml = String(writeText.mock.calls[0]?.[0]);
    expect(copiedSsml).toContain("<speak");
    expect(copiedSsml).toContain("</speak>");
    expect(copySsmlBtn.textContent).toContain("대본 복사됨");
  });

  it("회차 검색어 입력 및 팬 리믹스 허용만 필터로 회차 목록을 즉시 좁힌다", () => {
    render(
      <MemoryRouter initialEntries={["/cuts/studio"]}>
        <CutsStudioPage />
      </MemoryRouter>,
    );

    const group = screen.getByRole("radiogroup", { name: "회차 선택" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);

    const remixOnlyBtn = screen.getByTestId("cuts-episode-remix-only-btn");
    expect(remixOnlyBtn.className).toContain("min-h-11");
    fireEvent.click(remixOnlyBtn);
    expect(remixOnlyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(within(group).getAllByRole("radio")).toHaveLength(2);

    const searchInput = screen.getByTestId("cuts-episode-search-input");
    fireEvent.change(searchInput, { target: { value: "떡볶이" } });
    expect(within(group).getAllByRole("radio")).toHaveLength(1);
    expect(within(group).getByText("분식집 탐정단")).toBeTruthy();
  });
});
