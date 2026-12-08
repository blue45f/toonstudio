// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioMultiFormatIpKitPanel } from "./StudioMultiFormatIpKitPanel";

afterEach(cleanup);

describe("StudioMultiFormatIpKitPanel", () => {
  it("멀티포맷 규격 전환, 3컷 시드 분할, 굿즈 BOM 수익 계산 및 양방향 변환기를 지연 마운트한다", async () => {
    render(<StudioMultiFormatIpKitPanel workTitle="바다 마을 기록" rightsBomCleared />);

    fireEvent.click(screen.getByRole("button", { name: /자서전 · 소량 단행본 POD 인쇄/ }));
    expect(screen.getByText(/도련선 3mm 자동 포함/)).toBeTruthy();
    expect(screen.getByText(/1컷 · 도입 훅/)).toBeTruthy();
    expect(screen.getByText(/오프라인 QR 스캔/)).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByTestId("multimodal-story-converter-panel")).toBeTruthy();
    });
  });
});
