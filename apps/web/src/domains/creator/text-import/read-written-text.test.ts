import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { parseStudioDialogueInterchangeFile } from "../lettering/studio-dialogue-interchange-file";
import { readStoryManuscript } from "../planning/story-beats/story-manuscript-import";
import { readWrittenText } from "./read-written-text";

/** 브라우저에는 옛 인코딩으로 쓰는 기능이 없어서, 읽기 표를 뒤집어 쓴다. */
function encode(text: string, label: "euc-kr" | "shift_jis"): Uint8Array<ArrayBuffer> {
  const decoder = new TextDecoder(label);
  const table = new Map<string, readonly number[]>();
  for (let first = 0x81; first <= 0xfe; first += 1) {
    for (let second = 0x40; second <= 0xfe; second += 1) {
      const letter = decoder.decode(new Uint8Array([first, second]));
      if ([...letter].length === 1 && letter !== "\uFFFD" && !table.has(letter)) table.set(letter, [first, second]);
    }
  }
  return new Uint8Array([...text].flatMap((letter) => {
    if (letter.charCodeAt(0) < 0x80) return [letter.charCodeAt(0)];
    const pair = table.get(letter);
    if (!pair) throw new Error(`${label}에 없는 글자: ${letter}`);
    return pair;
  }));
}

const KOREAN = "1화 비 오는 골목\r\n\r\n지우: 여기서 뭐 해?\r\n(민서가 우산을 내밀며 웃는다) \"같이 갈래?\"\r\n";
const JAPANESE = "第一話 雨の路地\r\nユイ「ここで何してるの？」\r\nミナが傘を差し出して笑う。\r\n";

describe("사람이 쓴 글 파일 읽기", () => {
  it("UTF-8은 BOM이 있어도 없어도 그대로 읽고, 빈 줄도 남긴다", async () => {
    expect(await readWrittenText(new File([KOREAN], "대본.txt"))).toBe(KOREAN);
    expect(await readWrittenText(new File(["\uFEFF", KOREAN], "대본.txt"))).toBe(KOREAN);
    expect(await readWrittenText(new File([], "빈 글.txt"))).toBe("");
  });

  it("메모장의 «ANSI»나 한국어 엑셀의 CSV처럼 CP949로 저장한 글을 읽는다", async () => {
    expect(await readWrittenText(new File([encode(KOREAN, "euc-kr")], "대본.txt"))).toBe(KOREAN);
    const csv = "page,panel,speaker,text\r\n1,1,지우,여기서 뭐 해?\r\n1,2,민서,\"같이 갈래?\"\r\n";
    expect(await readWrittenText(new File([encode(csv, "euc-kr")], "대사.csv"))).toBe(csv);
  });

  it("일본어 Shift-JIS와 UTF-16으로 저장한 글을 읽는다", async () => {
    expect(await readWrittenText(new File([encode(JAPANESE, "shift_jis")], "台本.txt"))).toBe(JAPANESE);
    const units = Uint16Array.from([...`\uFEFF${KOREAN}`].map((letter) => letter.charCodeAt(0)));
    expect(await readWrittenText(new File([units], "대본.txt"))).toBe(KOREAN);
  });

  it("글이 아닌 파일은 깨진 글로 넣지 않고 실패로 알린다", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0xff, 0xfe, 0x00, 0x81]);
    await expect(readWrittenText(new File([png], "그림.txt"))).rejects.toThrow("글 파일이 아니거나");
  });
});

describe("글을 여는 화면이 쓰는 경로", () => {
  it("한국어 엑셀이 저장한 대사 CSV를 읽고, 글이 아닌 파일은 해석기의 안내로 거절한다", async () => {
    const csv = "page,panel,speaker,text\r\n1,1,지우,여기서 뭐 해?\r\n";
    const { document } = await parseStudioDialogueInterchangeFile("csv", new File([encode(csv, "euc-kr")], "대사.csv"));
    expect(document.cues).toEqual([expect.objectContaining({ page: 1, panel: 1, speaker: "지우", text: "여기서 뭐 해?" })]);
    await expect(parseStudioDialogueInterchangeFile("csv", new File([new Uint8Array([0x89, 0xff, 0x00, 0x81])], "그림.csv"))).rejects.toMatchObject({ code: "INVALID_ENCODING" });
  });

  it("스토리 편집기가 메모장 원고와 워드 원고를 빈 줄까지 열고, 글이 아니면 읽지 못했다고 알린다", async () => {
    const { signal } = new AbortController();
    const lines = KOREAN.replaceAll("\r\n", "\n").trim();
    expect(await readStoryManuscript(new File([encode(KOREAN, "euc-kr")], "1화.txt"), signal)).toBe(lines);
    const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text.replaceAll('"', "&quot;")}</w:t></w:r></w:p>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.split("\n").map(paragraph).join("")}</w:body></w:document>`;
    const word = zipSync({ "word/document.xml": strToU8(xml) });
    expect(await readStoryManuscript(new File([new Uint8Array(word)], "1화.docx"), signal)).toBe(lines);
    await expect(readStoryManuscript(new File([new Uint8Array([0x89, 0xff, 0x00, 0x81])], "그림.txt"), signal)).rejects.toMatchObject({ code: "read" });
  });
});
