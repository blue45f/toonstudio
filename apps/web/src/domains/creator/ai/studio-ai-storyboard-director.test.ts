import { describe, expect, it, vi } from "vitest";

import { WebtoonScrollPacingSimulator } from "../assistant/webtoon-scroll-pacing-simulator";
import { TENSION_MAP_CONFIG } from "../assistant/webtoon-tension-map";

import { loadEffectiveStudioAiSettings } from "./studio-ai-settings";
import {
  analyzeRoughSketchIntent,
  bindLoraJobAsArtistStyle,
  StudioAiStoryboardDirector,
} from "./studio-ai-storyboard-director";
import {
  blendArtistStyleModels,
  buildArtistStyleDnaProfile,
  BUILTIN_ARTIST_STYLE_PRESET_LABELS,
  BUILTIN_ARTIST_STYLE_PRESETS,
} from "./studio-artist-style-dna";
import { createStudioLoraJobRecord } from "./studio-lora-training";
import {
  analyzeFreehandRoughSketchStrokes,
  renderRoughSketchStrokesSvgPaths,
  ROUGH_SKETCH_STROKE_TEMPLATES,
} from "./studio-rough-sketch-analyzer";

describe("StudioAiStoryboardDirector", () => {
  const director = new StudioAiStoryboardDirector();

  it("handles empty script gracefully", () => {
    const res = director.direct("");
    expect(res.totalCuts).toBe(0);
    expect(res.cuts).toEqual([]);
  });

  it("parses lines into structured cuts with shot scales and emotions", () => {
    const script = `
주인공이 분노하며 "이건 절대 용서 못 해!"라고 외치며 검을 뽑는다.
적의 흔들리는 눈빛과 경악하는 표정.
뒤에서 몰래 다가오며 칼을 겨누는 마지막 결전.
    `;

    const res = director.direct(script);

    expect(res.totalCuts).toBe(3);
    expect(res.cuts[0].dialogue).toBe("이건 절대 용서 못 해!");
    expect(res.cuts[0].emotion).toBe("rage");
    expect(res.cuts[0].shotScale).toBe("full-shot");

    expect(res.cuts[1].emotion).toBe("shock");
    expect(res.cuts[1].shotScale).toBe("extreme-close-up");

    // The action branch sets exactly 1.5, so a strict > could never pass; the
    // intent is that an action cut is taller than the 1.0 baseline.
    expect(res.cuts[2].panelHeightRatio).toBeGreaterThanOrEqual(1.5);
    // 읽는 시간은 잴 수 없으니 대사와 나레이션의 글자 수만 센다.
    expect(res.dialogueCharCount).toBe("이건 절대 용서 못 해!".length);
  });

  it("does not mistake the adjective 검은 for a sword action", () => {
    const res = director.direct(
      "검은 고양이가 창가에 조용히 앉아 있다.\n주인공이 문을 닫는다."
    );

    expect(res.cuts[0]?.emotion).toBe("calm");
    expect(res.cuts[0]?.shotScale).toBe("medium-shot");
  });

  it.each([
    "겨울옷을 입은 민지.", "준호가 거울을 본다.", "울타리 너머로 개가 짖는다.", "둘이 잘 어울린다.", "종이 울린다.",
    "머리칼을 쓸어 넘긴다.", "점검이 끝났다.", "주먹밥을 먹는다.", "창밖을 바라보며 커피를 마신다.", "비웃는 준호.", "미소년이 걸어온다.",
  ])("'%s'은 감정이나 싸움으로 읽지 않는다", (line) => {
    const cut = director.direct(`민지가 앉는다.\n${line}\n민지가 일어난다.`).cuts[1];
    expect(cut).toMatchObject({ emotion: "calm", shotScale: "medium-shot", cameraAngle: "eye-level", panelHeightRatio: 1 });
    expect(cut?.suggestedSfx).toBeUndefined();
  });

  it.each([
    ["민지가 운다.", { emotion: "sorrow", shotScale: "close-up", cameraAngle: "high-angle", beatKind: "dialogue" }],
    ["엉엉 우는 아이.", { emotion: "sorrow", shotScale: "close-up", suggestedSfx: "주룩주룩" }],
    ["슬픈 얼굴의 준호.", { emotion: "sorrow", suggestedSfx: undefined }],
    ["놀란 민지.", { emotion: "shock", shotScale: "extreme-close-up", beatKind: "reaction" }],
    ["화난 준호.", { emotion: "rage", shotScale: "close-up", cameraAngle: "eye-level", beatKind: "reaction", suggestedSfx: undefined }],
    ["민지가 준호를 때린다.", { emotion: "rage", shotScale: "full-shot", cameraAngle: "low-angle", beatKind: "action", suggestedSfx: "퍽" }],
    ["준호가 검을 뽑는다.", { emotion: "rage", beatKind: "action", suggestedSfx: "챙" }],
    ["건물이 폭발한다.", { beatKind: "action", suggestedSfx: "콰앙" }],
    ["경찰이 총을 겨눈다.", { emotion: "shock", shotScale: "medium-shot", cameraAngle: "low-angle", suggestedSfx: undefined }],
    ["민지가 골목을 달린다.", { emotion: "calm", shotScale: "full-shot", beatKind: "action", suggestedSfx: "타다닥" }],
    ["민지가 울면서 달린다.", { emotion: "sorrow", shotScale: "full-shot", beatKind: "action" }],
    ["차가운 눈빛으로 노려본다.", { emotion: "rage", shotScale: "extreme-close-up" }],
    ["민지가 굳게 다짐한다.", { emotion: "determination", shotScale: "medium-shot" }],
    ["입술을 깨문 준호.", { emotion: "calm", shotScale: "extreme-close-up", suggestedSfx: undefined }],
    ["She is crying.", { emotion: "sorrow", shotScale: "close-up", suggestedSfx: "SOB" }],
  ])("'%s'은 적힌 감정과 동작대로 읽는다", (line, expected) => {
    const cut = director.direct(`민지가 앉는다.\n${line}\n민지가 일어난다.`).cuts[1];
    expect({ ...cut, suggestedSfx: cut?.suggestedSfx }).toMatchObject(expected);
  });

  it("대사에 나온 낱말로 동작을 정하지 않고, 지문에 감정이 없을 때만 대사에서 감정을 찾는다", () => {
    const read = (line: string) => director.direct(`민지가 앉는다.\n${line}\n민지가 일어난다.`).cuts[1];
    expect(read("민지: 어제 또 싸웠어?")).toMatchObject({ emotion: "calm", shotScale: "medium-shot", beatKind: "dialogue" });
    expect(read('민지가 묻는다. "누가 때렸어?"')).toMatchObject({ emotion: "calm", shotScale: "medium-shot" });
    expect(read("민지: 정말 행복해!")).toMatchObject({ emotion: "joy", suggestedSfx: undefined });
    expect(read('준호가 웃는다. "나 지금 화났어."')).toMatchObject({ emotion: "joy" });
    expect(read("나레이션: 그날 모두가 울었다.")).toMatchObject({ emotion: "sorrow", suggestedSfx: undefined });
    // 이름표 뒤에 적었어도 지문처럼 끝난 글은 그림을 적은 글이다.
    expect(read("준호: 주먹을 휘두른다!")).toMatchObject({ emotion: "rage", shotScale: "full-shot", beatKind: "action" });
    expect(read("민지: 놀라서 눈빛이 흔들린다!")).toMatchObject({ emotion: "shock", shotScale: "extreme-close-up" });
  });

  it("장면이 바뀐다는 말은 지문과 나레이션에서만 찾는다", () => {
    const read = (line: string) => director.direct(`민지가 앉는다.\n${line}\n민지가 일어난다.`).cuts[1]?.beatKind;
    expect(read("[잠시 후] 민지가 돌아온다.")).toBe("transition");
    expect(read("나레이션: 다음 날.")).toBe("transition");
    expect(read("민지: 다음 날 보자.")).toBe("dialogue");
    expect(read("민지가 영화 한편을 고른다.")).toBe("dialogue");
  });

  it("마지막 컷은 길게만 잡고, 적지 않은 감정이나 효과음을 붙이지 않는다", () => {
    const { cuts } = director.direct("민지가 앉는다.\n민지가 잠든다.");
    expect(cuts[1]).toMatchObject({ emotion: "calm", shotScale: "medium-shot", cameraAngle: "eye-level", beatKind: "reveal", panelHeightRatio: 1.8 });
    expect(cuts[1]?.suggestedSfx).toBeUndefined();
    // 한 줄만 쓴 대본은 아직 마지막 컷이 아니다.
    expect(director.direct("민지가 잠든다.").cuts[0]?.panelHeightRatio).toBe(1);
  });

  it("처음이나 장면이 바뀌는 컷에 장소가 나오면 넓게 잡는다", () => {
    const { cuts } = director.direct("겨울 거리를 민지가 걷는다.\n학교 옥상에 선 준호.\n다음 날, 텅 빈 교실.\n민지가 앉는다.");
    expect(cuts.map((cut) => cut.shotScale)).toEqual(["long-shot", "medium-shot", "long-shot", "medium-shot"]);
    expect(cuts[0]?.creatorCoachingTip).toContain("장소");
    expect(director.direct("민지: 교실로 가자.").cuts[0]?.shotScale).toBe("medium-shot");
    expect(director.direct("[클로즈업] 거리에 떨어진 편지.").cuts[0]?.shotScale).toBe("close-up");
  });

  it("extracts speaker dialogue without leaking lettering into image prompts", () => {
    const res = director.direct('민서: "오늘은 여기까지 하자."');
    const cut = res.cuts[0];

    expect(cut?.dialogue).toBe("오늘은 여기까지 하자.");
    expect(cut?.backgroundPrompt).not.toContain("오늘은 여기까지 하자");
    expect(cut?.backgroundPrompt).toContain("no speech bubbles");
    expect(cut?.backgroundPrompt).toContain("no readable text");
  });

  it("interprets explicit stage direction tags and narration markers accurately", () => {
    const script = [
      "[버즈아이] [하이앵글] 무너진 성벽 위에서 내려다본 전장 전체 풍경. (나레이션: 모든 것이 끝난 밤이었다.) 장면 전환.",
      '[익스트림 클로즈업] [더치] 주인공의 떨리는 동공. "설마... 살아있었나?"',
    ].join("\n");

    const res = director.direct(script);
    expect(res.totalCuts).toBe(2);
    expect(res.cuts[0]?.shotScale).toBe("birds-eye");
    expect(res.cuts[0]?.cameraAngle).toBe("high-angle");
    expect(res.cuts[0]?.narration).toBe("모든 것이 끝난 밤이었다.");
    expect(res.cuts[0]?.beatKind).toBe("transition");
    expect(res.cuts[1]?.shotScale).toBe("extreme-close-up");
    expect(res.cuts[1]?.cameraAngle).toBe("dutch-tilt");
    expect(res.cuts[1]?.dialogue).toBe("설마... 살아있었나?");
  });

  it("keeps appended [ ] stage directions out of dialogue and narration, and reads shot words only as whole words", () => {
    // 줄 끝에 붙인 연출 지문의 영문(s-curve·focus)이 클로즈업으로, 동작 묘사의 '얼굴'이 명시한 샷을 덮지 않는다.
    const appended = director.direct(
      [
        "유적 입구에 두 사람이 선다. [스크롤 호흡 160px · s-curve-optimal]",
        "카엘: 뒤를 봐. [풀 샷 로우 앵글, 카엘이 얼굴을 들어 바라보고 말풍선은 오른쪽 위]",
        "횃불이 꺼진다. [바스트 샷, 인물 focus, \"뒤를 봐\" 말풍선 위치 확인 (나레이션 박스는 좌상단)]",
        "[CU] 떨리는 손",
      ].join("\n"),
    );
    const [entrance, kael, torch, hand] = appended.cuts;
    expect(entrance?.shotScale).toBe("medium-shot");
    expect(kael?.speaker).toBe("카엘");
    expect(kael?.dialogue).toBe("뒤를 봐.");
    expect(kael?.shotScale).toBe("full-shot");
    expect(kael?.cameraAngle).toBe("low-angle");
    expect(torch?.dialogue).toBeUndefined();
    expect(torch?.narration).toBeUndefined();
    expect(torch?.shotScale).toBe("medium-shot");
    expect(hand?.shotScale).toBe("close-up");

    // 감정·비트는 지시를 포함한 줄 전체로 판정하던 기존 규칙을 지킨다([잠시 후]만 쓴 줄은 장면 전환 컷).
    const transition = director.direct(["카엘: 뒤를 봐.", "[잠시 후]", "횃불이 꺼진다."].join("\n"));
    expect(transition.cuts[1]?.beatKind).toBe("transition");
    expect(transition.cuts[1]?.dialogue).toBeUndefined();
  });

  it("keeps [ ] inside quoted dialogue, the speaker of a directive-only line, and standard compound shot abbreviations", () => {
    // 따옴표 안의 [ ](시스템창·스킬 이름)는 대사이고, 따옴표 밖의 [ ]만 연출 지시다.
    const quoted = director.direct(
      [
        `시스템: "[퀘스트를 완료했습니다]"`,
        `카엘: "[블링크]!" [CU]`,
        `카엘: "그건 [금지된 마법]이야"`,
      ].join("\n"),
    );
    expect(quoted.cuts[0]?.dialogue).toBe("[퀘스트를 완료했습니다]");
    expect(quoted.cuts[1]?.dialogue).toBe("[블링크]!");
    expect(quoted.cuts[1]?.shotScale).toBe("close-up");
    expect(quoted.cuts[2]?.dialogue).toBe("그건 [금지된 마법]이야");

    // '이름: [지시]'는 대사가 없지만 화자는 그 인물이다.
    const silent = director.direct(["카엘: [침묵]", `리아: "왜?"`, "횃불이 꺼진다."].join("\n"));
    expect(silent.cuts[0]?.speaker).toBe("카엘");
    expect(silent.cuts[0]?.dialogue).toBeUndefined();

    // MCU·XCU·ELS·MLS 같은 표준 복합 약어도 명시 지시로 읽는다.
    const compound = director.direct(
      ["도입 컷", "[MCU] 카엘의 얼굴", "[XCU] 눈동자", "[ELS] 폐허가 된 도시", "[MLS] 두 사람", "[BCU] 입술", "마지막 컷"].join("\n"),
    );
    expect(compound.cuts.slice(1, 6).map((cut) => cut.shotScale)).toEqual([
      "close-up",
      "extreme-close-up",
      "long-shot",
      "long-shot",
      "close-up",
    ]);
  });

  it("analyzes rough sketch presets and custom stroke boxes to infer shot scale, camera angle, and speech bubble reserve", () => {
    const presetIntent = analyzeRoughSketchIntent({
      presetId: "diagonal-action",
      sketchNote: "우상단에서 좌하단으로 베어 내리는 대각선 검기",
    });
    expect(presetIntent.shotScale).toBe("full-shot");
    expect(presetIntent.cameraAngle).toBe("dutch-tilt");
    expect(presetIntent.compositionGuide).toContain("우상단에서 좌하단으로 베어 내리는 대각선 검기");

    const customIntent = analyzeRoughSketchIntent({
      focalPoint: { x: 0.5, y: 0.2 },
      boxes: [
        { x: 0.1, y: 0.1, width: 0.8, height: 0.8, role: "subject" },
        { x: 0.05, y: 0.05, width: 0.6, height: 0.25, role: "speech-zone" },
      ],
    });
    expect(customIntent.shotScale).toBe("extreme-close-up");
    expect(customIntent.cameraAngle).toBe("low-angle");
    expect(customIntent.reserveSpeechRatioBoost).toBeGreaterThan(0);
  });

  it("binds artist style LoRA models and injects style traits into storyboard cuts and global K-webtoon readiness", () => {
    const completedStyleJob = {
      ...createStudioLoraJobRecord({
        id: "lora-style-1",
        characterLabel: "수묵 느와르 작가체",
        triggerWord: "inknoir",
        kind: "style",
        providerRequestId: "req-style-1",
        statusUrl: null,
        responseUrl: null,
        trainingImageCount: 10,
        artistOwnershipConfirmed: true,
        styleTraits: {
          lineWeight: "brush",
          shadingMode: "hatching",
          paletteMood: "noir",
        },
      }),
      status: "completed" as const,
      loraFileUrl: "https://cdn.example/inknoir.safetensors",
    };

    const styleBinding = bindLoraJobAsArtistStyle(completedStyleJob);
    const res = director.direct(
      '비 내리는 옥상 끝에서 주인공이 검을 고쳐 쥔다. "여기서 끝낸다."',
      {
        artistStyle: styleBinding,
        defaultSketch: {
          presetId: "low-horizon-hero",
          sketchNote: "달빛을 등진 역광 로우앵글",
        },
        targetLocale: "en",
      }
    );

    expect(res.appliedArtistStyle?.artistLabel).toBe("수묵 느와르 작가체");
    expect(res.cuts[0]?.imagePrompt).toContain("inknoir");
    expect(res.cuts[0]?.imagePrompt).toContain("expressive calligraphy brush strokes");
    expect(res.cuts[0]?.imagePrompt).toContain("worm's-eye view, low angle");
    expect(res.cuts[0]?.artistLoraFileUrl).toBe("https://cdn.example/inknoir.safetensors");
    expect(res.cuts[0]?.sketchIntentApplied).toBe(true);
    expect(res.cuts[0]?.cameraAngle).toBe("low-angle");
  });

  it("고른 구도는 대본에 샷이나 앵글을 적지 않은 컷에만 쓴다", () => {
    const script = "민지가 창밖을 본다.\n[클로즈업] 민지의 손.\n[하이 앵글] 텅 빈 교실.";
    const [free, shotOnly, angleOnly] = director.direct(script, { defaultSketch: { presetId: "low-horizon-hero" } }).cuts;
    expect(free).toMatchObject({ shotScale: "worms-eye", cameraAngle: "low-angle", sketchIntentApplied: true });
    expect(free?.compositionGuide).toContain("heroic silhouette");

    // 적어 둔 컷은 구도를 고르기 전과 똑같다. 그림 프롬프트에 다른 구도의 설명이 섞이지 않는다.
    const [, shotBefore, angleBefore] = director.direct(script).cuts;
    expect(shotOnly).toEqual(shotBefore);
    expect(angleOnly).toEqual(angleBefore);
    expect(free?.creatorCoachingTip).not.toContain("스케치 의도");
  });

  it("supports rough-sketch-only storyboard generation without script text", () => {
    const res = director.directFromSketchOnly({
      presetId: "split-reaction",
      sketchNote: "두 인물의 엇갈리는 시선 분할 컷",
    });

    expect(res.totalCuts).toBe(1);
    expect(res.cuts[0]?.sketchIntentApplied).toBe(true);
    expect(res.cuts[0]?.shotScale).toBe("extreme-close-up");
    expect(res.cuts[0]?.compositionGuide).toContain("tight macro crop");
  });

  it("converts directed storyboard cuts into StudioStoryBeat[] and StudioStoryboardPlan", () => {
    const directed = director.direct(
      [
        "거대한 성문이 열리며 병사들이 쏟아져 나온다.",
        '주인공: "모두 대형을 유지해!"',
        "마지막 순간 하늘에서 번개가 내려꽂힌다!",
      ].join("\n")
    );

    const beats = director.toStudioStoryBeats(directed);
    expect(beats).toHaveLength(3);
    expect(beats[0]?.id).toBe("directed-beat-1");

    const plan = director.toStudioStoryboardPlan(directed);
    expect(plan.shots.length).toBeGreaterThanOrEqual(3);
    expect(plan.shots[0]?.beatId).toBe("directed-beat-1");
  });

  it("컷 사이 여백은 시간이나 장소가 바뀌기 앞에서 가장 넓고, 앱의 스크롤 점검에서도 좁다는 말이 나오지 않는다", () => {
    const directed = director.direct("민지가 창밖을 본다.\n준호가 주먹을 날린다!\n다음 날, 텅 빈 교실.\n문이 닫힌다.");
    expect(directed.cuts.map(({ scrollGapAfterPx }) => scrollGapAfterPx)).toEqual([300, 600, 300, 400]);

    let bottomY = 0;
    const panels = director.toStudioStoryboardPlan(directed).shots.map((shot) => {
      const topY = bottomY;
      bottomY = topY + shot.estimatedHeightPx + shot.scrollGapAfterPx;
      return { id: shot.id, topY, bottomY: topY + shot.estimatedHeightPx, heightPx: shot.estimatedHeightPx };
    });
    expect(new WebtoonScrollPacingSimulator().analyze(panels, bottomY).beats.map(({ beatType }) => beatType)).toEqual([
      "dialogue-beat", "scene-transition", "dialogue-beat",
    ]);
  });

  it("동작 컷의 조언은 콘티가 정한 여백과 반대로 말하지 않는다", () => {
    const [punch, next] = director.direct("준호가 주먹을 날린다!\n민지가 쓰러진다.").cuts;
    expect(punch!.scrollGapAfterPx).toBeLessThan(next!.scrollGapAfterPx);
    expect(punch!.creatorCoachingTip).not.toMatch(/여백을 넓혀/u);
    expect(punch!.creatorCoachingTip).toMatch(/가까이 붙여/u);
  });

  it("작화 계획의 컷 높이와 여백은 콘티가 정한 값을 따른다", () => {
    const directed = director.direct("준호가 주먹을 날린다!\n민지가 창밖을 본다.\n문이 닫힌다.", {
      sketches: [null, { presetId: "diagonal-action" }],
    });
    const plan = director.toStudioStoryboardPlan(directed);
    expect(plan.shots.map(({ estimatedHeightPx }) => estimatedHeightPx)).toEqual(
      directed.cuts.map(({ panelHeightRatio }) => Math.round(panelHeightRatio * TENSION_MAP_CONFIG.plan.referencePanelHeightPx)),
    );
    expect(plan.shots.map(({ scrollGapAfterPx }) => scrollGapAfterPx)).toEqual(directed.cuts.map(({ scrollGapAfterPx }) => scrollGapAfterPx));
    expect(plan.estimatedCanvasHeightPx).toBe(
      plan.shots.reduce((sum, { estimatedHeightPx, scrollGapAfterPx }) => sum + estimatedHeightPx + scrollGapAfterPx, 0),
    );
  });

  it("builds style prompt profiles, blends two styles by prompt weight, and puts both trigger words in every cut prompt", () => {
    const primary = BUILTIN_ARTIST_STYLE_PRESETS[0]!;
    const secondary = BUILTIN_ARTIST_STYLE_PRESETS[2]!;

    // 내장 프리셋은 학습 모델이 아니라 화풍 프롬프트 묶음이다 — 표시 문구 표와 데이터 이름이 같고 "프리셋"으로 끝난다.
    for (const preset of BUILTIN_ARTIST_STYLE_PRESETS) {
      expect(preset.artistLabel.endsWith("프리셋")).toBe(true);
      expect(BUILTIN_ARTIST_STYLE_PRESET_LABELS[preset.modelId ?? ""]?.[1]).toBe(preset.artistLabel);
    }

    const dna = buildArtistStyleDnaProfile(primary);
    expect(dna.recommendedLoraScale).toBeGreaterThan(0.5);
    expect(dna.positiveStylePrompt.length).toBeGreaterThan(10);
    expect(dna.summaryKo).not.toContain("권장");

    const blended = blendArtistStyleModels(primary, secondary, {
      primaryWeight: 0.7,
      secondaryWeight: 0.3,
    });
    expect(blended.triggerWord).toContain(primary.triggerWord);
    expect(blended.triggerWord).toContain(secondary.triggerWord);
    expect(blended.artistLabel).toContain("70:30");

    const directed = director.direct(
      '주인공이 분노하며 검을 뽑는다. "물러서라!"\n적장이 차갑게 미소 짓는다.',
      { artistStyle: blended }
    );
    for (const cut of directed.cuts) expect(cut.imagePrompt).toContain(blended.triggerWord);
  });

  it("카드에 보이는 샷·앵글·감정이 그림 프롬프트에도 들어간다", () => {
    const prompt = (line: string) => director.direct(line).cuts[0]!.imagePrompt;
    expect(prompt("민지가 운다.")).toMatch(/^close-up, high angle, mood of sorrow, .*민지가 운다, /u);
    expect(prompt("준호가 주먹을 날린다!")).toMatch(/^full shot, low angle, mood of rage, /u);
    expect(prompt("[익스트림 클로즈업, 더치 앵글] 민지의 손.")).toMatch(/^extreme close-up, dutch tilt, /u);
    // 평온한 컷에는 감정을 지어 넣지 않는다.
    expect(prompt("민지가 문을 연다.")).toMatch(/^medium shot, eye level, Webtoon panel/u);
    // 샷과 앵글을 따로 적는 곳(회차 제작)과 겹치지 않게 배경 프롬프트에는 넣지 않는다.
    expect(director.direct("민지가 운다.").cuts[0]!.backgroundPrompt).not.toMatch(/close-up|angle|mood/u);
  });

  it("위나 아래에서 보는 샷만 적으면 앵글도 그 방향으로 맞춘다", () => {
    const [above, below, written] = director.direct("[버즈아이] 텅 빈 광장.\n[웜즈아이] 탑을 올려다본다.\n[버즈아이, 더치 앵글] 무너진 성벽.").cuts;
    expect(above).toMatchObject({ shotScale: "birds-eye", cameraAngle: "high-angle" });
    expect(above!.imagePrompt).toMatch(/^bird's-eye view, high angle, /u);
    expect(below).toMatchObject({ shotScale: "worms-eye", cameraAngle: "low-angle" });
    expect(written).toMatchObject({ shotScale: "birds-eye", cameraAngle: "dutch-tilt" });
  });

  it("긴 장면 글도 자르지 않고, 여럿이 나오는 장면을 한 사람으로 단정하지 않는다", () => {
    const scene = "비가 그친 뒤 노을이 내려앉은 오래된 항구에서 민지와 준호와 두 아이가 낡은 나무 부두 끝에 나란히 앉아 돌아오지 않는 배를 기다리며 말없이 손을 흔들고, 멀리 등대에 불이 켜진다";
    const { imagePrompt } = director.direct(`${scene}.`).cuts[0]!;
    expect([...scene].length).toBeGreaterThan(80);
    expect(imagePrompt).toContain(scene);
    expect(imagePrompt).not.toMatch(/single/u);
    // 장소부터 보여 주는 컷은 인물을 작게 둔다.
    expect(director.direct("텅 빈 교실.").cuts[0]!.imagePrompt).toContain("small figures");
  });

  it("analyzes freehand 2D rough sketch strokes to infer camera angles, motion vectors, and SVG paths", () => {
    const slashTemplate = ROUGH_SKETCH_STROKE_TEMPLATES[0]!;
    const analysis = analyzeFreehandRoughSketchStrokes(
      slashTemplate.strokes,
      "강렬한 대각선 참격"
    );

    expect(analysis.motionAngleDeg).not.toBeNull();
    expect(analysis.roughSketchInput.motionVector).toBe("diagonal-slash");
    expect(analysis.detectedPresetId).toBe("diagonal-action");
    expect(analysis.confidenceScore).toBeGreaterThanOrEqual(70);

    const svgPaths = renderRoughSketchStrokesSvgPaths(slashTemplate.strokes, {
      width: 300,
      height: 400,
    });
    expect(svgPaths.length).toBe(slashTemplate.strokes.length);
    expect(svgPaths[0]?.d).toContain("M ");
  });

  it("never reads operator AI keys from browser-bundled environment variables", () => {
    // 키 없는 사용자는 서버의 ToonStudio AI 경로를 쓴다. VITE_* 값은 번들에 실려 모든 방문자에게 보이므로 읽지 않는다.
    vi.stubEnv("VITE_STUDIO_DEFAULT_ANTHROPIC_KEY", "test_vite_anthropic_default_token");
    vi.stubEnv("VITE_STUDIO_DEFAULT_GITHUB_MODELS_KEY", "ghp_unit_test_token_value");
    try {
      const effective = loadEffectiveStudioAiSettings(null, null);
      expect(effective.source).toBe("unconfigured");
      expect(effective.settings.apiKey).toBe("");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

