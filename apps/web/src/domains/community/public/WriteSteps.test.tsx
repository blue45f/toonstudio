// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Save } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WriteSteps } from "./WriteSteps";

afterEach(cleanup);

function view(onSubmit = vi.fn()) {
  render(
    <MemoryRouter>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <WriteSteps
          picture={<figure aria-hidden="true" />}
          submitLabel="올리기"
          submitIcon={Save}
          steps={[
            { id: "name", label: "이름", content: <label>작품명<input required /></label> },
            { id: "end", label: "공개", content: <label>확인<input type="checkbox" required /></label> },
          ]}
        />
      </form>
    </MemoryRouter>,
  );
  return onSubmit;
}

function openStep(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /작성 단계$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

describe("한 단계씩 쓰기", () => {
  it("필수 칸이 비면 다음으로 넘어가지 않고, 채우면 넘어간다", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "별의 여행" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("checkbox")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전" }));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("별의 여행");
  });

  it("감춰진 단계의 필수 칸이 비었으면 올리지 않고 그 단계를 보여 준다", () => {
    const onSubmit = view();
    openStep("공개");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "올리기" }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "별의 여행" } });
    openStep("공개");
    fireEvent.click(screen.getByRole("button", { name: "올리기" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
