// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioSerializationOpsAndDeliveryPanel } from "./StudioSerializationOpsAndDeliveryPanel";

afterEach(cleanup);

describe("StudioSerializationOpsAndDeliveryPanel", () => {
  it("14일 마감 버퍼 시뮬레이터의 green/amber/red 경보 전환, 어시 병목 토글, SHA-256 납품 영수증 발급이 동작한다", async () => {
    render(<StudioSerializationOpsAndDeliveryPanel />);

    expect(screen.getByTestId("studio-serialization-ops-delivery-panel")).toBeTruthy();
    expect(screen.getByText(/참고 기준치 · 실시간 스크래핑 통계 아님/)).toBeTruthy();
    expect(screen.getByTestId("serialization-alert-badge").getAttribute("data-alert-level")).toBe(
      "amber",
    );

    // 1. 여유 있는 세이브 화수·충분한 완료 컷으로 조정 시 안정(green) 상태 확인
    fireEvent.change(screen.getByLabelText("예비 원고 비축 화수"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("현재 완료 컷 수"), { target: { value: "64" } });
    fireEvent.change(screen.getByLabelText("마감까지 남은 일수"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("최근 일평균 완료 컷"), { target: { value: "16" } });
    expect(screen.getByTestId("serialization-alert-badge").getAttribute("data-alert-level")).toBe(
      "green",
    );

    // 2. 어시 선행 차단 + 마감 임박 + 비축 부족 시 긴급 경보(red) 전환 확인
    fireEvent.change(screen.getByLabelText("예비 원고 비축 화수"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("현재 완료 컷 수"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("마감까지 남은 일수"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("assistant-block-toggle-t-bg"));
    expect(screen.getByTestId("serialization-alert-badge").getAttribute("data-alert-level")).toBe(
      "red",
    );
    expect(screen.getByTestId("serialization-notice-draft").textContent).toContain("휴재");

    // 3. SHA-256 검증 납품·검수 영수증 발급
    fireEvent.click(screen.getByRole("button", { name: "글로벌 세로스크롤" }));
    fireEvent.click(screen.getByTestId("delivery-generate-receipt-btn"));
    const receipt = await screen.findByTestId("delivery-receipt-output");
    expect(receipt.textContent).toContain("글로벌 세로스크롤");
    expect(receipt.textContent).toContain("모든 검수 통과");
    expect(receipt.textContent).toMatch(/SHA-256:\s*[a-f0-9]{64}/u);
  });
});
