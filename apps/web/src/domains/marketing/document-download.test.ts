import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";

import {
  buildDocumentDocx,
  buildDocumentMarkdown,
  buildDocumentPdf,
  documentDocxFilename,
  documentMarkdownFilename,
  documentPdfFilename,
  type DocumentPdfFontBytes,
  type DownloadDocument,
} from "./document-download";

/**
 * 공용 문서 내려받기 검증.
 * DOCX·PDF·Markdown 모두 같은 DownloadDocument에서 만들며, 표지·절 순서·
 * 표·꼬리말을 파일 내용으로 확인한다. PDF 텍스트 추출은 pdfjs-dist
 * legacy 빌드로 한다 (사업계획서 테스트와 같은 이유).
 */

const SAMPLE_DOCUMENT: DownloadDocument = {
  title: "툰스튜디오 기능 지도",
  subtitle: "기획에서 발견까지, 영역별 기능 정리",
  authorLine: "작성자 김희준 (1인 예비창업자, 팀 없음)",
  basisLine: "기준: 2026-06-27 수집 기준본 · 사업계획서 최종 제출본(2026-11-30 멘토 검토)",
  footerLabel: "툰스튜디오 기능 지도",
  fileBase: "toonstudio-features",
  sections: [
    {
      id: "plan",
      eyebrow: "01",
      title: "기획·스토리",
      lead: "아이디어를 작품의 뼈대로 바꾸는 단계",
      paragraphs: ["아이디어를 작품 설정과 시놉시스, 대본으로 정리한다."],
      bullets: ["스토리 설계", "세계관 설정"],
      tables: [
        {
          caption: "기획 영역 기능",
          headers: ["기능", "바로가기"],
          rows: [
            ["스토리 설계", "/story-lab"],
            ["세계관 설정", "/studio/storyworld"],
          ],
        },
      ],
      note: "베타 표시가 붙은 기능은 동작과 범위가 달라질 수 있다.",
    },
    {
      id: "pricing",
      title: "요금제 (부가세 제외)",
      paragraphs: ["개인 9,900원/월, 팀 5석 29,000원/월, 팀 15석 79,000원/월. 과금은 2027년 6월부터."],
      bullets: [],
      tables: [],
      note: null,
    },
  ],
};

const FORBIDDEN_TEAM_NAMES = ["이현우", "김수진", "박지훈", "최예린"];

function loadPdfFonts(): DocumentPdfFontBytes {
  const root = process.cwd();
  return {
    regular: new Uint8Array(
      readFileSync(
        join(root, "apps/web/public/fonts/business-plan-noto-sans-kr-regular-subset.ttf"),
      ),
    ),
    bold: new Uint8Array(
      readFileSync(
        join(root, "apps/web/public/fonts/business-plan-noto-sans-kr-bold-subset.ttf"),
      ),
    ),
  };
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data: bytes });
  const pdf = await loading.promise;
  const parts: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(""));
  }
  return parts.join("\n");
}

describe("공용 문서 DOCX 내려받기", () => {
  it("A4·맑은 고딕 12pt 문서에 표지와 절, 표를 담는다", async () => {
    const blob = await buildDocumentDocx(SAMPLE_DOCUMENT);
    expect(blob.size).toBeGreaterThan(5_000);
    expect(blob.type).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const documentXml = new TextDecoder().decode(files["word/document.xml"]);
    expect(documentXml).toContain('w:w="11907"');
    expect(documentXml).toContain('w:h="16839"');
    expect(documentXml).toContain("맑은 고딕");
    expect(documentXml).toContain("툰스튜디오 기능 지도");
    expect(documentXml).toContain("기획·스토리");
    expect(documentXml).toContain("요금제 (부가세 제외)");
    expect(documentXml).toContain("스토리 설계");
    expect(documentXml).toContain("/story-lab");
    expect(documentXml).toContain("개인 9,900원/월");
    expect(documentXml).toContain("팀 5석 29,000원/월");
    for (const name of FORBIDDEN_TEAM_NAMES) {
      expect(documentXml).not.toContain(name);
    }
    const footerXml = new TextDecoder().decode(files["word/footer1.xml"]);
    expect(footerXml).toContain("PAGE");
    expect(footerXml).not.toContain("<CURRENT>");
    expect(footerXml).toContain("툰스튜디오 기능 지도");
  });

  it("파일 이름이 문서별 ASCII fileBase에서 나온다", () => {
    expect(documentDocxFilename(SAMPLE_DOCUMENT)).toBe("toonstudio-features.docx");
    expect(documentPdfFilename(SAMPLE_DOCUMENT)).toBe("toonstudio-features.pdf");
    expect(documentMarkdownFilename(SAMPLE_DOCUMENT)).toBe("toonstudio-features.md");
  });
});

describe("공용 문서 PDF 내려받기", () => {
  it("부분집합 한글 폰트로 A4 PDF를 만들고 본문을 읽을 수 있다", async () => {
    const bytes = await buildDocumentPdf(SAMPLE_DOCUMENT, loadPdfFonts());
    expect(bytes.byteLength).toBeGreaterThan(10_000);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getTitle()).toBe("툰스튜디오 기능 지도");
    const firstPage = loaded.getPage(0);
    expect(firstPage.getWidth()).toBeCloseTo(595.28, 1);
    expect(firstPage.getHeight()).toBeCloseTo(841.89, 1);
    const text = await extractPdfText(bytes);
    expect(text).toContain("툰스튜디오 기능 지도");
    expect(text).toContain("기획·스토리");
    expect(text).toContain("스토리 설계");
    expect(text).toContain("개인 9,900원/월");
    expect(loaded.getAuthor()).toBe("김희준");
    for (const name of FORBIDDEN_TEAM_NAMES) {
      expect(text).not.toContain(name);
    }
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
  }, 120_000);
});

describe("공용 문서 Markdown 내려받기", () => {
  it("제목·절·목록·표를 Markdown으로 만든다", () => {
    const markdown = buildDocumentMarkdown(SAMPLE_DOCUMENT);
    expect(markdown).toContain("# 툰스튜디오 기능 지도");
    expect(markdown).toContain("## 01 — 기획·스토리");
    expect(markdown).toContain("**아이디어를 작품의 뼈대로 바꾸는 단계**");
    expect(markdown).toContain("- 스토리 설계");
    expect(markdown).toContain("### 기획 영역 기능");
    expect(markdown).toContain("| 기능 | 바로가기 |");
    expect(markdown).toContain("| 스토리 설계 | /story-lab |");
    expect(markdown).toContain("> 주의: 베타 표시가 붙은 기능은 동작과 범위가 달라질 수 있다.");
    expect(markdown).toContain("## 요금제 (부가세 제외)");
    for (const name of FORBIDDEN_TEAM_NAMES) {
      expect(markdown).not.toContain(name);
    }
  });
});
