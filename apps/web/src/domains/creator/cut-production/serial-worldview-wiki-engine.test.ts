import { describe, expect, it } from "vitest";
import type { BubbleEl, DrawEl, El, FrameEl, TextEl } from "../studio-element-model";
import { buildWorldviewWikiMarkdown, extractSerialWorldviewWiki } from "./serial-worldview-wiki-engine";

const makeFrame = (id: string, x: number, y: number, width = 800, height = 600, extra: Partial<FrameEl> = {}): FrameEl => ({
  id, type: "frame", x, y, width, height, ...extra,
});
const makeBubble = (id: string, text: string, x: number, y: number, extra: Partial<BubbleEl> = {}): BubbleEl => ({
  id, type: "bubble", variant: "speech", text, x, y, width: 220, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0, ...extra,
});
const makeText = (id: string, text: string, x: number, y: number, extra: Partial<TextEl> = {}): TextEl => ({
  id, type: "text", text, x, y, width: 180, fontSize: 24, fill: "#111111", rotation: 0, ...extra,
});

describe("serial-worldview-wiki-engine", () => {
  it("빈 요소나 숨김 컷만 있을 때도 안전하게 기본 위키와 마크다운을 생성한다", () => {
    const stroke: DrawEl = { id: "d-1", type: "draw", points: [0, 0, 40, 40], stroke: "#000000", strokeWidth: 2 };
    const report = extractSerialWorldviewWiki({ elements: [stroke, { ...makeFrame("f-hidden", 0, 0), hidden: true }] });
    expect(report.frameCount).toBe(0);
    expect(report.inferredEraKo).toBe("현대·미정");
    expect(report.characters).toEqual([]);
    expect(report.worldRules).toEqual([]);
    expect(report.shortformCrops).toEqual([]);
    expect(report.interactiveBranches).toEqual([]);
    expect(report.markdown).toContain("# 연재 작품 위키");
    expect(report.markdown).toContain("분석 컷 수: 0컷");
  });

  it("컷 요소와 추가 대본에서 인물 어투·감정 톤·시대·장소·소품·복선을 결정론적으로 추출한다", () => {
    const elements: El[] = [
      makeFrame("f-1", 0, 0, 800, 600, { bgColor: "#141824", storyBeat: { type: "inciting", summary: "한양 주막의 비밀 서찰" } }),
      makeBubble("b-1", "나리, 그 서찰의 비밀을 알고 계십니까?", 80, 120, { tail: "left" }),
      makeBubble("b-2", "당장 내놔! 그 반지는 내 거야!", 520, 180, { tail: "right", variant: "shout" }),
      makeFrame("f-2", 0, 700, 800, 600, { bgColor: "#1e2230", storyBeat: { type: "turn", summary: "봉인된 단서 발견" } }),
      makeBubble("b-3", "나레이션: 비가 내리는 밤, 오래된 약속이 흔들렸다.", 100, 800, { variant: "box" }),
      makeText("t-1", "탁!", 400, 920),
    ];
    const extraScriptText = [
      "지우: 괜찮아요, 단서는 제가 꼭 지키겠습니다.",
      "지우: 아직 늦지 않았어!",
      "내레이션: 멀리서 포졸들의 발소리가 들렸다.",
    ].join("\n");
    const report = extractSerialWorldviewWiki({ titleKo: "달빛 서찰", elements, extraScriptText });
    expect(report.titleKo).toBe("달빛 서찰");
    expect(report.frameCount).toBe(2);
    expect(report.inferredEraKo).toBe("조선·사극");
    expect(report.characters.find((c) => c.nameKo === "화자 A (좌측)")?.speechStyleKo).toBe("존댓말");
    expect(report.characters.find((c) => c.nameKo === "화자 B (우측)")?.speechStyleKo).toBe("반말");
    expect(report.characters.find((c) => c.nameKo === "화자 B (우측)")?.dominantToneKo).toBe("격양·분노");
    expect(report.characters.find((c) => c.nameKo === "지우")?.speechStyleKo).toBe("혼용");
    expect(report.characters.find((c) => c.nameKo === "내레이션")).toBeUndefined();
    expect(report.worldRules.some((r) => r.category === "장소" && r.labelKo === "주막")).toBe(true);
    expect(report.worldRules.some((r) => r.category === "소품" && r.labelKo === "서찰")).toBe(true);
    expect(report.worldRules.some((r) => r.category === "소품" && r.labelKo === "반지")).toBe(true);
    expect(report.worldRules.some((r) => r.category === "복선" && r.labelKo === "비밀")).toBe(true);
    expect(report.soundtrackCueKo).toContain("BPM");
    expect(report.interactiveBranches.length).toBeGreaterThanOrEqual(1);
    expect(report.markdown).toBe(buildWorldviewWikiMarkdown({ ...report }));
  });

  it("9:16 숏폼 크롭 좌표는 컷 경계 안에 유지되고 강조 말풍선 쪽으로 정렬된다", () => {
    const wideFrame = makeFrame("f-wide", 100, 200, 1200, 640);
    const tallFrame = makeFrame("f-tall", 100, 900, 450, 1200);
    const report = extractSerialWorldviewWiki({
      elements: [
        wideFrame,
        makeBubble("b-shout", "지금 당장 피해!", 1020, 460, { width: 200, height: 100, variant: "angry" }),
        tallFrame,
      ],
    });
    const wideCrop = report.shortformCrops.find((c) => c.frameId === "f-wide");
    const tallCrop = report.shortformCrops.find((c) => c.frameId === "f-tall");
    expect(wideCrop).toBeDefined();
    expect(tallCrop).toBeDefined();
    if (!wideCrop || !tallCrop) return;
    expect(wideCrop.cropW / wideCrop.cropH).toBeCloseTo(9 / 16, 2);
    expect(wideCrop.cropX).toBeGreaterThanOrEqual(wideFrame.x);
    expect(wideCrop.cropX + wideCrop.cropW).toBeLessThanOrEqual(wideFrame.x + wideFrame.width);
    expect(wideCrop.cropX).toBeGreaterThan(wideFrame.x + 500);
    expect(tallCrop.cropW).toBe(tallFrame.width);
    expect(tallCrop.cropY).toBeGreaterThanOrEqual(tallFrame.y);
    expect(tallCrop.cropY + tallCrop.cropH).toBeLessThanOrEqual(tallFrame.y + tallFrame.height);
    expect(tallCrop.reasonKo).toContain("중앙");
  });

  it("연속 대사 밀집과 무언 컷 연속 및 미약한 엔딩에 독자 이탈 완화 팁을 제시한다", () => {
    const elements: El[] = [
      makeFrame("f-1", 0, 0),
      makeBubble("b-1", "첫 번째 설명입니다.", 40, 40),
      makeBubble("b-2", "두 번째 설명입니다.", 40, 160),
      makeBubble("b-3", "세 번째 설명입니다.", 40, 280),
      makeBubble("b-4", "네 번째 설명입니다.", 40, 400),
      makeFrame("f-2", 0, 700),
      makeBubble("b-5", "또 설명을 계속합니다.", 40, 740),
      makeBubble("b-6", "계속 긴 문장입니다.", 40, 860),
      makeBubble("b-7", "세 번째 줄입니다.", 40, 980),
      makeBubble("b-8", "네 번째 줄입니다.", 40, 1100),
      makeFrame("f-3", 0, 1400),
      makeFrame("f-4", 0, 2100),
      makeFrame("f-5", 0, 2800),
    ];
    const report = extractSerialWorldviewWiki({ elements });
    expect(report.readerRetentionTipsKo.some((t) => t.includes("호흡 컷"))).toBe(true);
    expect(report.readerRetentionTipsKo.some((t) => t.includes("무언 컷"))).toBe(true);
    expect(report.readerRetentionTipsKo.some((t) => t.includes("마지막 컷"))).toBe(true);
  });

  it("동일 입력에 대해 결정론적으로 같은 결과를 내고 우측 꼬리·소품·장소를 추출한다", () => {
    const input = {
      titleKo: "열쇠와 서고",
      elements: [
        makeFrame("f-a", 0, 0, 800, 600),
        makeBubble("b-a", "도서관 열쇠를 잃어버렸어요.", 80, 100, { tailDirection: "right" }),
      ] as readonly El[],
    };
    const first = extractSerialWorldviewWiki(input);
    const second = extractSerialWorldviewWiki(input);
    expect(first).toEqual(second);
    expect(first.worldRules.some((r) => r.category === "장소" && r.labelKo === "도서관")).toBe(true);
    expect(first.worldRules.some((r) => r.category === "소품" && r.labelKo === "열쇠")).toBe(true);
    expect(first.markdown).toContain("## 등장 인물·성격 DNA");
    expect(first.markdown).toContain("## 9:16 숏폼 크롭 가이드");
  });

  it("단어·조사 경계를 반영해 시장님·시계열 등 단순 부분 일치 오탐을 걸러낸다", () => {
    const falsePositiveReport = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-fp", 0, 0),
        makeBubble("b-fp", "시장님, 시계열 데이터 편집은 부적절하며 비밀번호와 모자란 예산이 문제입니다.", 40, 40),
      ],
    });
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "시장")).toBe(false);
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "시계")).toBe(false);
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "편지")).toBe(false);
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "부적")).toBe(false);
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "비밀")).toBe(false);
    expect(falsePositiveReport.worldRules.some((r) => r.labelKo === "모자")).toBe(false);

    const truePositiveReport = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-tp", 0, 0),
        makeBubble("b-tp", "시장에 나가서 오래된 시계를 사고, 시장 골목에서 시계. 소리를 들었다.", 40, 40),
      ],
    });
    expect(truePositiveReport.worldRules.find((r) => r.category === "장소" && r.labelKo === "시장")?.evidenceCount).toBe(2);
    expect(truePositiveReport.worldRules.find((r) => r.category === "소품" && r.labelKo === "시계")?.evidenceCount).toBe(2);
  });

  it("받침 유무와 단어 경계에 따라 조사·어미·복수형만 허용하고 접두 오탐을 차단한다", () => {
    const rejectReport = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-rej", 0, 0),
        makeBubble("b-rej", "모자이크 카페인 사진가 카페들이크 부적가 부적이크 검가 검이크 비밀번호로크", 40, 40),
      ],
    });
    expect(rejectReport.worldRules.some((r) => r.labelKo === "모자")).toBe(false);
    expect(rejectReport.worldRules.some((r) => r.labelKo === "카페")).toBe(false);
    expect(rejectReport.worldRules.some((r) => r.labelKo === "사진")).toBe(false);
    expect(rejectReport.worldRules.some((r) => r.labelKo === "부적")).toBe(false);
    expect(rejectReport.worldRules.some((r) => r.labelKo === "검")).toBe(false);
    expect(rejectReport.worldRules.some((r) => r.labelKo === "비밀")).toBe(false);

    const matchReport = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-ok", 0, 0),
        makeBubble(
          "b-ok",
          [
            "카페 카페가 카페는 카페다 카페예요 카페야 카페라면 카페들 카페들이 카페에서 카페하고",
            "사진 사진이 사진은 사진들 사진을",
            "모자 모자를 모자야",
            "마법 마법이 마법은 마법이다 마법들",
            "부적 부적이 부적은 부적이다 부적들 교실로 비밀로",
          ].join(" "),
          40,
          40,
        ),
      ],
    });
    expect(matchReport.worldRules.find((r) => r.category === "장소" && r.labelKo === "카페")?.evidenceCount).toBe(11);
    expect(matchReport.worldRules.find((r) => r.category === "소품" && r.labelKo === "사진")?.evidenceCount).toBe(5);
    expect(matchReport.worldRules.find((r) => r.category === "소품" && r.labelKo === "모자")?.evidenceCount).toBe(3);
    expect(matchReport.worldRules.find((r) => r.category === "시대" && r.labelKo === "판타지·이세계")?.evidenceCount).toBe(5);
    expect(matchReport.worldRules.find((r) => r.category === "소품" && r.labelKo === "부적")?.evidenceCount).toBe(5);
    expect(matchReport.worldRules.find((r) => r.category === "장소" && r.labelKo === "교실")?.evidenceCount).toBe(1);
    expect(matchReport.worldRules.find((r) => r.category === "복선" && r.labelKo === "비밀")?.evidenceCount).toBe(1);
  });

  it("받침 여부와 무관하게 정중한 서술격 조사와 완전한 어미를 인식한다", () => {
    const report = extractSerialWorldviewWiki({
      elements: [makeFrame("f-copula", 0, 0), makeBubble("b-copula",
        "학교입니다. 카페입니다. 카페입니까? 카페이다. 카페였어요. 카페이었어요. 카페인과 사진가는 제외합니다. 병원입니다.", 40, 40)],
    });
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "학교")?.evidenceCount).toBe(1);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "카페")?.evidenceCount).toBe(5);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "병원")?.evidenceCount).toBe(1);
    expect(report.worldRules.some((r) => r.labelKo === "사진")).toBe(false);
  });

  it("이 유지 서술·연결 어미와 중첩 보조사를 인식하면서 어휘 충돌 및 오탐을 계속 차단한다", () => {
    const report = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-endings", 0, 0),
        makeBubble(
          "b-endings",
          [
            "카페입니다 모자입니까 학교인가 카드인지 모자이든 학교인",
            "사진인데 카페인데 비밀인데 카페들인데",
            "사진이면 비밀이면 카페이면",
            "카페라는 사진이라는 사진이지만 카페지만 사진이었던 카페였던",
            "카페에서만 교실로만 사진으로만 학교까지만 비밀만은",
            "모자이크 카페인 사진가 카페들이크 부적가 부적이크 검가 검이크 비밀번호로크 모자란 예산",
          ].join(" "),
          40,
          40,
        ),
      ],
    });
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "카페")?.evidenceCount).toBe(8);
    expect(report.worldRules.find((r) => r.category === "소품" && r.labelKo === "모자")?.evidenceCount).toBe(2);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "학교")?.evidenceCount).toBe(3);
    expect(report.worldRules.find((r) => r.category === "소품" && r.labelKo === "카드")?.evidenceCount).toBe(1);
    expect(report.worldRules.find((r) => r.category === "소품" && r.labelKo === "사진")?.evidenceCount).toBe(6);
    expect(report.worldRules.find((r) => r.category === "복선" && r.labelKo === "비밀")?.evidenceCount).toBe(3);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "교실")?.evidenceCount).toBe(1);
    expect(report.worldRules.some((r) => r.labelKo === "부적")).toBe(false);
    expect(report.worldRules.some((r) => r.labelKo === "검")).toBe(false);
  });

  it("단독 보조사(도·조차·마저·밖에)를 키워드 근거로 집계하면서 기존 오탐은 계속 차단한다", () => {
    const report = extractSerialWorldviewWiki({
      elements: [
        makeFrame("f-standalone-delim", 0, 0),
        makeBubble("b-standalone-delim", "사진도 학교조차 카페마저 비밀밖에 모자이크 카페인 사진가 모자란 예산", 40, 40),
      ],
    });
    expect(report.worldRules.find((r) => r.category === "소품" && r.labelKo === "사진")?.evidenceCount).toBe(1);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "학교")?.evidenceCount).toBe(1);
    expect(report.worldRules.find((r) => r.category === "장소" && r.labelKo === "카페")?.evidenceCount).toBe(1);
    expect(report.worldRules.find((r) => r.category === "복선" && r.labelKo === "비밀")?.evidenceCount).toBe(1);
    expect(report.worldRules.some((r) => r.labelKo === "모자")).toBe(false);
  });
});
