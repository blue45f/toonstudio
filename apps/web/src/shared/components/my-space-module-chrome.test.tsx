// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { MySpaceModuleChrome } from "./my-space-module-chrome";

afterEach(cleanup);

describe("MySpaceModuleChrome", () => {
  it("내 공간(/my)으로 돌아가는 링크 하나를 44px 터치 대상으로 그린다", () => {
    render(
      <MemoryRouter>
        <MySpaceModuleChrome />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "내 공간" });
    expect(link.getAttribute("href")).toBe("/my");
    expect(link.className).toContain("min-h-11");
    expect(link.className).not.toMatch(/\bmin-h-(?:[0-9]|10)\b/u);
  });
});
