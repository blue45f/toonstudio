// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCreatorSupportPage } from "./StudioCreatorSupportPage";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));

beforeEach(() => {
  window.localStorage.clear();
});

const savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

afterEach(() => {
  if (savedClipboard) Object.defineProperty(navigator, "clipboard", savedClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("StudioCreatorSupportPage URL category deep link, template insertion & privacy clear", () => {
  it("preselects category from URL query, inserts non-destructive checklist template, copies Markdown, and clears draft without adding extra status roles", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/studio/support?category=rights#support-request"]}>
        <StudioCreatorSupportPage />
      </MemoryRouter>,
    );

    const categorySelect = screen.getByRole("combobox", { name: "지원 유형" }) as HTMLSelectElement;
    expect(categorySelect.value).toBe("rights");

    fireEvent.click(screen.getByTestId("support-insert-template-btn"));
    const summaryInput = screen.getByRole("textbox", {
      name: "도움이 필요한 내용",
    }) as HTMLTextAreaElement;
    expect(summaryInput.value).toContain("판권·2차 사업화 준비");
    expect(screen.queryByRole("status")).toBeNull();

    Object.assign(navigator, { clipboard: undefined });
    fireEvent.click(screen.getByTestId("support-copy-markdown-btn"));
    await screen.findByText(/복사하지 못했어요\./u);
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(screen.getByTestId("support-copy-markdown-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(/복사하지 못했어요\./u)).toBeNull());
    expect(String(writeText.mock.calls[0]?.[0])).toContain("# 툰스튜디오 지원 요청 브리프");
    expect(String(writeText.mock.calls[0]?.[0])).toContain("rights");
    expect(screen.queryByRole("status")).toBeNull();

    window.localStorage.setItem(
      "toonstudio:creator-support-request:v1",
      JSON.stringify({ version: 1, category: "rights", summary: "임시", contact: "팀 메신저" }),
    );
    fireEvent.click(screen.getByTestId("support-clear-draft-btn"));
    expect(summaryInput.value).toBe("");
    expect(window.localStorage.getItem("toonstudio:creator-support-request:v1")).toBeNull();
  });
});
