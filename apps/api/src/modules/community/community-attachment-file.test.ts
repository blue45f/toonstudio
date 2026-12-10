import { describe, expect, it } from "vitest";
import { prepareCommunityAttachmentFile } from "./community-attachment-file";
import { validateCommunityMp4, validateCommunityWebm } from "./community-attachment-video";
import type { CommunityAttachmentContentType } from "@toonstudio/contracts/community-attachments";

function prepare(bytes: Buffer, fileName = "원고.md", contentType: CommunityAttachmentContentType = "text/markdown") {
  return prepareCommunityAttachmentFile({ fileName, contentType, byteLength: bytes.length }, {
    buffer: bytes, size: bytes.length, mimetype: contentType, originalname: fileName,
  });
}
function box(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8); header.writeUInt32BE(data.length + 8); header.write(type, 4);
  return Buffer.concat([header, data]);
}
const mp4 = Buffer.concat([box("ftyp", Buffer.from("isom0000isom")), box("moov", Buffer.from("0000mvhd0000trak")), box("mdat", Buffer.from([0, 1]))]);
function ebml(id: number[], payload: Buffer): Buffer {
  if (payload.length >= 127) throw new Error("small_fixture_required");
  return Buffer.concat([Buffer.from([...id, 0x80 | payload.length]), payload]);
}
const webm = Buffer.concat([
  ebml([0x1a, 0x45, 0xdf, 0xa3], ebml([0x42, 0x82], Buffer.from("webm"))),
  ebml([0x18, 0x53, 0x80, 0x67], Buffer.concat([
    ebml([0x16, 0x54, 0xae, 0x6b], Buffer.from("V_VP9")), ebml([0x1f, 0x43, 0xb6, 0x75], Buffer.from([1])),
  ])),
]);

describe("첨부 파일 실제 바이트 검사", () => {
  it("UTF-8 한국어 텍스트를 보존하고 이름으로 HTML을 실행하지 않는다", () => {
    const bytes = Buffer.from("# 내 원고\n한글\t<script>예시</script>\n");
    const result = prepare(bytes);
    expect(result.bytes).toEqual(bytes); expect(result.digest).toMatch(/^[a-f0-9]{64}$/u);
    bytes.fill(0); expect(result.bytes[0]).toBe(35);
  });
  it.each([Buffer.from([0xff, 0xfe, 0x41]), Buffer.from([65, 0, 66]), Buffer.from([0x1b, 91])])("비 UTF-8·바이너리 제어 바이트를 받지 않는다", (bytes) => {
    expect(() => prepare(bytes)).toThrow();
  });
  it("선언한 크기·MIME·업로드 바이트 불일치를 받지 않는다", () => {
    const input = { fileName: "a.txt", contentType: "text/plain" as const, byteLength: 2 };
    expect(() => prepareCommunityAttachmentFile(input, undefined)).toThrow();
    expect(() => prepareCommunityAttachmentFile(input, { buffer: Buffer.from("aa"), size: 2, mimetype: "image/png", originalname: "a.txt" })).toThrow();
    expect(() => prepareCommunityAttachmentFile(input, { buffer: Buffer.from("aaa"), size: 2, mimetype: "text/plain", originalname: "a.txt" })).toThrow();
  });
  it("PDF 헤더·trailer를 확인하고 숨긴 실행 이름·첨부·암호화·압축 객체를 거절한다", () => {
    const document = (extra = "") => Buffer.from(`%PDF-1.7\n1 0 obj <</Type /Catalog /Pages 2 0 R ${extra}>> endobj\n2 0 obj <</Type /Pages /Count 0>> endobj\nstartxref\n9\n%%EOF\n`);
    expect(prepare(document(), "수업.pdf", "application/pdf").bytes).toEqual(document());
    for (const name of ["/JavaScript", "/J#53", "/OpenAction", "/EmbeddedFile", "/Encrypt", "/ObjStm"]) {
      expect(() => prepare(document(name), "a.pdf", "application/pdf")).toThrow();
    }
    expect(() => prepare(Buffer.from("<html>not PDF</html>"), "a.pdf", "application/pdf")).toThrow();
  });
  it("MP4 컨테이너 경계·브랜드·moov·mdat를 검사한다 (코덱 디코딩은 별도)", () => {
    expect(() => validateCommunityMp4(mp4)).not.toThrow();
    for (const bytes of [mp4.subarray(0, -1), Buffer.from("plain text"), box("ftyp", Buffer.from("xxxx0000xxxx"))]) {
      expect(() => validateCommunityMp4(bytes)).toThrow();
    }
    const corrupted = Buffer.from(mp4); corrupted.writeUInt32BE(0xffffffff);
    expect(() => validateCommunityMp4(corrupted)).toThrow();
  });
  it("WebM EBML 문서 유형·영상 트랙·클러스터를 검사한다", () => {
    expect(() => validateCommunityWebm(webm)).not.toThrow();
    expect(() => validateCommunityWebm(webm.subarray(0, -1))).toThrow();
    const changed = Buffer.from(webm); changed.write("nope", changed.indexOf("webm"));
    expect(() => validateCommunityWebm(changed)).toThrow();
    expect(() => validateCommunityWebm(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toThrow();
  });
});
