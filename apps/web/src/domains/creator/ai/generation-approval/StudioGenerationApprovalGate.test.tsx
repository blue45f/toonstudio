// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioGenerationApprovalGate } from "./StudioGenerationApprovalGate";
import {
  createGenerationCutPlan,
  transitionGenerationCutPlan,
  type GenerationCutPlan,
} from "./studio-generation-approval";

afterEach(cleanup);

function makePlan(cutCount: number, creditsPerCut = 2): GenerationCutPlan {
  return createGenerationCutPlan({
    id: "plan-1",
    kind: "image-fill",
    creditsPerCut,
    items: Array.from({ length: cutCount }, (_, index) => ({
      id: `cut-${index + 1}`,
      summary: `${index + 1}컷 장면`,
    })),
  });
}

function Harness({
  initial,
  onStart,
}: {
  readonly initial: GenerationCutPlan;
  readonly onStart?: (plan: GenerationCutPlan) => void;
}) {
  const [plan, setPlan] = useState(initial);
  return <StudioGenerationApprovalGate plan={plan} onChange={setPlan} onStart={onStart} />;
}

describe("StudioGenerationApprovalGate", () => {
  it("큰 작업은 견적 큰 숫자와 승인 단추를 먼저 보여 준다", () => {
    render(<Harness initial={makePlan(12)} />);
    const estimate = screen.getByTestId("studio-generation-estimate");
    expect(estimate.dataset.decision).toBe("needs-approval");
    expect(estimate.textContent).toContain("24");
    expect(estimate.textContent).toContain("크레딧 예상");
    expect(estimate.textContent).toContain("예정 단가 환산 약 240원 (10원/C)");
    expect(estimate.textContent).toContain("베타 기간에는 청구되지 않아요.");
    expect(estimate.textContent).toContain("자동으로 돌아와요");
    expect(screen.getByRole("button", { name: /24크레딧 견적 승인/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /바로 생성/ })).toBeNull();
  });

  it("컷을 제외하면 견적이 줄고, 승인 뒤 생성 시작까지 흐른다", () => {
    const onStart = vi.fn();
    render(<Harness initial={makePlan(12)} onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "12컷 제외하기" }));
    expect(screen.getByTestId("studio-generation-estimate").textContent).toContain("22");
    expect(screen.getByText("제외됨")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /22크레딧 견적 승인/ }));
    expect(screen.getByTestId("studio-generation-approval-gate").dataset.status).toBe("approved");

    fireEvent.click(screen.getByRole("button", { name: /생성 시작/ }));
    expect(screen.getByTestId("studio-generation-approval-gate").dataset.status).toBe("generating");
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0][0].status).toBe("generating");
  });

  it("작은 작업은 승인 없이 바로 생성 단추를 보여 준다", () => {
    const onStart = vi.fn();
    render(<Harness initial={makePlan(3, 1)} onStart={onStart} />);
    expect(screen.getByTestId("studio-generation-estimate").dataset.decision).toBe("run-now");
    fireEvent.click(screen.getByRole("button", { name: /바로 생성/ }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("컷 내용을 고칠 수 있다", () => {
    render(<Harness initial={makePlan(2, 1)} />);
    fireEvent.change(screen.getByLabelText("1컷 내용"), {
      target: { value: "주인공 클로즈업" },
    });
    expect((screen.getByLabelText("1컷 내용") as HTMLInputElement).value).toBe("주인공 클로즈업");
  });

  it("실패 상태에서는 자동 환불 안내와 다시 고치기를 보여 준다", () => {
    const failed = transitionGenerationCutPlan(
      transitionGenerationCutPlan(makePlan(2, 1), { type: "start" }),
      { type: "fail", message: "생성 서버 오류" },
    );
    render(<Harness initial={failed} />);
    expect(screen.getByRole("alert").textContent).toContain("생성 서버 오류");
    expect(screen.getByRole("alert").textContent).toContain("자동으로 돌아와요");
    fireEvent.click(screen.getByRole("button", { name: /계획 다시 고치기/ }));
    expect(screen.getByTestId("studio-generation-approval-gate").dataset.status).toBe("proposed");
  });

  it("모든 컷을 제외하면 생성·승인 단추가 비활성화된다", () => {
    render(<Harness initial={makePlan(1, 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "1컷 제외하기" }));
    expect((screen.getByRole("button", { name: /바로 생성/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/포함된 컷이 없어요/)).toBeTruthy();
  });
});
