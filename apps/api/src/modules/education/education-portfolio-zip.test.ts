import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { buildEducationPortfolioZip } from "./education-portfolio-zip";

describe("교육 포트폴리오 ZIP 생성기", () => {
  it("허용된 경로의 항목을 저장형 ZIP으로 묶고 SHA-256을 돌려준다", () => {
    const json = Buffer.from(
      JSON.stringify({ version: 1, kind: "personal" }),
      "utf8",
    );
    const md = Buffer.from("# 포트폴리오\n", "utf8");
    const result = buildEducationPortfolioZip([
      { path: "portfolio.json", bytes: json },
      { path: "portfolio.md", bytes: md },
    ]);
    expect(result.bytes.subarray(0, 4)).toEqual(
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    );
    expect(result.sha256).toBe(
      createHash("sha256").update(result.bytes).digest("hex"),
    );
    const text = result.bytes.toString("utf8");
    expect(text).toContain("portfolio.json");
    expect(text).toContain("portfolio.md");
    expect(text).toContain("# 포트폴리오");
  });

  it("반 전체 내보내기의 학생 폴더 경로를 허용한다", () => {
    const studentId = "11111111-2222-3333-4444-555555555555";
    const result = buildEducationPortfolioZip([
      { path: "manifest.json", bytes: Buffer.from("{}", "utf8") },
      { path: "README.md", bytes: Buffer.from("# 반 포트폴리오\n", "utf8") },
      {
        path: `students/${studentId}/portfolio.json`,
        bytes: Buffer.from("{}", "utf8"),
      },
      {
        path: `students/${studentId}/portfolio.md`,
        bytes: Buffer.from("# 학생\n", "utf8"),
      },
    ]);
    expect(result.bytes.length).toBeGreaterThan(0);
  });

  it("허용 목록 밖의 경로는 거부한다", () => {
    expect(() =>
      buildEducationPortfolioZip([
        { path: "../etc/passwd", bytes: Buffer.from("x", "utf8") },
      ]),
    ).toThrow("education_portfolio_zip_path");
    expect(() =>
      buildEducationPortfolioZip([
        { path: "students/not-a-uuid/portfolio.json", bytes: Buffer.from("x", "utf8") },
      ]),
    ).toThrow("education_portfolio_zip_path");
  });

  it("빈 항목·중복 경로·빈 목록은 거부한다", () => {
    expect(() =>
      buildEducationPortfolioZip([
        { path: "portfolio.json", bytes: Buffer.alloc(0) },
      ]),
    ).toThrow("education_portfolio_zip_empty");
    expect(() =>
      buildEducationPortfolioZip([
        { path: "portfolio.json", bytes: Buffer.from("{}", "utf8") },
        { path: "portfolio.json", bytes: Buffer.from("{}", "utf8") },
      ]),
    ).toThrow("education_portfolio_zip_entries");
    expect(() => buildEducationPortfolioZip([])).toThrow(
      "education_portfolio_zip_entries",
    );
  });
});
