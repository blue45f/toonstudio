import { describe, expect, it } from "vitest";

import { challengeScene } from "./challenge-scenes";

describe("challengeScene", () => {
  it("주제에 맞는 장면을 고르고, 제목을 설명보다 먼저 본다", () => {
    expect(challengeScene({ slug: "rainy-day", title: "비 오는 날", theme: "우산 속 두 사람" })).toBe("umbrella");
    expect(challengeScene({ slug: "midnight-snack", title: "한밤의 야식툰", theme: "먹는 장면이 한 컷 이상" })).toBe("cafe");
    expect(challengeScene({ slug: "first-meeting-4cut", title: "첫 만남 4컷", theme: null })).toBe("pair");
  });

  it("짝이 없으면 같은 챌린지에 언제나 같은 장면을 준다", () => {
    const free = { slug: "free-theme", title: "자유 주제", theme: "" };
    expect(challengeScene(free)).toBe(challengeScene(free));
    expect(["draw", "story", "fest", "pinboard"]).toContain(challengeScene(free));
  });
});
