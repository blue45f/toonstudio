// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DocumentDownloadSection } from "./DocumentDownloadSection";
import type { DownloadDocument } from "./document-download";

afterEach(() => {
  cleanup();
});

const SAMPLE_DOCUMENT: DownloadDocument = {
  title: "툰스튜디오 기능 지도",
  subtitle: "기획에서 발견까지",
  footerLabel: "툰스튜디오 기능 지도",
  fileBase: "toonstudio-features",
  sections: [
    {
      id: "plan",
      title: "기획·스토리",
      paragraphs: ["아이디어를 작품의 뼈대로 바꾼다."],
      bullets: ["스토리 랩"],
      tables: [],
    },
  ],
};

describe("DocumentDownloadSection", () => {
  it("PDF·DOCX·Markdown 버튼 세 개를 보여 준다", () => {
    render(
      <DocumentDownloadSection
        document={SAMPLE_DOCUMENT}
        locale="ko"
        heading="이 페이지를 문서로 내려받기"
        description="화면과 같은 정리본을 파일로 저장합니다."
        testId="features-download"
      />,
    );
    const section = screen.getByTestId("features-download");
    expect(section).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "이 페이지를 문서로 내려받기" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "PDF로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "DOCX로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Markdown으로 내려받기" })).toBeTruthy();
    expect(screen.getByText(/제출용 문서가 아닙니다/)).toBeTruthy();
  });

  it("영어 로케일에서는 영어 버튼을 보여 준다", () => {
    render(
      <DocumentDownloadSection
        document={SAMPLE_DOCUMENT}
        locale="en"
        heading="Download this page"
        description="Save the same summary as a file."
        testId="features-download"
      />,
    );
    expect(screen.getByRole("button", { name: "Download as PDF" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download as DOCX" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download as Markdown" })).toBeTruthy();
  });

  it("폰트·브라우저 내려받기가 막힌 환경에서는 실패 안내를 보여 준다", async () => {
    render(
      <DocumentDownloadSection
        document={SAMPLE_DOCUMENT}
        locale="ko"
        heading="이 페이지를 문서로 내려받기"
        description="화면과 같은 정리본을 파일로 저장합니다."
        testId="features-download"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "PDF로 내려받기" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("파일을 만들지 못했습니다");
    });
  });
});
