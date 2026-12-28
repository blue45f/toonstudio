import { describe, expect, it } from "vitest";

import {
  EASY_COMIC_BACKGROUNDS,
  EASY_COMIC_BUBBLE_STYLES,
  EASY_COMIC_DEFAULT_CHARACTERS,
  EASY_COMIC_EXPRESSIONS,
  EASY_COMIC_FORMATS,
  EASY_COMIC_POSES,
  EASY_COMIC_SHOT_ANGLES,
  getEasyComicFormat,
  type EasyComicBubble,
} from "./easy-comic-catalog";
import {
  addComicPanel,
  assembleStoryToComic,
  buildPromoHandoffUrl,
  buildProStudioHandoffUrl,
  computeSmartBubbleLayout,
  createStarterEasyComicProject,
  duplicateComicPanel,
  exportEasyComicJson,
  moveComicPanel,
  recommendEmotionDirection,
  removeComicPanel,
  renderComicPanelSvg,
  renderComicStripSvg,
  renderComicStripPngBlob,
  stageEasyComicMotionSeed,
  switchProjectFormat,
  updateComicCharacter,
  wrapKoreanDialogue,
} from "./easy-comic-director";
import { createEasyComicPdfPages } from "./easy-comic-pdf-export";
import { hasEasyComicDialogueOverflow } from "./easy-comic-svg-renderer";

describe("쉬운 웹툰 제작실 카탈로그 정본", () => {
  it("포맷 4종, 커스터마이즈 캐릭터 6명, 표정 10종, 포즈 10종, 앵글 4종, 배경 8종, 말풍선 5종을 갖춘다", () => {
    expect(EASY_COMIC_FORMATS).toHaveLength(4);
    expect(EASY_COMIC_DEFAULT_CHARACTERS).toHaveLength(6);
    expect(EASY_COMIC_EXPRESSIONS).toHaveLength(10);
    expect(EASY_COMIC_POSES).toHaveLength(10);
    expect(EASY_COMIC_SHOT_ANGLES).toHaveLength(4);
    expect(EASY_COMIC_BACKGROUNDS).toHaveLength(8);
    expect(EASY_COMIC_BUBBLE_STYLES).toHaveLength(5);
  });
});

describe("스마트 말풍선 자석 꼬리 및 한국어 줄바꿈 (computeSmartBubbleLayout)", () => {
  it("화자 위치(왼쪽/가운데/오른쪽)에 따라 자석 꼬리 끝점이 화자 입 방향으로 자동 이동한다", () => {
    const base: EasyComicBubble = {
      id: "b1",
      text: "오늘 정말 고마웠어! 내일도 카페에서 만나자.",
      style: "speech",
      speakerSlot: "left",
      offsetX: 0,
      offsetY: 0,
    };
    const left = computeSmartBubbleLayout({ ...base, speakerSlot: "left" }, "bust", 420, 330);
    const center = computeSmartBubbleLayout({ ...base, speakerSlot: "center" }, "bust", 420, 330);
    const right = computeSmartBubbleLayout({ ...base, speakerSlot: "right" }, "bust", 420, 330);

    expect(left.hasTail).toBe(true);
    expect(left.mouthAnchor.x).toBeLessThan(center.mouthAnchor.x);
    expect(center.mouthAnchor.x).toBeLessThan(right.mouthAnchor.x);
    expect(left.tailTip.x).toBeLessThan(center.tailTip.x);
    expect(center.tailTip.x).toBeLessThan(right.tailTip.x);
  });

  it("내레이션 스타일은 꼬리를 생략하고, 극단적 드래그 오프셋에도 컷 경계 안에 머문다", () => {
    const narration = computeSmartBubbleLayout(
      { id: "n1", text: "그날 밤 옥상에 바람이 불었다.", style: "narration", speakerSlot: "center", offsetX: 999, offsetY: -500 },
      "full",
      420,
      330,
    );
    expect(narration.hasTail).toBe(false);
    expect(narration.x).toBeGreaterThanOrEqual(16);
    expect(narration.x + narration.width).toBeLessThanOrEqual(420 - 16);
    expect(narration.y).toBeGreaterThanOrEqual(16);
  });

  it("한국어 어절 경계를 유지하며 줄을 나누고 긴 문장은 폰트 크기를 자동 조절한다", () => {
    const wrapped = wrapKoreanDialogue("마감 십 분 전에 단골 카페에서 드디어 결말이 떠올랐어", 12);
    expect(wrapped.length).toBeGreaterThanOrEqual(2);
    expect(wrapped.every((line) => line.length <= 12)).toBe(true);

    const shortLayout = computeSmartBubbleLayout(
      { id: "s1", text: "안녕!", style: "speech", speakerSlot: "left", offsetX: 0, offsetY: 0 },
      "bust",
      420,
      330,
    );
    const longLayout = computeSmartBubbleLayout(
      { id: "s2", text: "오늘 마감 전까지 네 컷을 다 정리하고 예고편까지 바로 연결해 보려고 해, 같이 도와줄래?", style: "speech", speakerSlot: "left", offsetX: 0, offsetY: 0 },
      "bust",
      420,
      330,
    );
    expect(longLayout.fontSize).toBeLessThan(shortLayout.fontSize);
  });

  it("로마자로만 쓴 대사는 실제 글자 폭으로 재서 한글보다 한 줄에 더 많이 담는다", () => {
    const line = "Whoa, hold on! All the notes I prepared are gone!";
    const wrapped = wrapKoreanDialogue(line, 16);
    expect(wrapped).toHaveLength(2);
    expect(wrapped.join(" ")).toBe(line);
    // 띄어쓰기 없이 이어 쓴 글자도 폭에 맞춰 나누고 한 글자도 잃지 않는다.
    const scream = "NOOOOOOOOOOOOOOOOOOOOOOOOOOOO!!!";
    const pieces = wrapKoreanDialogue(scream, 12);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join("")).toBe(scream);
  });

  it.each([
    "SERIOUSLY?! ONLY TEN MINUTES LEFT UNTIL THE DEADLINE, WHAT DO WE DO?!",
    "Seriously?! There are only ten minutes left until the deadline, what do we do?!",
    "¿¡En serio?! ¡Solo quedan diez minutos para la entrega! ¿Qué hacemos?!",
    "No way!",
  ])("외침 말풍선의 로마자 대사는 뾰족한 테두리 안쪽에 들어가게 나눈다: %s", (text) => {
    for (const formatId of ["four-cut-grid", "vertical-scroll"] as const) {
      const { panelWidth, panelHeight } = getEasyComicFormat(formatId);
      const layout = computeSmartBubbleLayout(
        { id: "b", text, style: "shout", speakerSlot: "center", offsetX: 0, offsetY: 0 }, "bust", panelWidth, panelHeight,
      );
      expect(layout.lines.join(" ")).toBe(text);
      // 굵은 고딕의 평균 글자 폭: 소문자가 섞인 문장 0.47배, 대문자 문장 0.6배(브라우저에서 잰 값).
      const averageGlyph = text === text.toUpperCase() ? 0.6 : 0.47;
      layout.lines.forEach((line, index) => {
        const fromCenter = Math.abs(index - (layout.lines.length - 1) / 2) * layout.lineHeight + layout.fontSize * 0.36;
        const inside = layout.width * 0.9 * Math.sqrt(1 - (fromCenter / (layout.height * 0.44)) ** 2);
        expect(line.length * averageGlyph * layout.fontSize, `${formatId} ${line}`).toBeLessThanOrEqual(inside);
      });
    }
  });

  it("한글·일본어가 섞인 대사의 줄 나눔과 말풍선 크기는 글자 수로 재던 때와 같다", () => {
    const layout = (text: string) => {
      const { fontSize, width, height, lines } = computeSmartBubbleLayout(
        { id: "b", text, style: "speech", speakerSlot: "left", offsetX: 0, offsetY: 0 }, "bust", 420, 330,
      );
      return { fontSize, width, height, lines };
    };
    expect(layout("마감 10분 전 단골 카페에서 영감이 번…! 오늘따라 예감이 남달라."))
      .toEqual({ fontSize: 13, width: 242, height: 80, lines: ["마감 10분 전 단골 카페에서", "영감이 번…! 오늘따라 예감이", "남달라."] });
    expect(layout("헐, 잠깐만! 준비해 둔 메모가 몽땅 사라졌어!"))
      .toEqual({ fontSize: 14, width: 269, height: 64, lines: ["헐, 잠깐만! 준비해 둔 메모가", "몽땅 사라졌어!"] });
    expect(layout("OK, 진짜?! WEBTOON 마감까지 딱 10분 남았는데 어떡해?!")).toEqual(
      { fontSize: 13, width: 242, height: 80, lines: ["OK, 진짜?! WEBTOON", "마감까지 딱 10분 남았는데", "어떡해?!"] },
    );
    expect(layout("締切まであと10分しかないのに、どうしよう？！ ありがとう、また一緒に帰ろう。")).toEqual(
      { fontSize: 13, width: 267, height: 80, lines: ["締切まであと10分しかないのに、どう", "しよう？！", "ありがとう、また一緒に帰ろう。"] },
    );
  });

  it("세로 스크롤 포맷에서 입력 상한(90자) 단일 문단 대사의 여섯 번째 줄 분량도 끝까지 보존한다", () => {
    const { panelWidth, panelHeight } = getEasyComicFormat("vertical-scroll");
    const dialogue90 = `${"가".repeat(89)}끝`;
    const layout = computeSmartBubbleLayout(
      { id: "b-90", text: dialogue90, style: "speech", speakerSlot: "left", offsetX: 0, offsetY: 0 },
      "bust",
      panelWidth,
      panelHeight,
    );
    expect(layout.fullLineCount).toBeLessThanOrEqual(5);
    expect(layout.lines.join("")).toBe(dialogue90);
    expect(layout.lines.at(-1)).toContain("끝");
  });

  it("preserves multiline dialogue in JSON and preview editing, but rejects incomplete visual outputs", async () => {
    const base = createStarterEasyComicProject("vertical-scroll");
    const text = Array.from({ length: 12 }, (_, index) => `줄${index + 1}`).join("\n");
    const panel = { ...base.panels[0]!, bubble: { ...base.panels[0]!.bubble, style: "speech" as const, text } };
    const project = { ...base, panels: [panel, ...base.panels.slice(1)] };
    expect(text.length).toBeLessThanOrEqual(90);
    expect(hasEasyComicDialogueOverflow(project)).toBe(true);
    expect(renderComicPanelSvg(panel, project.characters, project.formatId)).toContain("<svg");
    expect(renderComicPanelSvg(panel, project.characters, project.formatId, 1, { sceneOnly: true })).toContain("<svg");
    expect(() => renderComicStripSvg(project)).toThrow("대사가 말풍선에 다 들어가지 않아요");
    await expect(renderComicStripPngBlob(project)).rejects.toThrow("대사가 말풍선에 다 들어가지 않아요");
    expect(() => createEasyComicPdfPages(project)).toThrow("대사가 말풍선에 다 들어가지 않아요");
    expect(() => stageEasyComicMotionSeed(project)).toThrow("대사가 말풍선에 다 들어가지 않아요");
    expect(JSON.parse(exportEasyComicJson(project)).project.panels[0].bubble.text).toBe(text);
  });
});

describe("감정 기반 연출·SFX·BGM 추천 (recommendEmotionDirection)", () => {
  it.each([
    ["설마 지금 고백하는 거야? 심장이 두근거려!", "flutter", "두근", "bloom-hearts"],
    ["뭐?! 진짜?! 말도 안 돼, 깜짝 놀랐어!", "shock", "번쩍", "speedlines"],
    ["당장 그만해! 정말 화나서 참을 수가 없어!!", "anger", "콰앙!", "anger-vein"],
    ["헐 ㅋㅋ 오늘도 지각해서 마감 망했어!", "comic", "스윽", "sweat"],
    ["조심해… 저 그림자 뒤에 수상한 누군가 비밀을 숨겼어.", "tension", "덜덜", "gloom-lines"],
    ["오늘도 수고 많았어, 함께라서 정말 고마워.", "warmth", "탁!", "sparkles"],
  ] as const)("대사 %s 에서 %s 감정과 %s 효과음, %s 효과를 추천한다", (dialogue, emotion, sfx, effect) => {
    const rec = recommendEmotionDirection(dialogue);
    expect(rec.emotion).toBe(emotion);
    expect(rec.sfxText).toBe(sfx);
    expect(rec.effect).toBe(effect);
    expect(rec.bgmMood.length).toBeGreaterThan(2);
    expect(rec.reasonKo.length).toBeGreaterThan(5);
  });
});

describe("한 줄 스토리 자동 콘티 조립 및 내보내기 (assembleStoryToComic)", () => {
  it("포맷별 기본 컷 수와 일관된 캐릭터, 프롬프트 묶음을 오프라인으로 즉시 생성한다", () => {
    const vertical = assembleStoryToComic({
      premise: "비 오는 정류장에서 우산을 나눠 쓴 두 사람",
      genre: "romance",
      formatId: "vertical-scroll",
    });
    expect(vertical.panels).toHaveLength(6);
    expect(vertical.panels[0]?.backgroundId).toBe("rainy-bus-stop");
    expect(vertical.promptBundle).toHaveLength(6);
    expect(new Set(vertical.panels.map((panel) => panel.shotAngle)).size).toBeGreaterThanOrEqual(3);

    const twoCut = assembleStoryToComic({
      premise: "고궁 회랑에서 만난 수상한 기사",
      genre: "fantasy",
      formatId: "two-cut-dialogue",
    });
    expect(twoCut.panels).toHaveLength(2);
    expect(twoCut.panels[0]?.backgroundId).toBe("palace-hall");
  });

  it("컷 추가·복제·이동·삭제와 전 컷 캐릭터 외형 일관성 업데이트가 안전하게 동작한다", () => {
    const starter = createStarterEasyComicProject("four-cut-grid");
    const added = addComicPanel(starter);
    expect(added.panels).toHaveLength(5);

    const dup = duplicateComicPanel(added, 0);
    expect(dup.panels).toHaveLength(6);
    expect(dup.panels[1]?.caption).toContain("복제");

    const moved = moveComicPanel(dup, 1, -1);
    expect(moved.panels[0]?.caption).toContain("복제");

    const removed = removeComicPanel(moved, 0);
    expect(removed.panels).toHaveLength(5);

    const restyled = updateComicCharacter(removed, "char-haneul", {
      hairColor: "#6E2E3A",
      accessory: "beret",
    });
    expect(restyled.characters.find((c) => c.id === "char-haneul")).toMatchObject({
      hairColor: "#6E2E3A",
      accessory: "beret",
    });

    const switched = switchProjectFormat(restyled, "two-cut-dialogue");
    expect(switched.formatId).toBe("two-cut-dialogue");
    expect(switched.panels.length).toBeLessThanOrEqual(6);
  });

  it("SVG 렌더링이 특수문자를 안전하게 이스케이프하고 JSON·예고편·프로 에디터 링크를 생성한다", () => {
    const project = createStarterEasyComicProject("insta-square");
    const injectedPanel = {
      ...project.panels[0]!,
      bubble: {
        ...project.panels[0]!.bubble,
        text: '<script>alert("x")</script> & 대사',
      },
    };
    const svg = renderComicPanelSvg(injectedPanel, project.characters, project.formatId, 1);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");

    const stripSvg = renderComicStripSvg(project);
    expect(stripSvg).toContain(project.title);

    const vfxPanel = {
      ...project.panels[0]!,
      vfxId: "sakura-petals" as const,
      vfxIntensity: 80,
    };
    const vfxPanelSvg = renderComicPanelSvg(vfxPanel, project.characters, project.formatId, 1);
    expect(vfxPanelSvg).toContain('data-vfx-id="sakura-petals"');
    expect(vfxPanelSvg).toContain('data-vfx-intensity="80"');
    const vfxStripSvg = renderComicStripSvg({ ...project, panels: [vfxPanel, ...project.panels.slice(1)] });
    expect(vfxStripSvg).toContain('data-vfx-id="sakura-petals"');

    const json = JSON.parse(exportEasyComicJson(project)) as { schema: string; project: { panels: unknown[] } };
    expect(json.schema).toBe("toonstudio.easy-comic");
    expect(json.project.panels).toHaveLength(4);

    const promoUrl = buildPromoHandoffUrl(project);
    expect(promoUrl).toMatch(/^\/showcase\/promo\?/u);
    expect(promoUrl).toContain("source=easy-comic");

    const proUrl = buildProStudioHandoffUrl(project);
    expect(proUrl).toMatch(/^\/studio\/new\?/u);
    expect(proUrl).toContain("lane=storyboard");
  });
});
