import { describe, expect, it } from "vitest";
import { MAX_MANUSCRIPT_BYTES, MAX_MANUSCRIPT_CHARACTERS, readStoryManuscript, validateManuscriptText } from "./story-manuscript-import";

describe("텍스트 원고 가져오기", () => {
  it("UTF-8 한글·BOM·줄바꿈을 보존해 기존 대본에 전달한다", async () => {
    const file = new File(["\uFEFF[컷 1]\r\n민지: 안녕\r장면 둘"], "원고.md", { type: "text/markdown" });
    await expect(readStoryManuscript(file, new AbortController().signal)).resolves.toBe("[컷 1]\n민지: 안녕\n장면 둘");
  });

  it("빈 파일과 잘못된 UTF-8을 성공으로 처리하지 않는다", async () => {
    await expect(readStoryManuscript(new File([" \n"], "빈.txt"), new AbortController().signal)).rejects.toMatchObject({ code: "empty" });
    await expect(readStoryManuscript(new File([new Uint8Array([0xff, 0xfe, 0xfd])], "손상.txt"), new AbortController().signal)).rejects.toMatchObject({ code: "read" });
  });

  it("원고 한도를 조용히 잘라내지 않고 거절한다", () => {
    expect(validateManuscriptText("가".repeat(MAX_MANUSCRIPT_CHARACTERS))).toHaveLength(MAX_MANUSCRIPT_CHARACTERS);
    expect(() => validateManuscriptText("가".repeat(MAX_MANUSCRIPT_CHARACTERS + 1))).toThrow("length");
  });

  it("파일 바이트 한도를 읽기 전에 확인한다", async () => {
    const file = new File(["원고"], "큰.txt");
    Object.defineProperty(file, "size", { value: MAX_MANUSCRIPT_BYTES + 1 });
    await expect(readStoryManuscript(file, new AbortController().signal)).rejects.toMatchObject({ code: "size" });
  });

  it("이미 취소됐거나 읽는 도중 취소된 결과를 전달하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(readStoryManuscript(new File(["원고"], "원고.txt"), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    const pending = new AbortController();
    const file = new File(["원고"], "늦은.txt");
    let finish: ((buffer: ArrayBuffer) => void) | undefined;
    Object.defineProperty(file, "arrayBuffer", { value: () => new Promise<ArrayBuffer>((resolve) => { finish = resolve; }) });
    const result = readStoryManuscript(file, pending.signal);
    pending.abort(); finish?.(new TextEncoder().encode("늦은 원고").buffer);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });
});
