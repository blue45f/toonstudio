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

describe("조항 주소", () => {
  const openClauses = () => Array.from(document.querySelectorAll("details.policy-clause[open]"), (clause) => clause.closest("section")?.id);

  it.each([["이용약관", TermsPage], ["개인정보처리방침", PrivacyPage]])("%s: 주소가 가리키는 조항을 펼치고, 닫은 뒤 같은 링크를 다시 눌러도 펼친다", (_name, Page) => {
    window.history.replaceState(null, "", "#policy-section-4");
    render(<Page />);
    expect(openClauses()).toEqual(["policy-section-4"]);

    // 브라우저는 이미 가 있는 주소의 링크를 다시 누르면 popstate만 보낸다. jsdom은 보내지 않아 직접 보낸다.
    document.querySelector("details.policy-clause[open]")!.removeAttribute("open");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(openClauses()).toEqual(["policy-section-4"]);
  });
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

  it("문서 제목은 얇은 장면 띠의 h1 하나이고 조항 본문은 항목별 펼침이다", () => {
    const { container } = render(<TermsPage />);
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.textContent).toBe("이용약관");
    expect(title.closest("header")?.className).toContain("scene-head");
    expect(container.querySelectorAll("details.policy-clause").length).toBeGreaterThan(5);
  });

  it("filters TermsPage clauses via ?q= and keeps copy/CSV inside the more menu on both pages", () => {
    window.history.replaceState(null, "", "/terms?q=제1조");
    const termsView = render(<TermsPage />);

    expect(screen.getByRole("heading", { name: "제1조 (목적)", level: 2 })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /정책 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /조항 목차 CSV/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("policy-clause-search"), { target: { value: "" } });
    expect(window.location.search).toBe("");
    termsView.unmount();

    render(<PrivacyPage />);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /방침 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /조항 목차 CSV/ })).toBeTruthy();
  });
});
