import { describe, expect, it, vi } from "vitest";

import {
  extractParagraphsFromOoxmlDocumentXml,
  extractScenarioDocumentFromInput,
  MAX_TONE_FILE_BYTES,
  parseToneStyleFileContent,
  SCENARIO_DOCUMENT_LIMITS,
  serializeToneStyleFileContent,
} from "../docx-scenario-extractor";

const namespace =
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const document = (content: string): string =>
  `<w:document xmlns:w="${namespace}"><w:body>${content}</w:body></w:document>`;

describe("시나리오 문서 경계와 OOXML 실제 문단", () => {
  it.each(["w", "alternate", ""])(
    "접두사 '%s'의 네임스페이스를 기준으로 한국어 본문을 읽는다",
    (prefix) => {
      const tag = prefix ? `${prefix}:` : "";
      const declaration = prefix ? `xmlns:${prefix}` : "xmlns";
      const xml = `<${tag}document ${declaration}="${namespace}"><${tag}body><${tag}p><${tag}r><${tag}t>원고 &amp; 대사</${tag}t></${tag}r></${tag}p></${tag}body></${tag}document>`;
      expect(extractParagraphsFromOoxmlDocumentXml(xml)).toEqual([
        "원고 & 대사",
      ]);
    }
  );
  it("Strict OOXML과 분리된 텍스트 런, 탭, 줄바꿈, CDATA, 숫자 문자를 보존한다", () => {
    const xml = document(
      "<w:p><w:r><w:t>앞 &#x1F600;</w:t><w:tab/><w:t><![CDATA[<내용>]]></w:t><w:br/><w:t>뒤 &#54620;</w:t></w:r></w:p>"
    ).replace(namespace, "http://purl.oclc.org/ooxml/wordprocessingml/main");
    expect(extractParagraphsFromOoxmlDocumentXml(xml)).toEqual([
      "앞 😀 <내용>\n뒤 한",
    ]);
  });
  it("주석과 삭제된 변경 추적 본문은 원고에 복원하지 않는다", () => {
    const xml = document(
      "<w:p><w:r><w:t>유지</w:t></w:r><!-- <w:t>주석</w:t> --><w:del><w:r><w:t>삭제</w:t></w:r></w:del><w:ins><w:r><w:t> 추가</w:t></w:r></w:ins></w:p>"
    );
    expect(extractParagraphsFromOoxmlDocumentXml(xml)).toEqual(["유지 추가"]);
  });
  it.each([
    '<!DOCTYPE document [<!ENTITY x SYSTEM "file:///etc/passwd">]>' +
      document(""),
    document("<w:p><w:r><w:t>&unknown;</w:t></w:r></w:p>"),
    document("<w:p><w:r><w:t>&toString;</w:t></w:r></w:p>"),
    document("<w:p><w:r><w:t>&amp</w:t></w:r></w:p>"),
    document("<w:p><w:r><w:t>&#0;</w:t></w:r></w:p>"),
    document("<w:p><w:r><w:t>&#xD800;</w:t></w:r></w:p>"),
    document("<w:p><w:r></w:p>"),
    document("<w:p bad='one' bad='two'/>"),
    document("<w:p bad=unquoted/>"),
    document("<unknown:p/>"),
    document("<w:p><w:t>missing"),
    document("<w:p/>") + document("<w:p/>"),
  ])("잘못된 문서를 조용히 빈 문서로 바꾸지 않는다: %s", (xml) => {
    expect(() => extractParagraphsFromOoxmlDocumentXml(xml)).toThrow(/XML/u);
  });
  it("닫히지 않은 반복 문단은 중첩 검사로 즉시 거부한다", () => {
    expect(() =>
      extractParagraphsFromOoxmlDocumentXml(document("<w:p>".repeat(50_000)))
    ).toThrow(/문단|중첩/u);
  });
  it("문단, 전체 텍스트, XML 깊이 상한을 적용한다", () => {
    expect(() =>
      extractParagraphsFromOoxmlDocumentXml(
        document(
          "<w:p><w:t>a</w:t></w:p>".repeat(
            SCENARIO_DOCUMENT_LIMITS.paragraphs + 1
          )
        )
      )
    ).toThrow(/문단/u);
    expect(() =>
      extractParagraphsFromOoxmlDocumentXml(
        document(
          `<w:p><w:t>${"a".repeat(
            SCENARIO_DOCUMENT_LIMITS.textBytes + 1
          )}</w:t></w:p>`
        )
      )
    ).toThrow(/크기/u);
    expect(() =>
      extractParagraphsFromOoxmlDocumentXml(document("<w:r>".repeat(129)))
    ).toThrow(/중첩/u);
  });
  it("큰 Blob은 arrayBuffer를 할당하기 전에 차단한다", async () => {
    const blob = new Blob(["small"]);
    Object.defineProperty(blob, "size", {
      value: SCENARIO_DOCUMENT_LIMITS.archiveBytes + 1,
    });
    const read = vi.spyOn(blob, "arrayBuffer");
    await expect(
      extractScenarioDocumentFromInput(blob, "large.docx")
    ).rejects.toThrow(/32MB/u);
    expect(read).not.toHaveBeenCalled();
  });
  it("일반 텍스트 입력과 UTF-8 바이트에도 상한과 디코딩 검사를 적용한다", async () => {
    await expect(
      extractScenarioDocumentFromInput(
        "a".repeat(SCENARIO_DOCUMENT_LIMITS.textBytes + 1),
        "draft.txt"
      )
    ).rejects.toThrow(/2MB/u);
    await expect(
      extractScenarioDocumentFromInput(
        new Uint8Array([0xc0, 0xaf]),
        "draft.txt"
      )
    ).rejects.toThrow();
    expect(
      await extractScenarioDocumentFromInput(
        "\uFEFF첫줄\r둘째\r\n셋째",
        "draft.txt"
      )
    ).toMatchObject({
      normalizedText: "첫줄\n둘째\n셋째",
      paragraphs: ["첫줄", "둘째", "셋째"],
    });
  });
});

describe(".ton 파일은 계약과 같은 타입·범위를 지킨다", () => {
  it.each([
    "[]",
    '{"labelKo":1}',
    '{"signatureDirectivesKo":[]}',
    '{"sentenceCadence":"unknown"}',
    '{"endingRegister":"unknown"}',
    '{"sensoryDensity":1.1}',
    '{"sensoryDensity":null}',
    '{"sensoryDensity":"0.5"}',
    '{"unknown":true}',
    '{"labelKo":""}',
    JSON.stringify({ signatureDirectivesKo: "a".repeat(601) }),
  ])("잘못된 프로필은 사용자 오류로 거부한다: %s", (raw) => {
    expect(() => parseToneStyleFileContent(raw)).toThrow(/\.ton/u);
  });
  it("파일 크기와 이름을 제한하고 정상 사용자 문체를 왕복한다", () => {
    expect(() =>
      parseToneStyleFileContent("a".repeat(MAX_TONE_FILE_BYTES + 1))
    ).toThrow(/64KiB/u);
    expect(() =>
      parseToneStyleFileContent("문체 지침", "../unsafe.ton")
    ).toThrow(/파일 이름/u);
    const profile = parseToneStyleFileContent(
      "이름: 누아르\n문체: hardboiled\n지침: 짧은 행동과 대사.",
      "noir.ton"
    );
    expect(
      parseToneStyleFileContent(
        serializeToneStyleFileContent(profile),
        profile.fileName
      )
    ).toEqual(profile);
  });
});
