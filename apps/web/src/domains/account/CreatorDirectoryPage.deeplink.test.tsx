// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreatorDirectoryPage } from "./CreatorDirectoryPage";

const mocks = vi.hoisted(() => ({
  searchCreatorDirectory: vi.fn(),
  listWorks: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => ({
  searchCreatorDirectory: mocks.searchCreatorDirectory,
  listWorks: mocks.listWorks,
}));

function LocationOut() {
  return <output data-testid="creators-url">{useLocation().search}</output>;
}

beforeEach(() => {
  mocks.searchCreatorDirectory.mockReset();
  mocks.listWorks.mockReset();
  mocks.listWorks.mockResolvedValue([]);
  mocks.searchCreatorDirectory.mockResolvedValue({ items: [], nextOffset: null });
});

const savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

afterEach(() => {
  if (savedClipboard) Object.defineProperty(navigator, "clipboard", savedClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  cleanup();
  vi.restoreAllMocks();
});

describe("CreatorDirectoryPage URL deep-linking, chip removal & link copy", () => {
  it("hydrates query from URL params, removes individual applied chips, and copies directory link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/creators?from=plaza&role=story&collab=available&q=%EC%84%B8%EA%B3%84%EA%B4%80"]}>
        <CreatorDirectoryPage />
        <LocationOut />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(mocks.searchCreatorDirectory).toHaveBeenCalledWith(
        expect.objectContaining({
          q: "세계관",
          role: "story",
          collaborationStatus: "available",
          limit: 24,
          offset: 0,
        }),
        expect.any(AbortSignal),
      ),
    );

    Object.assign(navigator, { clipboard: undefined });
    fireEvent.click(screen.getByTestId("creator-dir-copy-link"));
    const copyError = /주소를 복사하지 못했어요|Could not copy the link/u;
    await screen.findByText(copyError);
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(screen.getByTestId("creator-dir-copy-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(copyError)).toBeNull());
    const reject = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    Object.assign(navigator, { clipboard: { writeText: reject } });
    fireEvent.click(screen.getByTestId("creator-dir-copy-link"));
    await screen.findByText(copyError);
    expect(reject).toHaveBeenCalledOnce();
    expect(String(writeText.mock.calls[0]?.[0])).toContain("role=story");

    fireEvent.click(screen.getByTestId("creator-dir-remove-role"));
    await waitFor(() =>
      expect(mocks.searchCreatorDirectory).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: undefined, q: "세계관" }),
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId("creators-url").textContent).toContain("from=plaza");
    expect(screen.getByTestId("creators-url").textContent).not.toContain("role=");
  });
});
