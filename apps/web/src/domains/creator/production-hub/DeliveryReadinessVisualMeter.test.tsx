// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DeliveryReadinessVisualMeter } from "./DeliveryReadinessVisualMeter";
import { useI18n } from "@/shared/lib/i18n";

const SAMPLE_STEPS = [
  { id: "cut", shortKo: "컷", shortEn: "Cuts", ok: true },
  { id: "qc", shortKo: "자동검수", shortEn: "QC", ok: true },
  { id: "bom", shortKo: "권리증빙", shortEn: "BOM", ok: true },
  { id: "snap", shortKo: "스냅샷", shortEn: "Snap", ok: true },
  { id: "appr", shortKo: "검수승인", shortEn: "Appr", ok: false },
  { id: "deliv", shortKo: "전달기록", shortEn: "Sent", ok: false },
] as const;

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("DeliveryReadinessVisualMeter", () => {
  it("6단계 전달 게이트 통과율과 SVG 상태 노드, 오디오 브리핑 버튼을 렌더링한다", () => {
    const { container } = render(
      <DeliveryReadinessVisualMeter steps={SAMPLE_STEPS} reviewApproved={false} />,
    );

    expect(screen.getByTestId("delivery-readiness-visual-meter")).toBeTruthy();
    expect(screen.getByText("게이트 통과율 4/6 (67%)")).toBeTruthy();
    expect(container.querySelectorAll("svg g")).toHaveLength(6);

    const btn = screen.getByTestId("delivery-readiness-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 게이트 라벨을 렌더링한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <DeliveryReadinessVisualMeter steps={SAMPLE_STEPS} reviewApproved={true} />,
    );
    expect(screen.getByText("Gates 4/6 (67%)")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
