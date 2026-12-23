import { describe, expect, it } from "vitest";

import { sceneMedia } from "@/shared/components/scene/scene-media";

import { MANUAL_ARTICLE_SCENES, manualLeadSection, splitManualStep } from "./manual-article-scenes";
import { MANUAL_ARTICLES } from "./studio-manual-data";

describe("매뉴얼 문서 그림 배정", () => {
  it("모든 문서에 쪽 머리 그림과 먼저 펼칠 따라 하기가 있고, 머리 그림에는 넓은 영상이 있다", () => {
    expect(Object.keys(MANUAL_ARTICLE_SCENES).sort()).toEqual(MANUAL_ARTICLES.map((article) => article.id).sort());
    for (const article of MANUAL_ARTICLES) {
      const scenes = MANUAL_ARTICLE_SCENES[article.id]!;
      expect(sceneMedia(scenes.head).clip?.wide, article.id).toBeTruthy();
      expect(manualLeadSection(article)?.steps?.length, article.id).toBeGreaterThan(0);
      if (scenes.lead) expect(manualLeadSection(article)?.id).toBe(scenes.lead);
    }
  });

  it("단계가 있는 섹션마다 단계 수만큼 장면이 있고, 한 섹션 안에서 같은 그림이 되풀이되지 않는다", () => {
    for (const article of MANUAL_ARTICLES) {
      const stepped = article.sections.filter((section) => section.steps?.length);
      const { steps } = MANUAL_ARTICLE_SCENES[article.id]!;
      expect(Object.keys(steps).sort(), article.id).toEqual(stepped.map((section) => section.id).sort());
      for (const section of stepped) {
        expect(steps[section.id]?.length, `${article.id}#${section.id}`).toBe(section.steps?.length);
        expect(steps[section.id], "쪽 머리 그림을 단계에서 되풀이하지 않는다").not.toContain(MANUAL_ARTICLE_SCENES[article.id]?.head);
        expect(new Set(steps[section.id]).size, `${article.id}#${section.id}`).toBe(section.steps?.length);
      }
    }
  });

  it("단계 이름을 떼어 내도 글자는 잃지 않는다", () => {
    expect(splitManualStep("채색: 밑색을 칠해요.")).toEqual({ name: "채색", body: "밑색을 칠해요." });
    expect(splitManualStep("브러시(B)를 골라요.")).toEqual({ name: null, body: "브러시(B)를 골라요." });
  });
});
