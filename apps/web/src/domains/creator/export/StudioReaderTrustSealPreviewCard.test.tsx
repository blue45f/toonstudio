// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BUILTIN_STUDIO_WORKFLOW_PACKS } from "../assistant/studio-workflow-pack";

import { StudioReaderTrustSealPreviewCard } from "./StudioReaderTrustSealPreviewCard";

import { useI18n } from "@/shared/lib/i18n-core";

const initialLanguage = useI18n.getState().lang;

function renderCard() {
  return render(
    <StudioReaderTrustSealPreviewCard
      seriesTitle="별빛 연대기"
      pack={BUILTIN_STUDIO_WORKFLOW_PACKS[0]}
    />,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("StudioReaderTrustSealPreviewCard", () => {
  it("샘플 데이터로 만든 예시임을 밝히고, 하드코딩 값에서 나온 검증·승계 주장을 하지 않는다", () => {
    renderCard();

    const card = screen.getByTestId("studio-reader-trust-seal-preview-card");
    expect(card.getAttribute("aria-label")).toBe("예시 데이터로 본 독자 배지 미리보기");
    expect(card.textContent).toContain("예시 데이터로 본 독자 배지 미리보기");
    expect(screen.getByTestId("reader-trust-seal-preview-status").textContent).toBe("실제 인증이 아니에요");
    expect(screen.getByTestId("reader-trust-seal-preview-note").textContent).toContain(
      "사람 감수와 성우 동의는 실제 체크 상태와 상관없이 '확인됨'으로 넣은 예시 값이에요",
    );
    expect(screen.getByTestId("reader-trust-seal-preview-note").textContent).toContain(
      "독자 페이지에는 운영자가 발급한 인증만 보여요",
    );
    expect(card.textContent).toContain("독자에게 보일 모양(예시)");
    expect(card.textContent).not.toContain("서명 해시 검증됨");
    expect(card.textContent).not.toContain("승계 가능");
    expect(screen.queryByTestId("reader-trust-seal-digest-status")).toBeNull();
    expect(screen.getByTestId("derivative-ip-clearance-list").textContent).toContain("숏폼 무빙툰: 예시 통과");
  });

  it("쓰는 곳이 없는 트러스트 배지 JSON 복사 버튼을 두지 않는다", () => {
    renderCard();

    expect(screen.queryByRole("button", { name: /JSON/u })).toBeNull();
    expect(screen.getByTestId("studio-reader-trust-seal-preview-card").textContent).not.toContain("JSON");
  });

  it("철회·재발급을 시뮬레이션으로 보여 주고 컴팩트 배지로 바꿔 볼 수 있다", () => {
    renderCard();

    fireEvent.click(screen.getByLabelText("폰트 만료 철회 시뮬레이션"));
    expect(screen.getByTestId("reader-trust-seal-revocation-alert").textContent).toBe(
      "인증이 철회됐어요. 사유: 외주 폰트 라이선스 만료 (외주 타이틀 폰트 연간 라이선스 만료 시뮬레이션)",
    );
    expect(screen.queryByTestId("reader-trust-seal-facts")).toBeNull();
    expect(screen.getByTestId("reader-trust-seal-preview-status").textContent).toBe(
      "철회 시뮬레이션 · 실제 인증이 아니에요",
    );
    expect(screen.getByTestId("derivative-ip-clearance-list").textContent).toContain("숏폼 무빙툰: 예시 차단");

    const reissue = screen.getByTestId("one-click-reissue-seal-btn");
    expect(reissue.textContent).toBe("대체 폰트로 재발급 시뮬레이션");
    fireEvent.click(reissue);
    const banner = screen.getByTestId("reader-trust-seal-reissued-banner");
    expect(banner.textContent).toContain("재발급 시뮬레이션 완료");
    expect(banner.textContent).toContain("Pretendard Commercial (OFL)");
    expect(screen.getByTestId("reader-trust-seal-preview-status").textContent).toBe(
      "재발급 시뮬레이션 · 실제 인증이 아니에요",
    );
    expect(screen.getByTestId("derivative-ip-clearance-list").textContent).toContain("숏폼 무빙툰: 예시 통과");

    fireEvent.click(screen.getByLabelText("카드용 컴팩트 배지 보기"));
    expect(screen.getByTestId("reader-trust-seal-pill").textContent).toContain("클린 IP 10단계 완전 인증작");
  });

  it("영어로 바꾸면 예시·시뮬레이션 문구를 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    renderCard();

    const card = screen.getByTestId("studio-reader-trust-seal-preview-card");
    expect(card.getAttribute("aria-label")).toBe("Reader badge preview from sample data");
    expect(screen.getByTestId("reader-trust-seal-preview-status").textContent).toBe("Not a real certification");
    expect(screen.getByTestId("reader-trust-seal-preview-note").textContent).toContain(
      "Reader pages only show certifications issued by an operator.",
    );
    expect(card.textContent).toContain("How readers would see it (example)");
    expect(screen.getByTestId("derivative-ip-clearance-list").textContent).toContain(
      "Short-form motion comic: example pass",
    );

    expect(screen.getByTestId("reader-trust-seal-card").textContent).toContain("Clean IP 10-stage certified");
    expect(screen.getByTestId("reader-trust-seal-facts").textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByLabelText("Simulate a font-expiry revocation"));
    expect(screen.getByTestId("reader-trust-seal-preview-status").textContent).toBe(
      "Revocation simulation · Not a real certification",
    );
    // 배지 이름과 철회 안내도 화면 언어를 따른다(서버·시뮬레이션의 한국어 요약을 그대로 그리지 않는다).
    expect(screen.getByTestId("reader-trust-seal-card").textContent).toContain("Certification revoked");
    const alert = screen.getByTestId("reader-trust-seal-revocation-alert");
    expect(alert.textContent).toBe(
      "This certification was revoked. Reason: Outsourced font license expired (Simulated expiry of the outsourced title font's annual license)",
    );
    expect(alert.textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByRole("button", { name: "Simulate a reissue with a replacement font" }));
    expect(screen.getByTestId("reader-trust-seal-reissued-banner").textContent).toContain("Reissue simulation done");
    fireEvent.click(screen.getByLabelText("Show the compact card badge"));
    expect(screen.getByTestId("reader-trust-seal-pill").textContent).toBe("Clean IP 10-stage certified");
  });
});
