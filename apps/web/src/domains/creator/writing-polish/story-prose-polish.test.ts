import { describe, expect, it } from "vitest";

import { suggestStoryPolish } from "./story-prose-polish";
import { applyWritingPolishSuggestions } from "./studio-writing-polish";

const originals = (text: string) => suggestStoryPolish(text).map((item) => item.original);

describe("이야기 글 다듬기", () => {
  it("지문만 고치고 따옴표 안의 대사는 건너뛴다", () => {
    const text = [
      "“다시 또 왔구나. 잊혀진 줄 알았는데.” 노인은 다시 또 웃었다.",
      '"다시 또 만났네." 민지가 말했다.',
      "그는 ‘다시 또 시작이군’ 하고 생각했다.",
      "문이 저절로 열려졌다.",
    ].join("\n");
    expect(originals(text)).toEqual(["노인은 다시 또 웃었다.", "문이 저절로 열려졌다."]);
    expect(applyWritingPolishSuggestions(text, suggestStoryPolish(text))).toBe([
      "“다시 또 왔구나. 잊혀진 줄 알았는데.” 노인은 다시 웃었다.",
      '"다시 또 만났네." 민지가 말했다.',
      "그는 ‘다시 또 시작이군’ 하고 생각했다.",
      "문이 저절로 열렸다.",
    ].join("\n"));
  });

  it("닫지 않은 따옴표는 그 줄 끝까지만 대사로 본다", () => {
    expect(originals("“다시 또 왔구나.\n그는 다시 또 문을 열었다.")).toEqual(["그는 다시 또 문을 열었다."]);
  });

  it("'이름: 대사' 줄은 건너뛰고 지문과 나레이션 줄은 본다", () => {
    const text = "민지: 다시 또 만났네.\n장면: 문이 저절로 열려졌다.\n나레이션: 잊혀진 이름이었다.";
    expect(originals(text)).toEqual(["장면: 문이 저절로 열려졌다.", "나레이션: 잊혀진 이름이었다."]);
  });

  it("빼면 말투나 뜻이 달라지는 첫머리 말과 '것이다'는 고치자고 하지 않는다", () => {
    expect(originals("사실 그는 처음부터 알고 있었다. 말하자면 그것은 거짓말이었다.")).toEqual([]);
    expect(originals("그는 끝내 돌아오지 못하고, 이야기는 여기서 시작되는 것이다.")).toEqual([]);
  });

  it("컷 구분선과 되풀이한 장면 머리말을 똑같은 문장으로 세지 않는다", () => {
    const heading = "장면: 비가 쏟아지는 한밤의 학교 옥상, 멀리 네온사인이 번진다";
    expect(originals(`${heading}\n---------------\n민지가 뛰어온다.\n---------------\n${heading}`)).toEqual([]);
  });

  it("지나치게 긴 덩어리는 견주어 볼 수 없어 제안하지 않는다", () => {
    expect(originals(`${"바람이 불고 ".repeat(200)}다시 또 비가 내렸다.`)).toEqual([]);
  });

  it("한글이 없는 글에는 제안하지 않는다", () => {
    expect(suggestStoryPolish("He opened the door. He opened the door.")).toEqual([]);
  });
});
