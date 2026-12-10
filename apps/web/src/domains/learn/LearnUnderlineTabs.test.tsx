// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { underlineTabTriggerClass } from "@/shared/components/ui/segmented-underline-style";

import { LearnUnderlineTabs } from "./LearnUnderlineTabs";

afterEach(cleanup);

describe("배우기 밑줄 탭", () => {
  it("공용 밑줄 탭과 같은 항목 모양을 쓰고 탭과 패널을 잇는다", () => {
    render(
      <LearnUnderlineTabs label="학습 영역" idPrefix="learn" value="today" onChange={vi.fn()} tabs={[{ id: "today", label: "오늘의 학습" }, { id: "paths", label: "학습 경로", count: 4 }]} />,
    );
    const today = screen.getByRole("tab", { name: "오늘의 학습" });
    expect(today.className).toBe(underlineTabTriggerClass(true));
    expect(today.getAttribute("aria-controls")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "학습 경로4" }).className).toBe(underlineTabTriggerClass(false));
  });
});
