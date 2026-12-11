// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { underlineTabTriggerClass } from "@/shared/components/ui/segmented-underline-style";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";

afterEach(cleanup);

describe("작품 찾기 탭", () => {
  it("현재 위치를 공용 밑줄 탭과 같은 모양의 밑줄 하나로 보인다", () => {
    render(<MemoryRouter><DiscoverHubNavTabs current="ranking" /></MemoryRouter>);
    const nav = screen.getByTestId("catalog-hub-nav");
    const current = nav.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
    expect(current?.getAttribute("href")).toBe("/ranking");
    expect(current?.className).toBe(underlineTabTriggerClass(true));
    // 상자 채움(accent-soft·테두리 상자) 대신 밑줄 하나로 현재 위치를 보인다.
    expect(nav.innerHTML).not.toMatch(/bg-accent-soft|border-accent\/35|grid-cols-5/u);
    expect(current?.querySelector('[data-slot="tabs-indicator"]')).not.toBeNull();
  });
});
