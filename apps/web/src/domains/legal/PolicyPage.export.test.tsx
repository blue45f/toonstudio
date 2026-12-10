// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { getStaticPolicyDocument } from "./policy-content";
import { buildPolicyClausesCsv, parsePolicyQuery } from "./policy-page-csv";
import { PrivacyPage, TermsPage } from "./PolicyPage";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/terms");
});

describe("PolicyPage CSV & routerless URL filter", () => {
  it("parses ?q= and builds formula-safe UTF-8 BOM clauses CSV", () => {
    expect(parsePolicyQuery("?q=제1조")).toBe("제1조");
    expect(parsePolicyQuery("")).toBe("");

    const doc = {
      ...getStaticPolicyDocument("terms-of-service"),
      body: "제1조 (=목적)\n본문",
    };
    const csv = buildPolicyClausesCsv(doc, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("제1조 (=목적)");
  });

  it("문서 제목은 본문 글꼴·문서 머리 크기 단계로 그린다(표시 글꼴 0)", () => {
    render(<TermsPage />);
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.className).toContain("font-sans");
    expect(title.className).toContain("text-[clamp(2rem,6vw,3.25rem)]");
    expect(title.className).toContain("break-keep");
    expect(title.className).not.toContain("font-display");
  });

  it("filters TermsPage clauses via ?q= and renders 44px controls on PrivacyPage", () => {
    window.history.replaceState(null, "", "/terms?q=제1조");
    const termsView = render(<TermsPage />);

    expect(screen.getByRole("heading", { name: "제1조 (목적)", level: 2 })).toBeTruthy();
    expect(screen.getByTestId("policy-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("policy-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("policy-clause-search"), { target: { value: "" } });
    expect(window.location.search).toBe("");
    termsView.unmount();

    render(<PrivacyPage />);
    expect(screen.getByTestId("privacy-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("privacy-export-csv").className).toContain("min-h-11");
  });
});
