import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { careerRoleArt, lessonArt } from "./lesson-art";
import { LESSONS } from "./learning-content";
import { LEARNING_PATHS } from "./learning-paths";
import { WEBTOON_CAREER_ROLES } from "./learning-reference-data";

const onDisk = (src: string) => existsSync(resolve(__dirname, "../../../public", src.slice(1)));

describe("배우기 그림", () => {
  it("모든 강좌와 직무의 그림 파일이 실제로 있다", () => {
    expect([...LESSONS.map(lessonArt), ...WEBTOON_CAREER_ROLES.map((role) => careerRoleArt(role.id))].filter((src) => !onDisk(src))).toEqual([]);
  });

  it("직무마다 서로 다른 그림을 쓴다", () => {
    expect(new Set(WEBTOON_CAREER_ROLES.map((role) => careerRoleArt(role.id))).size).toBe(WEBTOON_CAREER_ROLES.length);
  });

  it.each(LEARNING_PATHS)("$title 안에서 같은 그림으로 다른 수업을 표시하지 않는다", (path) => {
    const art = LESSONS.filter((lesson) => path.lessonIds.includes(lesson.id)).map(lessonArt);
    expect(new Set(art).size).toBe(path.lessonIds.length);
  });
});
