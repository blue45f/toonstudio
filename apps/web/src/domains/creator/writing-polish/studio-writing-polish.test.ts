import { describe, expect, it } from "vitest";

import {
  applyWritingPolishSuggestion,
  applyWritingPolishSuggestions,
  diffWritingWords,
  splitWritingSentences,
  suggestWritingPolishForText,
  type WritingPolishDocument,
} from "./studio-writing-polish";

const synopsis = (text: string): WritingPolishDocument => ({
  id: "ep1-synopsis",
  label: "1화 줄거리",
  kind: "synopsis",
  text,
});
const dialogue = (text: string): WritingPolishDocument => ({
  id: "dlg-1",
  label: "대사",
  kind: "dialogue",
  text,
});

describe("splitWritingSentences", () => {
  it("종결 부호·줄바꿈으로 나누고 span 이 원문 구간과 일치한다", () => {
    const text = "첫 문장이다.  둘째 문장이다!\n셋째 문장";
    const spans = splitWritingSentences(text);
    expect(spans.map((span) => span.text)).toEqual(["첫 문장이다.", "둘째 문장이다!", "셋째 문장"]);
    for (const span of spans) expect(text.slice(span.start, span.end)).toBe(span.text);
    expect(spans[1]?.start).toBe(text.indexOf("둘째"));
  });

  it("닫는 따옴표는 문장에 붙이고 빈 구간은 만들지 않는다", () => {
    const spans = splitWritingSentences('그는 "간다."라고 했다.  ');
    expect(spans).toHaveLength(2);
    expect(spans[0]?.text).toBe('그는 "간다."');
  });
});

describe("로컬 규칙 제안", () => {
  it("겹친 표현(다시 또)을 하나로 축약한다", () => {
    const [s] = suggestWritingPolishForText(synopsis("그는 다시 또 문을 열었다."));
    expect(s?.ruleIds).toContain("redundant-pair");
    expect(s?.suggested).toBe("그는 다시 문을 열었다.");
    expect(s?.charDelta).toBeLessThan(0);
  });

  it("이중 피동(되어진다)을 고치고 정상 피동(여겨진다)은 건드리지 않는다", () => {
    expect(suggestWritingPolishForText(synopsis("그의 말은 사실로 여겨진다."))).toHaveLength(0);
    const [t] = suggestWritingPolishForText(synopsis("문이 열리게 되어진다."));
    expect(t?.ruleIds).toContain("double-passive");
    expect(t?.suggested).toBe("문이 열리게 된다.");
  });

  const polished = (text: string) => suggestWritingPolishForText(synopsis(text))[0]?.suggested ?? null;

  it("겹친 말을 지울 때 뒤에 이어진 낱말을 자르지 않는다", () => {
    // 예전에는 '다시렷한', '더욱운', '더욱러웠다', '서로작용을'이 되었다.
    for (const text of [
      "그는 다시 또렷한 목소리로 말했다.",
      "오늘은 더욱 더운 날이다.",
      "골목은 더욱 더러웠다.",
      "두 사람은 서로 상호작용을 시작했다.",
      "사전에 미리보기 화면을 띄웠다.",
      "주차장에 숨긴 장발장의 책을 꺼냈다.",
      "뜨거운 열기구가 떠올랐다.",
      "그는 미리 예고편을 보았다.",
    ]) expect(polished(text), text).toBeNull();
  });

  it("앞말의 뜻이 뒷말에 이미 들어 있으면 앞말만 지운다", () => {
    for (const [text, expected] of [
      ["따뜻한 온기가 손끝에 남았다.", "온기가 손끝에 남았다."],
      ["노인의 머리는 하얀 백발이었다.", "노인의 머리는 백발이었다."],
      ["그 늙은 노인이 손을 내밀었다.", "그 노인이 손을 내밀었다."],
      ["이 젊은 청년은 누구인가.", "이 청년은 누구인가."],
      ["문틈으로 차가운 냉기가 스며들었다.", "문틈으로 냉기가 스며들었다."],
      ["두 사람은 십 년 만에 다시 재회했다.", "두 사람은 십 년 만에 재회했다."],
      ["예언은 미리 예고된 일이었다.", "예언은 예고된 일이었다."],
      ["그는 아직도 여전히 그 자리에 있었다.", "그는 여전히 그 자리에 있었다."],
    ]) expect(polished(text!), text).toBe(expected);
    // 앞말을 꾸미거나 앞말과 이어진 말이 있으면 앞말만 지울 수 없다. '눈처럼 백발', '길고 흑발'이 된다.
    for (const text of [
      "노인의 머리는 눈처럼 하얀 백발이었다.",
      "그녀는 길고 검은 흑발을 넘겼다.",
      "그녀는 길고, 검은 흑발을 넘겼다.",
      "머리가 하얀 백발의 노인이었다.",
      "제대로 늙은 노인의 걸음이었다.",
      "무리에서 가장 젊은 청년이 나섰다.",
      "뼛속까지 차가운 냉기가 스며들었다.",
      "이 도시에서 제일 높은 고층 건물이다.",
      "갑자기 많이 늙은 노인이 되어 있었다.",
    ]) expect(polished(text), text).toBeNull();
  });

  it("두 번 겹친 피동을 하나로 줄이고, 한 번만 쓴 피동은 그대로 둔다", () => {
    for (const [text, expected] of [
      ["문이 저절로 열려졌다.", "문이 저절로 열렸다."],
      ["잊혀진 이름이 벽에 쓰여져 있었다.", "잊힌 이름이 벽에 쓰여 있었다."],
      ["종이가 갈기갈기 찢겨진 채 떨어져 있었다.", "종이가 갈기갈기 찢긴 채 떨어져 있었다."],
      ["눈앞의 광경이 믿겨지지 않았다.", "눈앞의 광경이 믿기지 않았다."],
      ["마을은 둘로 나뉘어졌다.", "마을은 둘로 나뉘었다."],
      ["멀리 불빛이 보여집니다.", "멀리 불빛이 보입니다."],
      ["준비가 되어지면 떠난다.", "준비가 되면 떠난다."],
      ["계약은 그렇게 완성되어졌다.", "계약은 그렇게 완성됐다."],
    ]) expect(polished(text!), text).toBe(expected);
    // 타동사에 '-어지다'가 한 번 붙은 말은 겹친 피동이 아니다.
    for (const text of [
      "그 일은 사람들에게 알려졌다.",
      "사건의 진상이 밝혀졌다.",
      "커튼에 가려진 창이 보였다.",
      "두 사람의 거리가 좁혀졌다.",
      "주머니에 남겨진 쪽지를 꺼냈다.",
      "그림은 하룻밤 사이에 그려졌다.",
      "의자는 창가로 옮겨졌다.",
      "소문은 잔뜩 부풀려져서 돌아왔다.",
      "그는 십 년 동안 탑에 갇혀지냈다.",
      "평생 형에게 눌려지내던 동생이었다.",
      "두 사람은 역에서 헤어졌다.",
    ]) expect(polished(text), text).toBeNull();
  });

  it("어떤 곳에 있다는 뜻의 '에 있어서'는 줄이지 않는다", () => {
    expect(polished("여기에 있어서는 안 되는 물건이다.")).toBeNull();
    expect(polished("종일 집에 있어서 몰랐다.")).toBeNull();
    expect(polished("열쇠가 서랍에 있어서 다행이었다.")).toBeNull();
    expect(polished("삶에 있어서 중요한 건 하나였다.")).toBe("삶에서 중요한 건 하나였다.");
  });

  it("긴 문장을 나눌 때 현재형 동사로 틀린 말을 만들지 않는다", () => {
    // '가지만'을 '가다. 하지만'으로, '하지만'을 '하다. 하지만'으로 나누던 규칙이다.
    for (const text of [
      "그는 비가 오는 날에도 눈이 오는 날에도 매일 같은 골목을 지나 언덕 위의 오래된 학교에 가지만, 그날따라 낯선 음악 소리에 이끌려 한 번도 가 본 적 없는 방향으로 걸음을 옮겼다.",
      "민지는 누구보다 늦게까지 도서관에 남아 졸음을 참아 가며 열심히 공부를 하지만, 결과가 늘 좋지 않아 시험이 끝날 때마다 혼자 옥상에 올라가 한참 동안 하늘을 바라보았다.",
    ]) expect(polished(text), text).toBeNull();
  });

  it("장황한 표현(에 있어서·기 위하여)을 줄인다", () => {
    const [s] = suggestWritingPolishForText(synopsis("이 일에 있어서 그는 떠나기 위하여 짐을 쌌다."));
    expect(s?.ruleIds).toContain("verbose-phrase");
    expect(s?.suggested).toBe("이 일에서 그는 떠나기 위해 짐을 쌌다.");
  });

  it("시놉시스의 명사형 종결을 줄이지만 대사에서는 건드리지 않는다", () => {
    const [s] = suggestWritingPolishForText(synopsis("주인공은 결국 진실을 알게 되는 것이다."));
    expect(s?.ruleIds).toContain("nominal-ending");
    expect(s?.suggested).toBe("주인공은 결국 진실을 알게 된다.");
    expect(suggestWritingPolishForText(dialogue("그게 바로 운명인 것이다."))).toHaveLength(0);
    // '방법은 …하는 것이다'에서 '것이다'를 빼면 '방법은 …포기한다'로 주어와 서술어가 어긋난다.
    expect(suggestWritingPolishForText(synopsis("모두를 구하는 방법은 완벽을 포기하는 것이다."))).toHaveLength(0);
    expect(suggestWritingPolishForText(synopsis("그의 오랜 꿈은 별을 찾아 떠나는 것이다. 목표는 우승하는 것이다."))).toHaveLength(0);
  });

  it("할 필요가 있다 → 해야 한다 를 제안한다", () => {
    const [s] = suggestWritingPolishForText(synopsis("그는 오늘 안에 서류를 제출할 필요가 있다."));
    expect(s?.suggested).toBe("그는 오늘 안에 서류를 제출해야 한다.");
  });

  it("첫머리 군더더기와 강조 겹침은 info 등급으로만 나온다", () => {
    const [s] = suggestWritingPolishForText(dialogue("사실은 정말 정말 무서웠어."));
    expect(s?.severity).toBe("info");
    expect(s?.suggested).toBe("정말 무서웠어.");
    expect(
      suggestWritingPolishForText(dialogue("사실은 정말 정말 무서웠어."), { includeInfo: false }),
    ).toHaveLength(0);
  });

  it("군더더기만으로 이뤄진 문장은 삭제 제안하지 않는다", () => {
    expect(suggestWritingPolishForText(dialogue("사실은"))).toHaveLength(0);
  });

  it("같은 문장 반복은 뒤 문장 삭제를 제안하고 짧은 대답 반복은 제외한다", () => {
    const doc = synopsis("그는 문을 열고 안으로 들어갔다. 방은 어두웠다. 그는 문을 열고 안으로 들어갔다.");
    const dup = suggestWritingPolishForText(doc).find((s) => s.ruleIds.includes("duplicate-sentence"));
    expect(dup?.sentenceIndex).toBe(2);
    expect(dup?.suggested).toBe("");
    expect(suggestWritingPolishForText(dialogue("응. 응."))).toHaveLength(0);
  });

  it("짧은 문장이 멀리 떨어져 되풀이되면 알리지 않고, 긴 문장이 통째로 겹치면 멀어도 알린다", () => {
    const between = "비가 내렸다. 골목은 어두웠다. 가로등이 깜박였다. 누군가 문을 두드렸다. ";
    const short = "그는 천천히 고개를 끄덕였다.";
    const long = "창밖으로 스치는 불빛이 두 사람의 얼굴을 번갈아 비추다가 이내 사라졌다.";
    expect(suggestWritingPolishForText(synopsis(`${short} ${between}${short}`))).toHaveLength(0);
    const repeated = suggestWritingPolishForText(synopsis(`${long} ${between}${long}`));
    expect(repeated.map((item) => item.ruleIds)).toEqual([["duplicate-sentence"]]);
    // 문장 번호로는 본문에서 자리를 찾을 수 없다.
    expect(repeated[0]?.reason).not.toMatch(/\d/u);
  });

  it("긴 문장은 안전한 절 경계(지만/었고)에서만 나눈다", () => {
    const long =
      "주인공은 비 오는 오후 낡은 다락방 구석에서 먼지 쌓인 오래된 편지를 발견했지만, 그 안에 적힌 이름이 자신의 것과 똑같다는 사실을 알고도 한동안 아무에게도 말하지 못했다.";
    const list = suggestWritingPolishForText(synopsis(long));
    const split = list.find((s) => s.ruleIds.includes("long-sentence-split"));
    expect(split?.suggested).toContain("발견했다. 하지만");
    // 안전한 경계가 없는 긴 문장은 나누지 않는다(지어내지 않음).
    const noBoundary = "가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사.";
    expect(
      suggestWritingPolishForText(synopsis(noBoundary)).some((s) => s.ruleIds.includes("long-sentence-split")),
    ).toBe(false);
  });

  it("긴 대사 기준은 시놉시스보다 짧다", () => {
    const mid = "그는 어제 시장에서 산 빨간 사과를 집에 가져왔고, 그것을 깨끗이 씻어서 동생과 어머니와 함께 사이좋게 나누어 먹었다.";
    expect(
      suggestWritingPolishForText(dialogue(mid)).some((s) => s.ruleIds.includes("long-sentence-split")),
    ).toBe(true);
    expect(
      suggestWritingPolishForText(synopsis(mid)).some((s) => s.ruleIds.includes("long-sentence-split")),
    ).toBe(false);
  });

  it("끄는 규칙은 제안에서 빠지고, 깨끗한 문장은 제안이 없다", () => {
    expect(
      suggestWritingPolishForText(synopsis("그는 다시 또 문을 열었다."), { disabledRules: ["redundant-pair"] }),
    ).toHaveLength(0);
    expect(suggestWritingPolishForText(synopsis("그는 문을 열었다. 바람이 불었다."))).toHaveLength(0);
  });

  it("제안 id 는 원문이 같으면 안정적이다(무시 상태 유지 근거)", () => {
    const a = suggestWritingPolishForText(synopsis("그는 다시 또 문을 열었다."));
    const b = suggestWritingPolishForText(synopsis("그는 다시 또 문을 열었다."));
    expect(a[0]?.id).toBe(b[0]?.id);
  });
});

describe("적용", () => {
  it("제안 1개 적용은 그 문장만 바꾸고 나머지는 보존한다", () => {
    const doc = synopsis("그는 다시 또 문을 열었다. 바람이 불었다.");
    const [s] = suggestWritingPolishForText(doc);
    expect(applyWritingPolishSuggestion(doc.text, s!)).toBe("그는 다시 문을 열었다. 바람이 불었다.");
  });

  it("원문이 바뀐 제안은 적용하지 않고 원본 참조를 돌려준다", () => {
    const doc = synopsis("그는 다시 또 문을 열었다.");
    const [s] = suggestWritingPolishForText(doc);
    const changed = "전혀 다른 문장이다.";
    expect(applyWritingPolishSuggestion(changed, s!)).toBe(changed);
  });

  it("삭제 제안 적용 시 문장과 뒤 공백이 정리된다", () => {
    const doc = synopsis("그는 문을 열고 안으로 들어갔다. 방은 어두웠다. 그는 문을 열고 안으로 들어갔다.");
    const dup = suggestWritingPolishForText(doc).find((s) => s.ruleIds.includes("duplicate-sentence"))!;
    expect(applyWritingPolishSuggestion(doc.text, dup)).toBe("그는 문을 열고 안으로 들어갔다. 방은 어두웠다. ");
  });

  it("일괄 적용은 오프셋이 밀리지 않는다", () => {
    const doc = synopsis("그는 다시 또 문을 열었다. 문이 열리게 되어진다. 바람이 불었다.");
    const all = suggestWritingPolishForText(doc);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(applyWritingPolishSuggestions(doc.text, all)).toBe("그는 다시 문을 열었다. 문이 열리게 된다. 바람이 불었다.");
  });
});

describe("앞뒤 견주기", () => {
  it("단어 diff 는 빠진 말과 넣은 말을 구분한다", () => {
    const segments = diffWritingWords("그는 다시 또 문을 열었다.", "그는 다시 문을 열었다.");
    expect(segments.filter((s) => s.type === "removed").map((s) => s.text).join("")).toContain("또");
    expect(segments.filter((s) => s.type === "same").map((s) => s.text).join("")).toContain("열었다");
  });
});
