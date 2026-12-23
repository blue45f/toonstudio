// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { Section } from "./section";

afterEach(cleanup);

describe("공용 머리말 규칙", () => {
  it("Section 머리말은 선택 항목이고, 넘기면 강조색이 아닌 보조 글자색으로 그린다", () => {
    const view = render(<MemoryRouter><Section title="이어 보기"><p>목록</p></Section></MemoryRouter>);
    expect(view.container.querySelector(".eyebrow")).toBeNull();
    cleanup();
    const withEyebrow = render(<MemoryRouter><Section eyebrow="연재 중" title="이어 보기"><p>목록</p></Section></MemoryRouter>);
    const eyebrow = withEyebrow.container.querySelector(".eyebrow");
    expect(eyebrow?.className).toContain("text-fg-2");
    expect(eyebrow?.className).not.toContain("text-accent");
  });

  it("Section 틱은 입력 없이 반복하는 움직임이 없는 정지 표식이다", () => {
    const view = render(<MemoryRouter><Section eyebrow="새 소식" tick title="소식"><p>목록</p></Section></MemoryRouter>);
    const tick = view.container.querySelector(".eyebrow span[aria-hidden]");
    expect(tick).not.toBeNull();
    expect(tick?.className).not.toMatch(/animation|animate-/u);
  });
});
