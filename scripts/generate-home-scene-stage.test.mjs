import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { HOME_START_PATHS, manuscriptCardArt } from "../apps/web/src/domains/marketing/home-bands/home-bands-content.ts";
import { HOME_SCENE_STAGE_BUDGET, buildHomeSceneStage, checkHomeSceneStage, writeHomeSceneStage } from "./generate-home-scene-stage.mjs";

const { afterEach, describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIRST = "apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-first.generated.ts";
const LATE = "apps/web/src/domains/marketing/home-scene-reel/stage/home-scene-stage-late.generated.ts";
const START_CARDS = HOME_START_PATHS.flatMap(({ art }) => Object.values(manuscriptCardArt(art))).map((url) => "apps/web/public" + url);
const FINALE = [
  "apps/web/public/brand/home/finale-tall.svg",
  "apps/web/public/brand/home/finale-wide.svg",
];

const tempRoots = [];
afterEach(() => {
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop(), { recursive: true, force: true });
  }
});

function createTempRoot() {
  const root = mkdtempSync(join(tmpdir(), "home-scene-stage-"));
  tempRoots.push(root);
  return root;
}

function generateStage() {
  const root = createTempRoot();
  writeHomeSceneStage(root);
  return root;
}

describe("홈 원고 무대 생성기", () => {
  it("실제 생성 명령이 쓰는 열 파일이 --check와 바이트 예산을 통과한다", () => {
    const result = checkHomeSceneStage(generateStage());
    assert.deepEqual(result.problems, []);
    assert.deepEqual([...result.files.keys()].sort(), [FIRST, LATE, ...START_CARDS, ...FINALE].sort());
    assert.equal(result.sizes.length, 4);
    for (const size of result.sizes) assert.ok(size <= HOME_SCENE_STAGE_BUDGET.scene);
    assert.ok(result.scenesGzip <= HOME_SCENE_STAGE_BUDGET.scenesGzip);
  });

  it("저장소의 두 청크와 시작 카드가 생성기와 같고 빌드가 만드는 마무리 그림은 두 판이 함께 있다", () => {
    const { files } = buildHomeSceneStage();
    const finaleOnDisk = FINALE.filter((path) => existsSync(join(ROOT, path)));
    assert.ok([0, 2].includes(finaleOnDisk.length));
    for (const path of [FIRST, LATE, ...START_CARDS, ...finaleOnDisk]) {
      assert.equal(readFileSync(join(ROOT, path), "utf8"), files.get(path), path);
    }
  });

  it("--check는 마무리 그림의 누락과 변조를 각각 잡는다", () => {
    const root = generateStage();
    const [missing, changed] = FINALE;
    rmSync(join(root, missing));
    writeFileSync(join(root, changed), "<svg/>");
    assert.deepEqual(checkHomeSceneStage(root).problems.sort(), ["없음: " + missing, "생성기와 다름: " + changed].sort());
  });

  it("두 번 만들어도 바이트 하나 다르지 않다(결정적 출력)", () => {
    const first = buildHomeSceneStage().files;
    const second = buildHomeSceneStage().files;
    assert.deepEqual([...second.keys()], [...first.keys()]);
    for (const [path, body] of first) assert.equal(second.get(path), body, path);
  });

  it("홈 첫 청크에는 책상과 1장면만, 2~4장면은 늦은 청크에만 들어간다", () => {
    const files = buildHomeSceneStage().files;
    const first = files.get(FIRST) ?? "";
    const late = files.get(LATE) ?? "";
    assert.ok(first.includes("HOME_STAGE_DESK_INNER"));
    assert.ok(first.includes("HOME_STAGE_DRAW_INNER"));
    assert.ok(!first.includes("여기야"));
    // 1장면 끝 그림은 위 칸의 말풍선 하나와 손글씨 대사 한 줄로 "웹툰 원고"로 읽힌다.
    assert.ok(first.includes("좋아, 간다!"));
    assert.match(late, /panel:[\s\S]*story:[\s\S]*finish:/u);
    // 무대 마크업은 저장소 토큰만 쓴다. 원시 색·보라는 없다.
    for (const body of [first, late]) {
      assert.doesNotMatch(body, /oklch\(|#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/u);
      assert.doesNotMatch(body, /https?:\/\//u);
    }
    // 히어로는 이 늦은 청크를 동적 import로만 부른다.
    const stage = readFileSync(join(ROOT, "apps/web/src/domains/marketing/home-scene-reel/HomeSceneStage.tsx"), "utf8");
    assert.ok(stage.includes('import("./stage/home-scene-stage-late.generated")'));
    assert.doesNotMatch(stage, /^import[^\n]*home-scene-stage-late/mu);
  });

  it("시작 카드 여섯 장과 마무리 밴드 그림 두 장은 정적 파일이고 테마 변수 없이 무대와 같은 고정색을 박는다", () => {
    const root = generateStage();
    const cards = [...buildHomeSceneStage().files.keys()].filter((path) => path.endsWith(".svg"));
    assert.deepEqual(
      cards.filter((path) => path.includes("/manuscript-cards/")).map((path) => path.split("/").pop()).sort(),
      ["start-tall.svg", "start-wide.svg", "story-tall.svg", "story-wide.svg", "together-tall.svg", "together-wide.svg"],
    );
    // 마무리 밴드는 시작 카드와 다른 컷(완성본 휴대폰 화면)을 쓴다. 홈 전용 그림은 brand/home/ 아래에만 둔다.
    assert.deepEqual(
      cards.filter((path) => path.includes("/brand/home/")).map((path) => path.split("/").pop()).sort(),
      ["finale-tall.svg", "finale-wide.svg"],
    );
    assert.equal(cards.length, 8);
    const tokens = readFileSync(join(ROOT, "apps/web/src/domains/marketing/reference-creator-dashboard.css"), "utf8");
    for (const path of cards) {
      assert.equal(existsSync(join(root, path)), true, path);
      const svg = readFileSync(join(root, path), "utf8");
      // 글꼴 대체값(var(--font-*, …))만 남고 색 변수는 모두 값으로 풀려 있다.
      assert.doesNotMatch(svg.replace(/var\(--font-[a-z]+,[^)]*\)/gu, ""), /var\(--/u);
      assert.ok(svg.includes("oklch(0.955 0.012 85)"));
      assert.ok(svg.includes("oklch(0.17 0.01 60)"));
      assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org)/u);
    }
    // 시작 카드는 로그인·가입·소개 화면도 같은 파일을 쓰고, 마무리 그림은 영어 홈에도 나온다. 정적 판이라 언어를 바꿀 수 없으니
    // 한글 대사를 굽지 않는다(무대는 화면 언어로 대사를 넣는다). 마무리 그림은 시작 카드의 "여기야!" 컷을 되풀이하지 않는다.
    for (const path of cards.filter((card) => /\/(start|finale)-(wide|tall)\.svg$/u.test(card))) {
      assert.doesNotMatch(readFileSync(join(root, path), "utf8"), /[가-힣]/u, path);
    }
    assert.ok(tokens.includes("--home-stage-paper: oklch(0.955 0.012 85);"));
    assert.ok(tokens.includes("--home-stage-ink: oklch(0.17 0.01 60);"));
  });

  it("예전 AI 영상 자산과 그 생성 스크립트는 되살리지 않는다", () => {
    assert.equal(existsSync(join(ROOT, "apps/web/public/brand/home-scene-reel")), false);
    assert.equal(existsSync(join(ROOT, "scripts/generate-home-scene-reel-media.mjs")), false);
  });

  it("입력 해시 캐시 적중·동일 내용 스킵·변조 복구·check/force 우회를 지킨다", () => {
    const root = createTempRoot();
    const cacheFile = join(root, "cache-stamp.json");
    const initial = writeHomeSceneStage(root, { cacheFile });
    assert.equal(initial.skipped, false);
    assert.ok(initial.wrote.includes(FINALE[0]));

    const hit = writeHomeSceneStage(root, { cacheFile });
    assert.equal(hit.skipped, true);
    assert.equal(hit.reason, "cache-hit");
    assert.deepEqual(hit.wrote, []);

    const samplePath = join(root, FINALE[0]);
    const canonical = readFileSync(samplePath, "utf8");
    const past = new Date("2020-01-01T00:00:00.000Z");
    utimesSync(samplePath, past, past);
    rmSync(cacheFile);

    const unchanged = writeHomeSceneStage(root, { cacheFile });
    assert.equal(unchanged.skipped, false);
    assert.deepEqual(unchanged.wrote, []);
    assert.ok(unchanged.unchanged.includes(FINALE[0]));
    assert.equal(statSync(samplePath).mtimeMs, past.getTime());

    writeFileSync(samplePath, "<svg/>", "utf8");
    assert.ok(checkHomeSceneStage(root).problems.includes("생성기와 다름: " + FINALE[0]));

    const recovered = writeHomeSceneStage(root, { cacheFile });
    assert.equal(recovered.skipped, false);
    assert.ok(recovered.wrote.includes(FINALE[0]));
    assert.equal(readFileSync(samplePath, "utf8"), canonical);

    utimesSync(samplePath, past, past);
    const forced = writeHomeSceneStage(root, { force: true, cacheFile });
    assert.equal(forced.skipped, false);
    assert.equal(forced.reason, "forced");
    assert.ok(forced.wrote.includes(FINALE[0]));
    assert.ok(statSync(samplePath).mtimeMs > past.getTime());
  });
});
