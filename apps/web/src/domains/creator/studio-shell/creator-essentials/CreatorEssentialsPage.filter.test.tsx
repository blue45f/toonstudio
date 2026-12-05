// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CREATOR_ESSENTIALS } from "./creator-essentials-catalog";
import CreatorEssentialsPage from "./CreatorEssentialsPage";

vi.mock("./creator-essentials-download", () => ({
  downloadCreatorEssential: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./CreatorEssentialModelPreview", () => ({
  default: () => <div data-testid="model-preview-content">model preview</div>,
}));

function LocationOut() {
  return <output data-testid="essentials-loc">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreatorEssentialsPage 2D/3D dimension pills, filtered link & CC0 credit copy", () => {
  it("filters 2D vs 3D assets via URL query while keeping single searchbox/combobox and project param", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/studio/assets?view=essentials&project=proj-7"]}>
        <CreatorEssentialsPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);

    const expected3dCount = CREATOR_ESSENTIALS.filter((item) => item.kind.endsWith("3d")).length;
    const expected2dCount = CREATOR_ESSENTIALS.length - expected3dCount;

    fireEvent.click(screen.getByTestId("essentials-dim-3d"));
    expect(screen.getByTestId("essentials-loc").textContent).toContain("dim=3d");
    expect(screen.getByTestId("essentials-loc").textContent).toContain("project=proj-7");
    expect(screen.getAllByRole("article")).toHaveLength(expected3dCount);

    fireEvent.click(screen.getByTestId("essentials-dim-2d"));
    expect(screen.getAllByRole("article")).toHaveLength(expected2dCount);

    fireEvent.click(screen.getByTestId("essentials-copy-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("dim=2d");

    const first2d = CREATOR_ESSENTIALS.find((item) => !item.kind.endsWith("3d"));
    expect(first2d).toBeDefined();
    if (first2d) {
      fireEvent.click(screen.getByTestId(`essentials-copy-credit-${first2d.id}`));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
      expect(String(writeText.mock.calls[1]?.[0])).toContain("CC0 1.0");
    }

    fireEvent.click(screen.getByRole("button", { name: "검색·필터 초기화" }));
    expect(screen.getByTestId("essentials-loc").textContent).toBe("?view=essentials&project=proj-7");
    expect(screen.getAllByRole("article")).toHaveLength(CREATOR_ESSENTIALS.length);
  });
});
