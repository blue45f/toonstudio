// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketGuestStorageImportBanner } from "./MarketGuestStorageImportBanner";

afterEach(cleanup);

describe("MarketGuestStorageImportBanner", () => {
  it("renders wishlist import/discard controls with 44px touch targets", () => {
    const onImport = vi.fn();
    const onDiscard = vi.fn();
    render(
      <MarketGuestStorageImportBanner
        kind="wishlist"
        guestCount={3}
        onImport={onImport}
        onDiscard={onDiscard}
      />,
    );

    const region = screen.getByRole("region", { name: "게스트 찜 목록 가져오기" });
    expect(region.textContent).toContain("3개");
    const importBtn = screen.getByRole("button", { name: "내 찜 목록으로 가져오기" });
    const discardBtn = screen.getByRole("button", { name: "버리기" });
    expect(importBtn.className).toContain("min-h-11");
    expect(discardBtn.className).toContain("min-h-11");

    fireEvent.click(importBtn);
    fireEvent.click(discardBtn);
    expect(onImport).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("renders compare banner and hides when guestCount is zero", () => {
    const onImport = vi.fn();
    const onDiscard = vi.fn();
    const { rerender, container } = render(
      <MarketGuestStorageImportBanner
        kind="compare"
        guestCount={2}
        onImport={onImport}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByRole("region", { name: "게스트 비교함 가져오기" }).textContent).toContain("2개");
    fireEvent.click(screen.getByRole("button", { name: "내 비교함으로 가져오기" }));
    expect(onImport).toHaveBeenCalledOnce();

    rerender(
      <MarketGuestStorageImportBanner
        kind="compare"
        guestCount={0}
        onImport={onImport}
        onDiscard={onDiscard}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
