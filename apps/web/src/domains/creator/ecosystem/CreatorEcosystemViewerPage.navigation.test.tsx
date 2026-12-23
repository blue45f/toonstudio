// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { CreatorEcosystemViewerPage } from "./CreatorEcosystemViewerPage";

const PREVIEW =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const MULTI_PAGE_BETA = {
  kind: "toonstudio-beta",
  version: 1,
  id: "beta-nav-1",
  documentId: "doc-1",
  title: "다중 페이지 검토본",
  createdAt: "2026-12-01T00:00:00.000Z",
  rightsAcknowledged: true,
  pages: [
    { id: "p1", image: PREVIEW, fingerprint: "fp-1", panels: [{ id: "c1", label: "1컷" }], dialogue: [] },
    { id: "p2", image: PREVIEW, fingerprint: "fp-2", panels: [{ id: "c2", label: "2컷" }], dialogue: [] },
  ],
};

const savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

afterEach(() => {
  if (savedClipboard) Object.defineProperty(navigator, "clipboard", savedClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

function chooseMore(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("CreatorEcosystemViewerPage page stepper, summary copy & bilingual parity", () => {
  it("steps between beta pages, copies package summary, and resets package cleanly without extra feedback regions", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter>
        <CreatorEcosystemViewerPage />
      </MemoryRouter>,
    );

    const file = new File([JSON.stringify(MULTI_PAGE_BETA)], "beta.json", {
      type: "application/json",
    });
    fireEvent.change(screen.getByLabelText(/검토·제작 과정 JSON 열기/u), {
      target: { files: [file] },
    });

    await screen.findByTestId("ecosystem-viewer-summary");
    expect(screen.getAllByRole("region", { name: /회차 피드백/u })).toHaveLength(1);
    expect(screen.getByAltText("다중 페이지 검토본 1페이지 검토 미리보기")).toBeTruthy();

    fireEvent.click(screen.getByTestId("ecosystem-viewer-next-page"));
    expect(screen.getByAltText("다중 페이지 검토본 2페이지 검토 미리보기")).toBeTruthy();

    Object.assign(navigator, { clipboard: undefined });
    chooseMore("파일 요약 복사");
    await screen.findByText(/요약을 복사하지 못했어요\./u);
    Object.assign(navigator, { clipboard: { writeText } });
    chooseMore("파일 요약 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(/요약을 복사하지 못했어요\./u)).toBeNull());
    expect(String(writeText.mock.calls[0]?.[0])).toContain("다중 페이지 검토본");

    chooseMore("파일 닫기");
    expect(screen.queryByTestId("ecosystem-viewer-summary")).toBeNull();
  });

  it("renders shell controls in English without Hangul leakage", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter>
        <CreatorEcosystemViewerPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Open a review file",
      }),
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});
