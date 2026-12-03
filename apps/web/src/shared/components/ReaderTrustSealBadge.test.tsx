// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { buildReaderTrustSeal, type ReaderTrustSealInput } from "@/shared/lib/reader-trust-seal";
import type { ReaderTrustSealLiveStatus, SealRevocationEntry } from "@/shared/lib/reader-trust-seal-revocation";

import { ReaderTrustSealBadge } from "./ReaderTrustSealBadge";

const initialLanguage = useI18n.getState().lang;

function sealWith(overrides: Partial<ReaderTrustSealInput> = {}) {
  return buildReaderTrustSeal({
    seriesTitle: "황녀의 검",
    verifiedStagesCount: 10,
    totalStagesCount: 10,
    commercialAssetsCleared: true,
    aiTrainingOptOut: true,
    voiceConsentVerified: true,
    globalLocalesCount: 3,
    masterAuditHash: "fnv1a-12345678",
    ...overrides,
  });
}

function revokedStatus(revocation: SealRevocationEntry | null): ReaderTrustSealLiveStatus {
  return {
    effectiveStatus: "revoked",
    effectiveLevel: "unverified",
    digestValid: true,
    matchedRevocation: revocation,
    summary: "서버 요약은 그리지 않는다",
    evaluatedAtIso: "2026-12-03T00:00:00.000Z",
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("ReaderTrustSealBadge", () => {
  it("renders verified 10-stage label in both compact pill and expandable card modes", () => {
    const seal = sealWith();

    const { rerender } = render(<ReaderTrustSealBadge seal={seal} compact />);
    expect(screen.getByTestId("reader-trust-seal-pill").textContent).toContain(
      "클린 IP 10단계 완전 인증작",
    );

    rerender(<ReaderTrustSealBadge seal={seal} />);
    const card = screen.getByTestId("reader-trust-seal-card");
    expect(card.textContent).toContain("정식 성우 음성권 계약 인증");
    expect(card.textContent).toContain("글로벌 3개국 현지화 검증");
  });

  it("철회된 인증은 확인 항목을 숨기고, 사유 코드와 운영자가 적은 사유로 철회를 알린다", () => {
    const seal = sealWith();
    render(
      <ReaderTrustSealBadge
        seal={seal}
        liveStatus={revokedStatus({
          revocationId: "REV-1",
          sealDigestHash: seal.sealDigestHash,
          reasonCode: "font-license-expired",
          reasonDetail: "타이틀 폰트 만료",
          revokedAtIso: "2026-12-02T00:00:00.000Z",
        })}
      />,
    );

    const card = screen.getByTestId("reader-trust-seal-card");
    expect(card.textContent).toContain("인증 철회됨");
    expect(screen.queryByTestId("reader-trust-seal-facts")).toBeNull();
    expect(card.textContent).not.toContain("상업 클린 소재 인증");
    expect(card.textContent).not.toContain("AI 무단 학습 금지");
    expect(card.textContent).not.toContain("정식 성우 음성권 계약 인증");
    expect(screen.getByTestId("reader-trust-seal-revocation-alert").textContent).toBe(
      "인증이 철회됐어요. 사유: 외주 폰트 라이선스 만료 (타이틀 폰트 만료)",
    );
  });

  it("사유가 비어 있는 예전 철회 기록도 undefined를 보여 주지 않는다", () => {
    const legacy = { revocationId: "REV-LEGACY", revokedAtIso: "2026-12-02T00:00:00.000Z" } as unknown as SealRevocationEntry;
    render(<ReaderTrustSealBadge seal={sealWith()} liveStatus={revokedStatus(legacy)} />);

    const alert = screen.getByTestId("reader-trust-seal-revocation-alert");
    expect(alert.textContent).toBe("인증이 철회됐어요.");
    expect(screen.getByTestId("reader-trust-seal-card").textContent).not.toContain("undefined");
  });

  it("서명 해시가 맞지 않으면 확인 항목을 그리지 않는다", () => {
    const tampered = { ...sealWith(), seriesTitle: "바꿔치기한 작품" };
    render(<ReaderTrustSealBadge seal={tampered} />);

    expect(screen.getByTestId("reader-trust-seal-card").textContent).toContain("인증 해시 불일치");
    expect(screen.queryByTestId("reader-trust-seal-facts")).toBeNull();
  });

  it.each([
    [true, "AI 무단 학습 금지(TDMRep)"],
    [false, "AI 학습 허용(TDMRep)"],
    [null, "AI 학습 거부 여부 확인 전"],
  ] as const)("AI 학습 거부 값 %s는 '%s'로 보여 준다", (aiTrainingOptOut, expected) => {
    render(<ReaderTrustSealBadge seal={sealWith({ aiTrainingOptOut })} />);

    const facts = screen.getByTestId("reader-trust-seal-facts");
    expect(facts.textContent).toContain(expected);
    expect(facts.textContent).not.toContain("TDM 허용 설정");
  });

  it("상업 소재를 확인하지 않은 인증에는 초록 확인 표시 대신 검토 필요를 보여 준다", () => {
    render(<ReaderTrustSealBadge seal={sealWith({ commercialAssetsCleared: false, verifiedStagesCount: 0 })} />);

    const commercialFact = screen.getByTestId("reader-trust-seal-facts").firstElementChild;
    expect(commercialFact?.textContent).toBe("소재 검토 필요");
    expect(commercialFact?.querySelector(".text-good")).toBeNull();
  });

  it("영어로 바꾸면 배지 이름·확인 항목·철회 사유를 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    const seal = sealWith({ aiTrainingOptOut: null });

    const { rerender } = render(<ReaderTrustSealBadge seal={seal} compact />);
    expect(screen.getByTestId("reader-trust-seal-pill").textContent).toBe("Clean IP 10-stage certified");

    rerender(<ReaderTrustSealBadge seal={seal} />);
    const facts = screen.getByTestId("reader-trust-seal-facts");
    expect(facts.textContent).toContain("Commercial assets cleared");
    expect(facts.textContent).toContain("AI training reservation not confirmed");
    expect(facts.textContent).toContain("Localization verified for 3 countries");
    expect(facts.textContent).not.toMatch(/[가-힣]/u);

    rerender(
      <ReaderTrustSealBadge
        seal={seal}
        liveStatus={revokedStatus({
          revocationId: "REV-EN",
          sealDigestHash: seal.sealDigestHash,
          reasonCode: "voice-contract-terminated",
          reasonDetail: "",
          revokedAtIso: "2026-12-02T00:00:00.000Z",
        })}
      />,
    );
    expect(screen.getByTestId("reader-trust-seal-card").textContent).toContain("Certification revoked");
    expect(screen.getByTestId("reader-trust-seal-revocation-alert").textContent).toBe(
      "This certification was revoked. Reason: Voice actor contract terminated",
    );
  });
});
