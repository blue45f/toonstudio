// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../FeedbackPage.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("./feedback-community.css", import.meta.url), "utf8");

describe("FeedbackPage 쪽 머리 계약", () => {
  it("제목은 장면 머리 하나가 맡고, 낡은 히어로·설명 문단이 없다", () => {
    expect(page).toContain("<SceneHead");
    expect(page).not.toContain("<h1");
    expect(page).not.toContain("fb-hero");
    expect(css).not.toContain(".fb-hero");
  });

  it("목록 스켈레톤이 전역 skeleton(shimmer·reduced-motion)을 병기한다", () => {
    expect(page).toContain('className="fb-skeleton skeleton"');
  });
});
