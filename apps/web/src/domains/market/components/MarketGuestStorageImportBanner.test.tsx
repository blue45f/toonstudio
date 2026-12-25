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

  it("supports cart and workshop kinds and announces capacity-limited partial imports", () => {
    const onImport = vi.fn(() => 1);
    const onDiscard = vi.fn();
    const { rerender } = render(
      <MarketGuestStorageImportBanner
        kind="cart"
        guestCount={3}
        onImport={onImport}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByRole("region", { name: "게스트 장바구니 가져오기" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "내 장바구니로 가져오기" }));
    expect(screen.getByRole("status").textContent).toContain("보관 한도 때문에 1개만 가져왔고 2개는 게스트 보관함에 남았어요.");

    rerender(
      <MarketGuestStorageImportBanner
        kind="workshop"
        guestCount={1}
        onImport={vi.fn(() => 1)}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByRole("region", { name: "게스트 워크숍 초안 가져오기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "내 워크숍으로 가져오기" })).toBeTruthy();
  });
});
