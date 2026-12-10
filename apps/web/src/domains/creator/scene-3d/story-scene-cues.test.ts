import { describe, expect, it } from "vitest";
import { buildTgToTdExportPackage, splitTgStoryIntoCuts } from "../ai/story-cut-splitter-suite";
import { parseStorySceneHash, storySceneHref } from "./story-scene-cues";
import { buildStoryBackdrop, buildStoryCamera, buildStoryCast, buildStoryLighting } from "../bg3d/studio-bg3d-story-cues";

function source(text: string) {
  return buildTgToTdExportPackage("private-work-a", "초안 제목", splitTgStoryIntoCuts(text).cuts).cuts;
}

describe("스토리즈에서 3D 연출로 전달", () => {
  it("본문이나 인물명을 보내지 않고 실제 컷별 카메라, 배치, 조명을 만든다", () => {
    const href = storySceneHref(source("나래: 미소를 보인다.\n-----\n나래: 밤의 도시를 달려간다.\n지수: 기다려!"));
    if (!href) throw new Error("연출 링크 누락");
    expect(href).toMatch(/^\/studio\/bg3d#story-cues-v1=[0-9]{18}$/u);
    const url = new URL(href, "https://example.org");
    const cuts = parseStorySceneHash(url.hash);
    const a = cuts?.[0]; const b = cuts?.[1];
    if (!a || !b) throw new Error("두 컷 중 누락");
    expect(a).toMatchObject({ expression: "joy", pose: "talk", cast: 1, shotSize: "CloseUpShot" });
    expect(b).toMatchObject({ light: "Spot", backdrop: "urban", pose: "dash", cast: 2, angle: "LowAngle" });
    expect(buildStoryCamera(a).fovDegrees).toBe(7);
    expect(buildStoryCamera(b).fovDegrees).toBe(100);
    const actors = buildStoryCast(b);
    expect(actors.length).toBeGreaterThan(2);
    expect(new Set(actors.map((item) => item.id)).size).toBe(actors.length);
    const heads = actors.filter((p) => p.name === "Stylized_Head_Cranium");
    expect(heads).toHaveLength(2);
    expect(heads[0]?.position[0]).not.toEqual(heads[1]?.position[0]);
    expect(buildStoryBackdrop(b).every((part) => part.position[2] < 0)).toBe(true);
    expect(buildStoryLighting(b).ambientIntensity).toBeLessThan(buildStoryLighting(a).ambientIntensity ?? 0);
  });

  it("잘못된 값, 섞인 명령 및 비어 있거나 과도하게 긴 전달을 거부한다", () => {
    const prefix = "#story-cues-v1=";
    for (const invalid of ["", "000000000", "000000005", "999999991", "000000001&mode=other", "000000001".repeat(61)]) {
      expect(parseStorySceneHash(prefix + invalid)).toBeNull();
    }
    const rows = source(Array.from({ length: 61 }, () => "한 컷").join("\n-----\n"));
    expect(storySceneHref(rows)).toBeNull();
    expect(storySceneHref(rows.slice(0, 60))).toBeTruthy();
    expect(storySceneHref(rows.map((cut) => ({ ...cut, storyboardContent: "  " })).slice(0, 1))).toBeNull();
  });
});
