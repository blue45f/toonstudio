// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioGenerationDetailPanel } from "./StudioGenerationDetailPanel";
import {
  applyStudioCandidateDecision,
  buildStudioGenerationTrustSurface,
  type StudioCandidateDecisionMap,
} from "./generation-detail-model";
import { useState } from "react";

afterEach(cleanup);

function Harness({
  onApproveAdopted,
  onRegenerate,
}: {
  readonly onApproveAdopted: () => void;
  readonly onRegenerate: () => void;
}) {
  const [decisions, setDecisions] = useState<StudioCandidateDecisionMap>({});
  return (
    <StudioGenerationDetailPanel
      candidates={[
        { id: "out-1", label: "후보 1", detail: "asset-out-1" },
        { id: "out-2", label: "후보 2", detail: "asset-out-2" },
      ]}
      decisions={decisions}
      onDecision={(id, decision) =>
        setDecisions((prev) => applyStudioCandidateDecision(prev, id, decision))
      }
      trustItems={buildStudioGenerationTrustSurface({ privacy: "cloud-provider" })}
      onApproveAdopted={onApproveAdopted}
      onRegenerate={onRegenerate}
    />
  );
}

describe("StudioGenerationDetailPanel", () => {
  it("후보를 나란히 놓고 채택하면 승인 버튼이 열린다", () => {
    const onApproveAdopted = vi.fn();
    render(<Harness onApproveAdopted={onApproveAdopted} onRegenerate={vi.fn()} />);

    const second = screen.getByTestId("studio-generation-candidate-out-2");
    fireEvent.click(within(second).getByRole("button", { name: "채택" }));
    expect(second.getAttribute("data-decision")).toBe("adopt");
    expect(screen.getByText(/채택안 1건/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /채택안 승인/u }));
    expect(onApproveAdopted).toHaveBeenCalledTimes(1);
  });

  it("재생성과 보류만 남으면 재생성 요청이 열린다", () => {
    const onRegenerate = vi.fn();
    render(<Harness onApproveAdopted={vi.fn()} onRegenerate={onRegenerate} />);

    fireEvent.click(
      within(screen.getByTestId("studio-generation-candidate-out-1")).getByRole("button", {
        name: "재생성",
      }),
    );
    fireEvent.click(
      within(screen.getByTestId("studio-generation-candidate-out-2")).getByRole("button", {
        name: "보류",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /재생성 요청/u }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("후보 실제 이미지를 보이고 로딩·실패·없음을 구분한다", () => {
    render(
      <StudioGenerationDetailPanel
        candidates={[
          { id: "out-1", label: "후보 1", previewUrl: "https://cdn.example/out-1.png" },
          { id: "out-2", label: "후보 2", previewUrl: "https://cdn.example/out-2.png" },
          { id: "asset-out-3", label: "후보 3" },
        ]}
        decisions={{}}
        onDecision={vi.fn()}
        trustItems={buildStudioGenerationTrustSurface({ privacy: "local" })}
      />,
    );

    const first = screen.getByRole("img", { name: "후보 1 미리보기" });
    expect(first.getAttribute("src")).toBe("https://cdn.example/out-1.png");
    expect(screen.getByTestId("studio-generation-candidate-preview-loading-out-1")).toBeTruthy();
    fireEvent.load(first);
    expect(screen.queryByTestId("studio-generation-candidate-preview-loading-out-1")).toBeNull();

    fireEvent.error(screen.getByRole("img", { name: "후보 2 미리보기" }));
    expect(screen.getByTestId("studio-generation-candidate-preview-error-out-2")).toBeTruthy();
    expect(screen.getByText("미리보기를 불러오지 못했어요")).toBeTruthy();

    expect(screen.getByTestId("studio-generation-candidate-preview-empty-asset-out-3")).toBeTruthy();
    expect(screen.getByText("미리보기 없음")).toBeTruthy();
  });

  it("안전·신뢰 안내 세 가지를 함께 보인다", () => {
    render(<Harness onApproveAdopted={vi.fn()} onRegenerate={vi.fn()} />);
    const strip = screen.getByTestId("studio-generation-trust-strip");
    expect(within(strip).getByText("프롬프트 안전 점검")).toBeTruthy();
    expect(within(strip).getByText("학습 미사용")).toBeTruthy();
    expect(within(strip).getByText("AI 출처 표시")).toBeTruthy();
  });
});
