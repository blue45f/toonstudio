// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { PublicStoryHero } from "./public-story-hero";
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

  it("PublicStoryHero 머리말은 선택 항목이고 강조색을 쓰지 않는다", () => {
    const props = { title: "함께 만들기", description: "설명", image: "world", imageAlt: "그림", caption: "캡션" } as const;
    const view = render(<PublicStoryHero {...props} />);
    expect(view.container.querySelector(".eyebrow")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "함께 만들기" })).toBeTruthy();
    cleanup();
    const withEyebrow = render(<PublicStoryHero {...props} eyebrow="후원" />);
    expect(withEyebrow.container.querySelector(".eyebrow")?.className).toContain("text-fg-2");
    expect(withEyebrow.container.querySelector(".eyebrow")?.className).not.toContain("text-accent");
  });

  it("PublicStoryHero 제목은 SitePageHeader hero 단계와 같은 크기 하나를 쓴다(폭별 덮어쓰기 없음)", () => {
    const css = readFileSync(resolve(process.cwd(), "apps/web/src/shared/components/public-story-hero.css"), "utf8");
    const sizes = [...css.matchAll(/\.public-story-hero__copy h1\s*\{[^}]*?font-size:\s*([^;]+);/gu)].map((match) => match[1]);
    expect(sizes).toEqual(["clamp(2rem, 6vw, 3.25rem)"]);
  });
});
