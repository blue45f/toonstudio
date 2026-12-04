// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { MySpaceVaultAndRestBar } from "./MySpaceVaultAndRestBar";

describe("MySpaceVaultAndRestBar storage scope clarity", () => {
  it("distinguishes Studio manuscript recovery from Library JSON record backup without engine jargon", () => {
    render(
      <MemoryRouter>
        <MySpaceVaultAndRestBar />
      </MemoryRouter>,
    );

    const note = screen.getByTestId("my-space-storage-scope-note");
    expect(note.textContent).toContain("원고·캔버스");
    expect(note.textContent).toContain("별점");
    expect(note.textContent).not.toMatch(/SQLite|OPFS/i);

    const libraryLink = screen.getByTestId("my-space-library-backup-link");
    expect(libraryLink.getAttribute("href")).toBe("/library");
    expect(libraryLink.className).toContain("min-h-11");
  });
});
