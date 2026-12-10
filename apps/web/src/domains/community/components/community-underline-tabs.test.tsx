// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { underlineTabTriggerClass } from "@/shared/components/ui/segmented-underline-style";

import { CommunityUnderlineTabs } from "./community-underline-tabs";

afterEach(cleanup);

describe("커뮤니티 밑줄 탭", () => {
  it("공용 밑줄 탭과 같은 항목 모양을 쓴다", () => {
    render(
      <CommunityUnderlineTabs ariaLabel="활동" layoutId="c" value="a" onChange={vi.fn()} items={[{ id: "a", label: "추천" }, { id: "b", label: "인기", count: 2 }]} />,
    );
    expect(screen.getByRole("tab", { name: "추천" }).className).toBe(underlineTabTriggerClass(true));
    expect(screen.getByRole("tab", { name: "인기2" }).className).toBe(underlineTabTriggerClass(false));
  });
});
