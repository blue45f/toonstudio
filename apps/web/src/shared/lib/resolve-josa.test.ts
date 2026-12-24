import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { findJosaMarks } from "./josa-mark-diagnostics";
import { resolveJosa } from "./resolve-josa";

/** 앞말 하나를 네 조사와 (으)로에 붙여 본다: 은는·이가·을를·과와·(으)로 순서. */
function allFive(word: string): string[] {
  return ["은(는)", "이(가)", "을(를)", "과(와)", "(으)로"].map((mark) => resolveJosa(`${word}${mark}`));
}

describe("tagged authored particle interpolation", () => {
  it("keeps every interpolated value literal and resolves only the template grammar", () => {
    const name = "레이어은(는)", title = "말풍선", text = "책이(가) \n`{title}`";
    expect(resolveJosa`${name} / ${title}을(를) ${2}개 옮겼어요: ${text}`)
      .toBe("레이어은(는) / 말풍선을 2개 옮겼어요: " + text);
    expect(resolveJosa`Saved ${name} to ${text}.`).toBe("Saved " + name + " to " + text + ".");
    expect(resolveJosa`${"판"}(으)로 ${"서울"}(으)로`).toBe("판으로 서울로");
    expect(resolveJosa`${2}은(는) ${3}은(는)`).toBe("2는 3은");
  });
});

describe("두 벌로 적힌 조사를 하나로 고르기", () => {
  it.each([
    // [앞말, 은/는, 이/가, 을/를, 과/와, 으로/로]
    ["레이어 자르기", "는", "가", "를", "와", "로"],
    ["말풍선", "은", "이", "을", "과", "으로"],
    ["새벽", "은", "이", "을", "과", "으로"],
    ["서울", "은", "이", "을", "과", "로"],
    ["얇", "은", "이", "을", "과", "으로"],
    ["힣", "은", "이", "을", "과", "으로"],
    ["가", "는", "가", "를", "와", "로"],
  ])("한글은 받침으로 고르고 ㄹ 받침 뒤의 (으)로는 «로»로 쓴다: %s", (word, topic, subject, object, and, toward) => {
    expect(allFive(word)).toEqual([topic, subject, object, and, toward].map((josa) => `${word}${josa}`));
  });

  it.each([
    ["는(은)", "본은", "나는"],
    ["은(는)", "본은", "나는"],
    ["가(이)", "본이", "나가"],
    ["이(가)", "본이", "나가"],
    ["를(을)", "본을", "나를"],
    ["을(를)", "본을", "나를"],
    ["와(과)", "본과", "나와"],
    ["과(와)", "본과", "나와"],
    ["(으)로", "본으로", "나로"],
    ["으로(로)", "본으로", "나로"],
    ["로(으로)", "본으로", "나로"],
  ])("적은 순서가 달라도 같은 조사다: %s", (mark, withFinal, withoutFinal) => {
    expect(resolveJosa(`본${mark}`)).toBe(withFinal);
    expect(resolveJosa(`나${mark}`)).toBe(withoutFinal);
  });

  it.each([
    ["0", "은", "이", "을", "과", "으로"],
    ["1", "은", "이", "을", "과", "로"],
    ["2", "는", "가", "를", "와", "로"],
    ["3", "은", "이", "을", "과", "으로"],
    ["4", "는", "가", "를", "와", "로"],
    ["5", "는", "가", "를", "와", "로"],
    ["6", "은", "이", "을", "과", "으로"],
    ["7", "은", "이", "을", "과", "로"],
    ["8", "은", "이", "을", "과", "로"],
    ["9", "는", "가", "를", "와", "로"],
    ["1,250", "은", "이", "을", "과", "으로"],
    ["v1.2.0", "은", "이", "을", "과", "으로"],
    ["0.5", "는", "가", "를", "와", "로"],
    ["50%", "는", "가", "를", "와", "로"],
    ["-15°", "는", "가", "를", "와", "로"],
    ["1.5×", "는", "가", "를", "와", "로"],
    ["800px", "은", "이", "을", "과", "로"],
    ["10mm", "는", "가", "를", "와", "로"],
    ["2.5 cm", "는", "가", "를", "와", "로"],
    ["3m", "는", "가", "를", "와", "로"],
  ])("숫자와 단위는 읽는 소리로 고른다: %s", (word, topic, subject, object, and, toward) => {
    expect(allFive(word)).toEqual([topic, subject, object, and, toward].map((josa) => `${word}${josa}`));
  });

  it("대문자 약어는 글자 이름으로 읽어 L·M·N·R만 받침이 있다", () => {
    const withFinal = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].filter((letter) => resolveJosa(`A${letter}은(는)`).endsWith("은"));
    expect(withFinal).toEqual(["L", "M", "N", "R"]);
    const rieul = withFinal.filter((letter) => resolveJosa(`A${letter}(으)로`) === `A${letter}로`);
    expect(rieul).toEqual(["L", "R"]);
    expect(allFive("PNG")).toEqual(["PNG는", "PNG가", "PNG를", "PNG와", "PNG로"]);
    expect(allFive("VRM")).toEqual(["VRM은", "VRM이", "VRM을", "VRM과", "VRM으로"]);
    expect(allFive("URL")).toEqual(["URL은", "URL이", "URL을", "URL과", "URL로"]);
  });

  it.each([
    ["COLOR", "COLOR를"], ["POSTER", "POSTER를"], ["SHADOW", "SHADOW를"], ["MAIN", "MAIN을"], ["FINAL", "FINAL을"],
    ["LINE", "LINE을(를)"], ["CUT", "CUT을(를)"], ["TONE", "TONE을(를)"], ["TITLE", "TITLE을(를)"], ["FINAL CUT", "FINAL CUT을(를)"],
  ])("대문자로 적은 낱말은 약어가 아니라 소문자 낱말처럼 읽는다: %s", (word, expected) => {
    expect(resolveJosa(`${word}을(를)`)).toBe(expected);
    expect(resolveJosa(`${word.toLowerCase()}을(를)`)).toBe(expected.replace(word, word.toLowerCase()));
  });

  it("모음이 있어도 글자로 읽는 약어는 글자 이름을 따른다", () => {
    for (const word of ["OCR", "AR", "ABR", "EXR"]) {
      expect(resolveJosa(`${word}은(는)`), word).toBe(`${word}은`);
      expect(resolveJosa(`${word}(으)로`), word).toBe(`${word}로`);
    }
    for (const word of ["GIF", "JPEG", "API", "USB", "AI", "ID", "IP", "APNG", "ASE", "ACT", "ICC", "IK", "HUD", "LOD", "OST", "VOD", "OK"]) {
      expect(resolveJosa(`${word}은(는)`), word).toBe(`${word}는`);
    }
  });

  it("소문자가 섞인 낱말은 l·m·n으로 끝날 때만 받침이 있고, 소리가 갈리는 끝 글자는 두 벌을 그대로 둔다", () => {
    const outcome = [..."abcdefghijklmnopqrstuvwxyz"].map((letter) => {
      const resolved = resolveJosa(`Sa${letter}을(를)`);
      return resolved.endsWith("을(를)") ? "?" : resolved.at(-1) === "을" ? "O" : "-";
    });
    // a b c d e f g h i j k l m n o p q r s t u v w x y z
    expect(outcome.join("")).toBe("-????-?---?OOO-?---?------");
    expect(resolveJosa("Mail(으)로 옮겨요")).toBe("Mail로 옮겨요");
    expect(resolveJosa("Adam(으)로 옮겨요")).toBe("Adam으로 옮겨요");
    expect(resolveJosa("“Luke”은(는) 이미 있어요.")).toBe("“Luke”은(는) 이미 있어요.");
  });

  it("색 값은 글자마다 이름으로 읽어 늘 조사를 고른다", () => {
    expect(resolveJosa("색을 #1a2b3c(으)로 바꿨어요.")).toBe("색을 #1a2b3c로 바꿨어요.");
    expect(resolveJosa("색을 #00FF0B(으)로 바꿨어요.")).toBe("색을 #00FF0B로 바꿨어요.");
    expect(resolveJosa("색을 #1a2b30(으)로 바꿨어요.")).toBe("색을 #1a2b30으로 바꿨어요.");
  });

  it.each([
    ["“새벽”을(를) 바로 적용하지 못했어요.", "“새벽”을 바로 적용하지 못했어요."],
    ["'검'이(가) 삭제됐어요", "'검'이 삭제됐어요"],
    ["\"배경\"이(가) 있어요", "\"배경\"이 있어요"],
    ["‘바다’과(와) 비슷해요", "‘바다’와 비슷해요"],
    ["«표지»을(를) 열어요", "«표지»를 열어요"],
    ["「서점」은(는) 닫혔어요", "「서점」은 닫혔어요"],
    ["『바다』은(는) 닫혔어요", "『바다』는 닫혔어요"],
    ["`컷`이(가) 비었어요", "`컷`이 비었어요"],
    ["[오프닝]을(를) 골라요", "[오프닝]을 골라요"],
    ["〈하루〉은(는) 닫혔어요", "〈하루〉는 닫혔어요"],
    ["홍길동(주인공)은(는) 웃어요", "홍길동(주인공)은 웃어요"],
    ["하루(주인공, 고등학생(2학년))이(가) 웃어요", "하루(주인공, 고등학생(2학년))가 웃어요"],
    ["하루의 '표식'(유효 구간 3~7화)이(가) 없어요", "하루의 '표식'(유효 구간 3~7화)이 없어요"],
    ["'완료(Done)'(으)로 바꿨어요", "'완료(Done)'로 바꿨어요"],
    ["나눔고딕 (상업 이용 가능)(으)로 바꿔 보기", "나눔고딕 (상업 이용 가능)으로 바꿔 보기"],
    ["“쾅!!”을(를) 복사하지 못했어요", "“쾅!!”을 복사하지 못했어요"],
    ["“끝까지 버틴다…”을(를) 밀어붙여요", "“끝까지 버틴다…”를 밀어붙여요"],
    ["“어디 가?”(으)로 바꿨어요", "“어디 가?”로 바꿨어요"],
  ])("닫는 따옴표·대괄호·문장 부호와 소괄호 묶음은 건너뛰고 본다: %s", (input, expected) => {
    expect(resolveJosa(input)).toBe(expected);
  });

  it("조사 앞의 빈칸을 없앤다", () => {
    expect(resolveJosa("VRM 필수 본 이(가) 없어요")).toBe("VRM 필수 본이 없어요");
    expect(resolveJosa("영역 #3 을(를) 찾지 못했어요.")).toBe("영역 #3을 찾지 못했어요.");
  });

  it("문장 안의 조사를 저마다 앞말에 맞춘다", () => {
    expect(resolveJosa("하루은(는) 우산을(를) 얻으려 하지만, 비 때문에 선택을 해야 한다. 실패하면 우정이(가) 걸려 있다."))
      .toBe("하루는 우산을 얻으려 하지만, 비 때문에 선택을 해야 한다. 실패하면 우정이 걸려 있다.");
    expect(resolveJosa("배경을(를) 1.2.1(으)로 업데이트했어요.")).toBe("배경을 1.2.1로 업데이트했어요.");
    expect(resolveJosa("부제(으)로는 못 써요. 제목(으)로서만 써요.")).toBe("부제로는 못 써요. 제목으로서만 써요.");
  });

  it.each([
    "🎉을(를) 붙였어요",
    "明日은(는) 닫혔어요",
    "あした이(가) 있어요",
    "カット을(를) 옮겼어요",
    "ㅋㅋ이(가) 있어요",
    "“”이(가) 비었어요",
    "이(가) 비었어요",
    "{name}을(를) 옮겼어요",
    "닫는 괄호만 있는 이름)은(는) 셀 수 없어요",
    "Jack 이(가) 있어요",
  ])("읽는 소리를 모르면 두 벌과 빈칸을 그대로 둔다: %s", (input) => {
    expect(resolveJosa(input)).toBe(input);
  });

  it.each([
    "첫 줄이 끝났어요\n은(는)으로 시작한 줄",
    "비가 그쳤다. 은(는) 조사예요",
    "정말? 이(가) 맞아요",
  ])("줄 첫머리나 문장이 끝난 뒤에는 앞말이 없어 줄바꿈까지 그대로 둔다: %j", (input) => {
    expect(resolveJosa(input)).toBe(input);
  });

  it("«작가(이)라면»의 «가(이)»는 조사 두 벌이 아니다", () => {
    expect(resolveJosa("작가(이)라면 누구나")).toBe("작가(이)라면 누구나");
    expect(resolveJosa("본가(이) 없어요")).toBe("본이 없어요");
  });

  it("조사 표기가 없는 글은 한 글자도 바꾸지 않는다", () => {
    for (const text of ["", "Moved {name} up (2 of 3).", "나이(만)를 적어요", "을/를", "이(가격)", "로(써)"]) {
      expect(resolveJosa(text)).toBe(text);
    }
  });

  it("풀어쓴 한글로 온 이름도 받침을 안다", () => {
    expect(resolveJosa(`${"배경".normalize("NFD")}을(를) 넣었어요`)).toBe(`${"배경".normalize("NFD")}을 넣었어요`);
    expect(resolveJosa(`${"바다".normalize("NFD")}을(를) 넣었어요`)).toBe(`${"바다".normalize("NFD")}를 넣었어요`);
  });

  it("앞말이 다른 태그에 있으면 따로 받아 뒤 글만 돌려준다", () => {
    expect(resolveJosa("이(가) 주요 지표에서 앞서요.", "바다")).toBe("가 주요 지표에서 앞서요.");
    expect(resolveJosa("(으)로 검색 중이에요.", "‘서울’")).toBe("로 검색 중이에요.");
    expect(resolveJosa("이(가) 앞서고 강은(는) 뒤져요.", "바다")).toBe("가 앞서고 강은 뒤져요.");
  });

  it("두 벌 조사를 차례로 찾아 앞말과 고른 조사를 알려 주고, 고르지 못한 것은 null로 남긴다", () => {
    const text = "하루은(는) Mark를(을) 불렀다. 작가(이)라면 안다. Luke이(가) 왔다.";
    const expected = [
      { word: "하루", mark: "은(는)", choice: "는" },
      { word: "Mark", mark: "를(을)", choice: null },
      { word: "Luke", mark: "이(가)", choice: null },
    ];
    expect(findJosaMarks(text)).toEqual(expected);
    // 전역 정규식의 위치가 남아 두 번째부터 결과가 달라지는 일이 없어야 한다.
    expect(findJosaMarks(text)).toEqual(expected);
    expect(findJosaMarks("조사 표기가 없다")).toEqual([]);
  });

  it("첫 화면 묶음에 들어가도 되게 아무 모듈도 불러오지 않는다", () => {
    const source = readFileSync(new URL("./resolve-josa.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*import\b|\bimport\(|\brequire\(/mu);
  });
});
