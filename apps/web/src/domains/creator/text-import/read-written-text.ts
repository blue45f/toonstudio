/** 글 파일 고르기의 `accept`. */
export const WRITTEN_TEXT_ACCEPT =
  ".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const isWordDocument = (name: string): boolean => /\.docx$/iu.test(name);

/** 사람이 쓴 글 파일(소설, 대본, 자막, 대사표)을 읽는다. 읽을 수 없으면 깨진 글을 돌려주지 않고 실패한다. */
export async function readWrittenText(file: File): Promise<string> {
  return decodeWrittenText(new Uint8Array(await file.arrayBuffer()), file.name);
}

/**
 * 메모장에서 «ANSI»로 저장한 글과 한국어 엑셀이 저장한 CSV는 UTF-8이 아니라서, 그냥 읽으면 글이 통째로 깨진다.
 * UTF-8로 읽히지 않을 때만 판별기를 불러와 CP949, Shift-JIS, UTF-16 가운데 맞는 것으로 읽는다.
 */
export async function decodeWrittenText(bytes: Uint8Array<ArrayBuffer>, name = ""): Promise<string> {
  if (isWordDocument(name)) {
    const { extractScenarioDocumentFromInput } = await import("@toonstudio/studio-format-gateway/docx-scenario-extractor");
    return (await extractScenarioDocumentFromInput(bytes, name)).normalizedText;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const { decodeLegacyLayerNameBytes } = await import("@toonstudio/studio-format-gateway/legacy-layer-name-decoder");
    const { text, detectedEncoding } = decodeLegacyLayerNameBytes(bytes);
    if (detectedEncoding === "fallback-utf8") throw new Error("글 파일이 아니거나 읽을 수 없는 문자로 저장된 파일이에요.");
    return text;
  }
}
