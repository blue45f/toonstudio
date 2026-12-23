// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionDeskNoticeContext } from "./production-desk-notice";
import { ProductionDeskSheet } from "./ProductionDeskSheet";

afterEach(cleanup);

function sheet(notice: string | null, host: HTMLElement) {
  return (
    <ProductionDeskNoticeContext.Provider value={notice}>
      <ProductionDeskSheet title="작품 표지" host={host} onClose={vi.fn()} />
    </ProductionDeskNoticeContext.Provider>
  );
}

describe("ProductionDeskSheet", () => {
  it("판에서 저장한 결과를 판 안에서 알리고, 열기 전의 알림은 옮겨 오지 않는다", () => {
    const host = document.createElement("div");
    const view = render(sheet("일정을 저장했어요.", host));
    const status = () => within(screen.getByRole("dialog", { name: "작품 표지" })).getByRole("status").textContent;
    expect(status()).toBe("");
    view.rerender(sheet(null, host));
    view.rerender(sheet("표지를 저장했어요.", host));
    expect(status()).toBe("표지를 저장했어요.");
  });
});
