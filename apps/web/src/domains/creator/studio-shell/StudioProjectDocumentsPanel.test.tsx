// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import {
  studioExactResumeStorageKey,
  writeStudioExactResumeContext,
} from "../workspace/exact-resume-context";
import { readStudioProjectDocuments } from "../project/project-document-store";
import { StudioProjectDocumentsPanel } from "./StudioProjectDocumentsPanel";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("StudioProjectDocumentsPanel", () => {
  it("creates a document and exposes its canonical editor link", async () => {
    render(
      <MemoryRouter>
        <StudioProjectDocumentsPanel projectId="series-alpha" locale="ko" />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "문서 이름" }), {
      target: { value: "2화 원고" },
    });
    fireEvent.click(screen.getByRole("button", { name: "문서 만들기" }));

    expect(await screen.findByText("2화 원고")).toBeTruthy();
    const documents = readStudioProjectDocuments(window.localStorage, "series-alpha");
    expect(documents.documents).toHaveLength(1);
    expect(screen.getByRole("link", { name: "열기" }).getAttribute("href"))
      .toMatch(/^\/studio\/p\/series-alpha\/d\/[^?]+\?workspace=comic$/u);
  });

  it("keeps the same document identity while changing its default workspace", async () => {
    render(
      <MemoryRouter>
        <StudioProjectDocumentsPanel projectId="series-alpha" locale="ko" />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "문서 만들기" }));
    const before = readStudioProjectDocuments(window.localStorage, "series-alpha").documents[0]!;

    fireEvent.change(await screen.findByRole("combobox", { name: "기본 작업공간" }), {
      target: { value: "draw" },
    });

    await waitFor(() => {
      const after = readStudioProjectDocuments(window.localStorage, "series-alpha").documents[0]!;
      expect(after.id).toBe(before.id);
      expect(after.defaultWorkspace).toBe("draw");
    });
  });

  it("그림을 옮기지 않는 단추라 복사본이라고 하지 않고 같은 크기의 빈 문서라고 말한다", async () => {
    render(
      <MemoryRouter>
        <StudioProjectDocumentsPanel projectId="series-alpha" locale="ko" />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "문서 이름" }), { target: { value: "2화 원고" } });
    fireEvent.click(screen.getByRole("button", { name: "문서 만들기" }));

    fireEvent.click(await screen.findByRole("button", { name: "같은 크기로 빈 문서 만들기" }));

    // 이름, 종류, 크기, 쪽수만 옮긴다. «복사본»이라고 하면 원본을 지워도 된다고 믿게 된다.
    expect(screen.getByRole("status").textContent).toBe("같은 크기와 쪽수로 빈 문서를 만들었어요. 그림은 옮기지 않아요.");
    expect(await screen.findByText("2화 원고 (빈 문서)")).toBeTruthy();
    const [first, second] = readStudioProjectDocuments(window.localStorage, "series-alpha").documents;
    expect([first!.title, second!.title].sort()).toEqual(["2화 원고", "2화 원고 (빈 문서)"]);
    expect(first!.width).toBe(second!.width);
    expect(screen.queryByText(/복사본/u)).toBeNull();
  });

  it("이름이 한도까지 길어도 같은 크기의 빈 문서를 만든다", async () => {
    render(
      <MemoryRouter>
        <StudioProjectDocumentsPanel projectId="series-alpha" locale="ko" />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "문서 이름" }), { target: { value: "가".repeat(120) } });
    fireEvent.click(screen.getByRole("button", { name: "문서 만들기" }));
    fireEvent.click(await screen.findByRole("button", { name: "같은 크기로 빈 문서 만들기" }));

    const titles = readStudioProjectDocuments(window.localStorage, "series-alpha").documents.map(({ title }) => title);
    expect(titles).toHaveLength(2);
    expect(titles.some((title) => title.endsWith("가 (빈 문서)") && title.length === 120)).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("removes exact resume metadata when a trashed document is permanently deleted", async () => {
    render(
      <MemoryRouter>
        <StudioProjectDocumentsPanel projectId="series-alpha" locale="ko" />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "문서 만들기" }));
    const document = readStudioProjectDocuments(window.localStorage, "series-alpha").documents[0]!;
    const resumeKey = studioExactResumeStorageKey("series-alpha", document.id);
    writeStudioExactResumeContext(window.localStorage, {
      projectId: "series-alpha",
      documentId: document.id,
      workspace: document.defaultWorkspace,
      pageId: "page-1",
      updatedAt: "2026-09-17T00:00:00.000Z",
    });
    expect(window.localStorage.getItem(resumeKey)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "문서를 휴지통으로" }));
    fireEvent.click(await screen.findByRole("button", { name: /^휴지통\s*1$/u }));
    fireEvent.click(await screen.findByRole("button", { name: "완전히 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: /^삭제$/u }));

    await waitFor(() => {
      expect(readStudioProjectDocuments(window.localStorage, "series-alpha").documents).toHaveLength(0);
    });
    expect(window.localStorage.getItem(resumeKey)).toBeNull();
  });
});
