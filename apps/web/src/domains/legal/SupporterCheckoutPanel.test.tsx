// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SupportUsPage } from "./SupportUsPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("./SupporterTransparencyPanel", () => ({ SupporterTransparencyPanel: () => null }));
vi.mock("./supporter-payment-api", () => ({
  getSupporterPaymentConfig: async () => ({
    enabled: true, mode: "test", clientKey: "fixture", disabledReason: null, currency: "KRW",
    minAmount: 1000, maxAmount: 100000, presets: [5000], orderName: "fixture",
  }),
  confirmSupporterPayment: vi.fn(),
  createSupporterPaymentOrder: vi.fn(),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("SupporterCheckoutPanel", () => {
  it("동의 칸 아래 링크가 접힌 환불 안내를 펴고, 닫은 뒤 다시 눌러도 편다", async () => {
    render(
      <MemoryRouter initialEntries={["/support-us"]}>
        <SupportUsPage />
      </MemoryRouter>,
    );

    const link = await screen.findByRole("link", { name: "환불 안내 보기" });
    expect(link.closest("label")).toBeNull();
    const fold = document.getElementById("support-legal-title")?.closest("details");
    if (!fold) throw new Error("환불 안내 누락");
    expect(fold.open).toBe(false);

    window.history.replaceState(null, "", (link as HTMLAnchorElement).hash);
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(fold.open).toBe(true);

    fold.open = false;
    fireEvent.click(link);
    expect(fold.open).toBe(true);
  });
});
