// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SocialShareSection } from "./GrowthExpansionSections";

afterEach(cleanup);

describe("SocialShareSection", () => {
  it("앱이 넣어 둔 마감 일정과 브러시 소개를 이 작가의 것처럼 보이지 않는다", () => {
    const { container } = render(
      <MemoryRouter>
        <SocialShareSection notify={vi.fn()} notice={null} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /연재 마감 버퍼|시연 카드/u })).toBeNull();
    expect(container.textContent).not.toMatch(/수묵 거친 필압|주간 권장/u);
  });

  it("재어 본 적 없는 작업 시간과 획 수를 보이지 않는다", () => {
    const { container } = render(
      <MemoryRouter>
        <SocialShareSection notify={vi.fn()} notice={null} />
      </MemoryRouter>,
    );
    expect(container.textContent).not.toMatch(/총 누적 시간|총 획|획\/분/u);
  });
});
