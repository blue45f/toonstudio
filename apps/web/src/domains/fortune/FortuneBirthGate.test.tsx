// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FortuneBirthGate } from "./FortuneBirthGate";

afterEach(() => {
  cleanup();
});

describe("FortuneBirthGate", () => {
  it("월간 게이트에 단계 도식과 핵심 입력이 있다", () => {
    render(
      <FortuneBirthGate
        kind="monthly"
        birthDate=""
        birthTime=""
        onSubmit={() => {}}
      />
    );
    expect(screen.getByText(/이번 달의 흐름을 읽어드릴게요/)).not.toBeNull();
    expect(screen.getByLabelText(/생년월일/)).not.toBeNull();
    expect(screen.getByLabelText(/태어난 시간/)).not.toBeNull();
    // 3단계 도식
    expect(screen.getByText("생년월일 입력")).not.toBeNull();
    expect(screen.getByText("월운·세운 계산")).not.toBeNull();
    expect(screen.getByText("별빛 리빌")).not.toBeNull();
  });

  it("연간 게이트에 연간 문구가 있다", () => {
    render(
      <FortuneBirthGate
        kind="yearly"
        birthDate=""
        birthTime=""
        onSubmit={() => {}}
      />
    );
    expect(screen.getByText(/올해의 큰 흐름을 보여드릴게요/)).not.toBeNull();
  });

  it("시간과 계산 순서는 생일을 적은 뒤에 나온다", () => {
    render(<FortuneBirthGate kind="yearly" birthDate="" birthTime="" onSubmit={() => {}} />);
    const fold = document.getElementById("fortune-birth-detail");
    // 생일을 적기 전에는 닫힌 접기가 자리를 차지하지 않는다(머리의 더보기에서 연다).
    expect(fold?.className).toContain("[&:not([open])]:hidden");
    fireEvent.change(screen.getByLabelText(/생년월일/), { target: { value: "1990-01-01" } });
    expect(fold?.className).not.toContain("[&:not([open])]:hidden");
  });

  it("생년월일을 치는 동안에는 넘기지 않고, 단추를 누르면 생일과 시간을 함께 넘긴다", () => {
    const onSubmit = vi.fn();
    render(<FortuneBirthGate kind="monthly" birthDate="" birthTime="" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/생년월일/), { target: { value: "1990-01-01" } });
    fireEvent.change(screen.getByLabelText(/태어난 시간/), { target: { value: "09:30" } });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이번 달 보기" }));
    expect(onSubmit).toHaveBeenCalledWith("1990-01-01", "09:30");
  });
});
