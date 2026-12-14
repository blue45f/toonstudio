import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { HOME_START_PATHS, manuscriptCardArt } from "../apps/web/src/domains/marketing/home-bands/home-bands-content.ts";
import { HOME_SCENE_STAGE_BUDGET, buildHomeSceneStage, checkHomeSceneStage, writeHomeSceneStage } from "./generate-home-scene-stage.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIRST = "apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-first.generated.ts";
const LATE = "apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-late.generated.ts";
const START_CARDS = HOME_START_PATHS.flatMap(({ art }) => Object.values(manuscriptCardArt(art))).map((url) => "apps/web/public" + url);
const FINALE = [
  "apps/web/public/brand/home/finale-tall.svg",
  "apps/web/public/brand/home/finale-wide.svg",
];

function generateStage({ onTestFinished }) {
  const root = mkdtempSync(join(tmpdir(), "home-scene-stage-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  writeHomeSceneStage(root);
  return root;
}

describe("홈 원고 무대 생성기", () => {
  it("실제 생성 명령이 쓰는 열 파일이 --check와 바이트 예산을 통과한다", (context) => {
    const result = checkHomeSceneStage(generateStage(context));
    expect(result.problems).toEqual([]);
    expect([...result.files.keys()].sort()).toEqual([FIRST, LATE, ...START_CARDS, ...FINALE].sort());
    expect(result.sizes).toHaveLength(4);
    for (const size of result.sizes) expect(size).toBeLessThanOrEqual(HOME_SCENE_STAGE_BUDGET.scene);
    expect(result.scenesGzip).toBeLessThanOrEqual(HOME_SCENE_STAGE_BUDGET.scenesGzip);
  });

  it("저장소의 두 청크와 시작 카드가 생성기와 같고 빌드가 만드는 마무리 그림은 두 판이 함께 있다", () => {
    const { files } = buildHomeSceneStage();
    const finaleOnDisk = FINALE.filter((path) => existsSync(join(ROOT, path)));
    expect([0, 2]).toContain(finaleOnDisk.length);
    for (const path of [FIRST, LATE, ...START_CARDS, ...finaleOnDisk]) {
      expect(readFileSync(join(ROOT, path), "utf8"), path).toBe(files.get(path));
    }
  });

  it("--check는 마무리 그림의 누락과 변조를 각각 잡는다", (context) => {
    const root = generateStage(context);
    const [missing, changed] = FINALE;
    rmSync(join(root, missing));
    writeFileSync(join(root, changed), "<svg/>");
    expect(checkHomeSceneStage(root).problems.sort()).toEqual(["없음: " + missing, "생성기와 다름: " + changed].sort());
  });

  it("두 번 만들어도 바이트 하나 다르지 않다(결정적 출력)", () => {
    const first = buildHomeSceneStage().files;
    const second = buildHomeSceneStage().files;
    expect([...second.keys()]).toEqual([...first.keys()]);
    for (const [path, body] of first) expect(second.get(path), path).toBe(body);
  });

  it("홈 첫 청크에는 책상과 1장면만, 2~4장면은 늦은 청크에만 들어간다", () => {
    const files = buildHomeSceneStage().files;
    const first = files.get(FIRST) ?? "";
    const late = files.get(LATE) ?? "";
    expect(first).toContain("HOME_STAGE_DESK_INNER");
    expect(first).toContain("HOME_STAGE_DRAW_INNER");
    expect(first).not.toContain("여기야");
    // 1장면 끝 그림은 위 칸의 말풍선 하나와 손글씨 대사 한 줄로 "웹툰 원고"로 읽힌다.
    expect(first).toContain("좋아, 간다!");
    expect(late).toMatch(/panel:[\s\S]*story:[\s\S]*finish:/u);
    // 무대 마크업은 저장소 토큰만 쓴다. 원시 색·보라는 없다.
    for (const body of [first, late]) {
      expect(body).not.toMatch(/oklch\(|#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/u);
      expect(body).not.toMatch(/https?:\/\//u);
    }
    // 히어로는 이 늦은 청크를 동적 import로만 부른다.
    const stage = readFileSync(join(ROOT, "apps/web/src/domains/marketing/home-scene-reel/HomeSceneStage.tsx"), "utf8");
    expect(stage).toContain('import("./stage/home-scene-stage-late.generated")');
    expect(stage).not.toMatch(/^import[^\n]*home-scene-stage-late/mu);
  });

  it("시작 카드 여섯 장과 마무리 밴드 그림 두 장은 정적 파일이고 테마 변수 없이 무대와 같은 고정색을 박는다", (context) => {
    const root = generateStage(context);
    const cards = [...buildHomeSceneStage().files.keys()].filter((path) => path.endsWith(".svg"));
    expect(cards.filter((path) => path.includes("/manuscript-cards/")).map((path) => path.split("/").pop()).sort()).toEqual([
      "start-tall.svg", "start-wide.svg", "story-tall.svg", "story-wide.svg", "together-tall.svg", "together-wide.svg",
    ]);
    // 마무리 밴드는 시작 카드와 다른 컷(완성본 휴대폰 화면)을 쓴다. 홈 전용 그림은 brand/home/ 아래에만 둔다.
    expect(cards.filter((path) => path.includes("/brand/home/")).map((path) => path.split("/").pop()).sort()).toEqual([
      "finale-tall.svg", "finale-wide.svg",
    ]);
    expect(cards).toHaveLength(8);
    const tokens = readFileSync(join(ROOT, "apps/web/src/domains/marketing/reference-creator-dashboard.css"), "utf8");
    for (const path of cards) {
      expect(existsSync(join(root, path)), path).toBe(true);
      const svg = readFileSync(join(root, path), "utf8");
      // 글꼴 대체값(var(--font-*, …))만 남고 색 변수는 모두 값으로 풀려 있다.
      expect(svg.replace(/var\(--font-[a-z]+,[^)]*\)/gu, "")).not.toMatch(/var\(--/u);
      expect(svg).toContain("oklch(0.955 0.012 85)");
      expect(svg).toContain("oklch(0.17 0.01 60)");
      expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/u);
    }
    // 시작 카드는 로그인·가입·소개 화면도 같은 파일을 쓰고, 마무리 그림은 영어 홈에도 나온다. 정적 판이라 언어를 바꿀 수 없으니
    // 한글 대사를 굽지 않는다(무대는 화면 언어로 대사를 넣는다). 마무리 그림은 시작 카드의 "여기야!" 컷을 되풀이하지 않는다.
    for (const path of cards.filter((card) => /\/(start|finale)-(wide|tall)\.svg$/u.test(card))) {
      expect(readFileSync(join(root, path), "utf8"), path).not.toMatch(/[가-힣]/u);
    }
    expect(tokens).toContain("--home-stage-paper: oklch(0.955 0.012 85);");
    expect(tokens).toContain("--home-stage-ink: oklch(0.17 0.01 60);");
  });

  it("예전 AI 영상 자산과 그 생성 스크립트는 되살리지 않는다", () => {
    expect(existsSync(join(ROOT, "apps/web/public/brand/home-scene-reel"))).toBe(false);
    expect(existsSync(join(ROOT, "scripts/generate-home-scene-reel-media.mjs"))).toBe(false);
  });
});
