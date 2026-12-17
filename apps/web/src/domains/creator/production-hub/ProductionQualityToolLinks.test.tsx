// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionQualityToolLinks } from "./ProductionQualityToolLinks";

afterEach(cleanup);

describe("ProductionQualityToolLinks", () => {
  it("연재 관리 품질 도구 앵커로 연결하고 프로젝트 상태와 별개임을 알린다", () => {
    render(
      <MemoryRouter>
        <ProductionQualityToolLinks tools={["comment-triage", "cut-alt-text", "settings"]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /댓글 트리아지/u }).getAttribute("href"))
      .toBe("/production#quality-comment-triage");
    expect(screen.getByRole("link", { name: /컷 대체텍스트/u }).getAttribute("href"))
      .toBe("/production#quality-cut-alt-text");
    expect(screen.getByRole("link", { name: /알림·편집 표시 설정/u }).getAttribute("href"))
      .toBe("/production#quality-tools-settings");
    expect(screen.getByText(/베타 시범 서비스/u)).toBeTruthy();
    expect(screen.getByText(/프로젝트 데이터와 연결되지 않은 이 기기용 도구/u)).toBeTruthy();
  });

  it("요청한 도구만 보여준다", () => {
    render(
      <MemoryRouter>
        <ProductionQualityToolLinks tools={["settings"]} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /댓글 트리아지/u })).toBeNull();
  });
});
