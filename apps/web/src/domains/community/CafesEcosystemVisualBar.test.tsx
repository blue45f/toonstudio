// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CafesEcosystemVisualBar } from "./CafesEcosystemVisualBar";

import type { CommunityCafe } from "@/shared/lib/types";

function makeCafe(
  id: string,
  kind: CommunityCafe["kind"],
  visibility: CommunityCafe["visibility"],
  memberCount: number,
  postCount: number,
): CommunityCafe {
  return {
    id,
    slug: `cafe-${id}`,
    name: `Cafe ${id}`,
    description: "Club description",
    genre: "Fantasy",
    kind,
    visibility,
    joinPolicy: "open",
    postingPolicy: "members",
    tags: [],
    rules: [],
    memberCount,
    postCount,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ownerId: "owner-1",
    viewerRole: null,
    viewerCanManage: false,
    viewerCanPost: false,
  } as unknown as CommunityCafe;
}

afterEach(cleanup);

describe("CafesEcosystemVisualBar", () => {
  it("renders stacked club kind distribution SVG, audio brief toggle, and zero Hangul in English", () => {
    const cafes = [
      makeCafe("1", "work", "public", 120, 45),
      makeCafe("2", "creator", "private", 80, 15),
    ];

    const { container, rerender } = render(
      <CafesEcosystemVisualBar cafes={cafes} isEnglish={false} />,
    );

    const bar = screen.getByTestId("cafes-ecosystem-visual-bar");
    expect(bar.textContent).toContain("200");
    expect(bar.textContent).toContain("60");
    expect(container.querySelector("svg[viewBox='0 0 360 14']")).not.toBeNull();
    expect(bar.querySelector("[role='status']")).toBeNull();

    const btn = screen.getByTestId("cafes-ecosystem-audio-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    rerender(<CafesEcosystemVisualBar cafes={cafes} isEnglish />);
    expect(bar.textContent).toContain("Members");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });
});
