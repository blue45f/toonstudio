import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { HOME_SCENE_STAGE_BUDGET, buildHomeSceneStage, checkHomeSceneStage } from "./generate-home-scene-stage.mjs";

describe("홈 원고 무대 생성기", () => {
  it("저장소의 산출물이 생성기 출력과 같고 바이트 예산 안이다(--check와 같은 판정)", () => {
    const result = checkHomeSceneStage();
    expect(result.problems).toEqual([]);
    expect(result.sizes).toHaveLength(4);
    for (const size of result.sizes) expect(size).toBeLessThanOrEqual(HOME_SCENE_STAGE_BUDGET.scene);
    expect(result.scenesGzip).toBeLessThanOrEqual(HOME_SCENE_STAGE_BUDGET.scenesGzip);
  });

  it("두 번 만들어도 바이트 하나 다르지 않다(결정적 출력)", () => {
    const first = buildHomeSceneStage().files;
    const second = buildHomeSceneStage().files;
    expect([...second.keys()]).toEqual([...first.keys()]);
    for (const [path, body] of first) expect(second.get(path), path).toBe(body);
  });

  it("홈 첫 청크에는 책상과 1장면만, 2~4장면은 늦은 청크에만 들어간다", () => {
    const files = buildHomeSceneStage().files;
    const first = files.get("apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-first.generated.ts") ?? "";
    const late = files.get("apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-late.generated.ts") ?? "";
    expect(first).toContain("HOME_STAGE_DESK_INNER");
    expect(first).toContain("HOME_STAGE_DRAW_INNER");
    expect(first).not.toContain("여기야");
    expect(late).toMatch(/panel:[\s\S]*story:[\s\S]*finish:/u);
    // 무대 마크업은 저장소 토큰만 쓴다. 원시 색·보라는 없다.
    for (const body of [first, late]) {
      expect(body).not.toMatch(/oklch\(|#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/u);
      expect(body).not.toMatch(/https?:\/\//u);
    }
    // 히어로는 이 늦은 청크를 동적 import로만 부른다.
    const stage = readFileSync("apps/web/src/domains/marketing/home-scene-reel/HomeSceneStage.tsx", "utf8");
    expect(stage).toContain('import("./stage/home-scene-stage-late.generated")');
    expect(stage).not.toMatch(/^import[^\n]*home-scene-stage-late/mu);
  });

  it("시작 카드 SVG 여섯 장은 정적 파일이고 테마 변수 없이 무대와 같은 고정색을 박는다", () => {
    const cards = [...buildHomeSceneStage().files.keys()].filter((path) => path.endsWith(".svg"));
    expect(cards.map((path) => path.split("/").pop()).sort()).toEqual([
      "start-tall.svg", "start-wide.svg", "story-tall.svg", "story-wide.svg", "together-tall.svg", "together-wide.svg",
    ]);
    const tokens = readFileSync("apps/web/src/domains/marketing/reference-creator-dashboard.css", "utf8");
    for (const path of cards) {
      expect(existsSync(path), path).toBe(true);
      const svg = readFileSync(path, "utf8");
      // 글꼴 대체값(var(--font-*, …))만 남고 색 변수는 모두 값으로 풀려 있다.
      expect(svg.replace(/var\(--font-[a-z]+,[^)]*\)/gu, "")).not.toMatch(/var\(--/u);
      expect(svg).toContain("oklch(0.955 0.012 85)");
      expect(svg).toContain("oklch(0.17 0.01 60)");
      expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/u);
    }
    expect(tokens).toContain("--home-stage-paper: oklch(0.955 0.012 85);");
    expect(tokens).toContain("--home-stage-ink: oklch(0.17 0.01 60);");
  });

  it("예전 AI 영상 자산과 그 생성 스크립트는 되살리지 않는다", () => {
    expect(existsSync("apps/web/public/brand/home-scene-reel")).toBe(false);
    expect(existsSync("scripts/generate-home-scene-reel-media.mjs")).toBe(false);
  });
});
