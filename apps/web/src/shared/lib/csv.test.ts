// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCsvDocument,
  downloadCsvFile,
  escapeCsvCell,
  parseCsvRecords,
  sanitizeCsvFilenameSegment,
  serializeCsvRows,
} from "./csv";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("shared csv utility", () => {
  it("수식 인젝션 접두어와 RFC-4180 따옴표·개행을 안전하게 이스케이프한다", () => {
    expect(escapeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-SUM(A1)")).toBe("'-SUM(A1)");
    expect(escapeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    expect(escapeCsvCell("\tab")).toBe("'\tab");
    expect(escapeCsvCell("hello, \"world\"\nnext")).toBe('"hello, ""world""\nnext"');
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(42)).toBe("42");
    expect(escapeCsvCell(true)).toBe("true");
  });

  it("buildCsvDocument·serializeCsvRows·parseCsvRecords 왕복 직렬화를 지원한다", () => {
    const csv = buildCsvDocument(
      ["id", "line"],
      [
        ["1", 'say "hi"\nline2'],
        ["2", " leading "],
      ],
      { sanitizeFormula: false, quoteWhitespace: true, trailingNewline: true },
    );
    expect(csv.startsWith("\uFEFFid,line\r\n")).toBe(true);
    const parsed = parseCsvRecords(csv);
    expect(parsed.ok).toBe(true);
    expect(parsed.hadBom).toBe(true);
    expect(serializeCsvRows(parsed.records, { quoteWhitespace: true, trailingNewline: true })).toBe(csv);
    expect(parsed.records).toEqual([
      ["id", "line"],
      ["1", 'say "hi"\nline2'],
      ["2", " leading "],
    ]);
  });

  it("닫히지 않은 큰따옴표 입력에 오류를 보고하고 안전한 파일명을 만든다", () => {
    const unclosed = parseCsvRecords('a,b\n1,"broken');
    expect(unclosed.ok).toBe(false);
    expect(unclosed.errors.length).toBe(1);

    expect(sanitizeCsvFilenameSegment('  ep/1: "title"  ')).toBe("ep1-title");
    expect(sanitizeCsvFilenameSegment("   ", "fallback")).toBe("fallback");
  });

  it("downloadCsvFile이 UTF-8 CSV Blob을 만들고 앵커 클릭 후 URL을 해제한다", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:csv-test");
    const revokeObjectUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    downloadCsvFile("report.csv", "\uFEFFa,b\r\n1,2");

    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrl.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:csv-test");
  });
});
