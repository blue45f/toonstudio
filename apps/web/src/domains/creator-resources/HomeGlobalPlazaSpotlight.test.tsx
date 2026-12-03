// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { HomeGlobalPlazaSpotlight } from "./HomeGlobalPlazaSpotlight";

afterEach(cleanup);

describe("HomeGlobalPlazaSpotlight", () => {
  it("실시간 글로벌 소싱 광장과 연재 병목·납품 검수 작업대로 바로 연결하는 Calm Atelier 섹션을 렌더링한다", () => {
    render(
      <MemoryRouter>
        <HomeGlobalPlazaSpotlight />
      </MemoryRouter>,
    );

    const section = screen.getByTestId("home-global-plaza-spotlight");
    expect(section.textContent).toContain("실시간 글로벌 인력 소싱 광장");
    expect(section.textContent).toContain("중개 수수료 0%");
    expect(section.textContent).toContain("시차 1~2시간");
    expect(section.textContent).toContain("예시 프로필로 명확히 구분");

    const plazaLink = screen.getByTestId("home-plaza-enter-link");
    expect(plazaLink.getAttribute("href")).toBe("/collaborate?view=plaza");
    expect(plazaLink.textContent).toContain("가상 광장 입장하기");

    const opsLink = screen.getByTestId("home-plaza-ops-link");
    expect(opsLink.getAttribute("href")).toBe("/studio/toolchain");
    expect(opsLink.textContent).toContain("연재 병목·납품 검수 보기");
  });

  it("하드코딩 HEX·금지 모션 없이 접근성 터치 영역과 한글 줄바꿈 기준을 지킨다", () => {
    const source = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator-resources/HomeGlobalPlazaSpotlight.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(source).not.toMatch(/\b(?:transition-all|animate-bounce|animate-ping|animate-spin|animate-pulse)\b/u);
    expect(source).toContain("min-h-11");
    expect(source).toContain("[word-break:keep-all]");
    expect(source).toContain("motion-reduce:transition-none");
  });
});
