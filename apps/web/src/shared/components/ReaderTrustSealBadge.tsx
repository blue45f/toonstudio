import { CheckCircle2, CircleHelp, CircleMinus, Globe2, Mic2, ShieldCheck, ShieldOff } from "lucide-react";

import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  formatReaderTrustSealLabel,
  verifyReaderTrustSealDigest,
  type ReaderTrustSealLevel,
  type ReaderTrustSealPayload,
} from "@/shared/lib/reader-trust-seal";
import {
  SEAL_REVOCATION_REASON_LABELS,
  type ReaderTrustSealLiveStatus,
  type SealRevocationReasonCode,
} from "@/shared/lib/reader-trust-seal-revocation";
import { cn } from "@/shared/lib/utils";

const bi = (ko: string, en: string) =>
  translateBilingualValueForActiveLocale("ReaderTrustSealBadge", ko, en);

/** 인증 수준 이름의 영어. 한국어 이름은 formatReaderTrustSealLabel이 정본이다. */
function levelLabelEn(level: ReaderTrustSealLevel): string {
  if (level === "verified-10-stage") return "Clean IP 10-stage certified";
  if (level === "verified-commercial") return "Commercially cleared assets certified";
  return "Copyright certification pending";
}

/** 철회 사유 이름의 영어. 한국어 이름은 SEAL_REVOCATION_REASON_LABELS가 정본이다. */
const REVOCATION_REASON_EN: Readonly<Record<SealRevocationReasonCode, string>> = {
  "font-license-expired": "Outsourced font license expired",
  "voice-contract-terminated": "Voice actor contract terminated",
  "asset-takedown": "External asset rights withdrawn",
  "manual-compliance-hold": "Legal and compliance hold",
};

function isRevocationReasonCode(value: unknown): value is SealRevocationReasonCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REVOCATION_REASON_EN, value);
}

/**
 * 철회·만료·서명 불일치 안내. 서버가 만든 한국어 요약 대신 사유 코드와 운영자가 적은 사유로 문구를 만들어
 * 화면 언어를 따른다. 사유 코드가 비었거나 알 수 없으면 사유 없이 철회 사실만 알린다.
 */
function describeInactiveSeal(liveStatus: ReaderTrustSealLiveStatus): string {
  if (liveStatus.effectiveStatus === "expired") {
    return bi(
      "인증 기간이 끝났어요. 다시 확인받기 전까지는 효력이 없어요.",
      "This certification has expired. It has no effect until it is checked again.",
    );
  }
  if (liveStatus.effectiveStatus === "tampered") {
    return bi("인증 서명이 맞지 않아 효력이 없어요.", "The certification signature does not match, so it has no effect.");
  }
  const revocation = liveStatus.matchedRevocation;
  if (!revocation || !isRevocationReasonCode(revocation.reasonCode)) {
    return bi("인증이 철회됐어요.", "This certification was revoked.");
  }
  const reason = bi(SEAL_REVOCATION_REASON_LABELS[revocation.reasonCode], REVOCATION_REASON_EN[revocation.reasonCode]);
  const detail = typeof revocation.reasonDetail === "string" ? revocation.reasonDetail.trim() : "";
  if (!detail) {
    return formatI18nTemplate(bi("인증이 철회됐어요. 사유: {reason}", "This certification was revoked. Reason: {reason}"), {
      reason,
    });
  }
  return formatI18nTemplate(
    bi("인증이 철회됐어요. 사유: {reason} ({detail})", "This certification was revoked. Reason: {reason} ({detail})"),
    { reason, detail },
  );
}

/** AI 학습(TDM) 거부 항목. 권리자가 밝히지 않은 값(null)은 허용으로 읽지 않고 확인 전이라고만 알린다. */
function AiTrainingFact({ optOut }: { readonly optOut: boolean | null }) {
  if (optOut === true) {
    return (
      <>
        <ShieldCheck className="size-3 text-accent" aria-hidden />
        <span>{bi("AI 무단 학습 금지(TDMRep)", "AI training reserved (TDMRep)")}</span>
      </>
    );
  }
  if (optOut === false) {
    return (
      <>
        <CircleMinus className="size-3 text-fg-3" aria-hidden />
        <span>{bi("AI 학습 허용(TDMRep)", "AI training allowed (TDMRep)")}</span>
      </>
    );
  }
  return (
    <>
      <CircleHelp className="size-3 text-fg-3" aria-hidden />
      <span>{bi("AI 학습 거부 여부 확인 전", "AI training reservation not confirmed")}</span>
    </>
  );
}

/**
 * 독자 열람 페이지·작품 상세 카드에 표시되는 클린 IP 트러스트 배지 컴포넌트.
 * 10단계 프로비넌스 감사 해시와 AI 학습 금지·성우 음성권 동의·실시간 철회 상태를 한눈에 공개한다.
 * 인증이 유효하지 않으면(철회·만료·서명 불일치) 확인 항목을 그리지 않고 그 사유만 알린다.
 */
export function ReaderTrustSealBadge({
  seal,
  compact = false,
  liveStatus,
}: {
  readonly seal: ReaderTrustSealPayload;
  readonly compact?: boolean;
  readonly liveStatus?: ReaderTrustSealLiveStatus;
}) {
  useBilingualI18nRevision();
  const digestValid = liveStatus ? liveStatus.digestValid : verifyReaderTrustSealDigest(seal);
  const isActive = !liveStatus || liveStatus.effectiveStatus === "active";
  const effectiveLevel = liveStatus ? liveStatus.effectiveLevel : seal.level;
  const verified = digestValid && isActive && effectiveLevel !== "unverified";
  const showFacts = digestValid && isActive;
  let label: string;
  if (!digestValid) {
    label = bi("인증 해시 불일치", "Certification hash mismatch");
  } else if (liveStatus && liveStatus.effectiveStatus === "revoked") {
    label = bi("인증 철회됨", "Certification revoked");
  } else if (liveStatus && liveStatus.effectiveStatus === "expired") {
    label = bi("인증 만료됨", "Certification expired");
  } else {
    label = bi(formatReaderTrustSealLabel(seal), levelLabelEn(seal.level));
  }

  if (compact) {
    return (
      <span
        data-testid="reader-trust-seal-pill"
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.65rem] font-bold",
          verified
            ? "border-good/30 bg-good/10 text-good"
            : "border-warn/30 bg-warn/10 text-warn",
        )}
      >
        {verified ? (
          <ShieldCheck className="size-3" aria-hidden />
        ) : (
          <ShieldOff className="size-3" aria-hidden />
        )}
        <span>{label}</span>
      </span>
    );
  }

  return (
    <details
      data-testid="reader-trust-seal-card"
      className="rounded-xl border border-line bg-card p-3 text-fg"
    >
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <span className="inline-flex items-center gap-1.5">
          {verified ? (
            <ShieldCheck className="size-4 text-good" aria-hidden />
          ) : (
            <ShieldOff className="size-4 text-warn" aria-hidden />
          )}
          <span>{label}</span>
        </span>
        <span className="rounded bg-raised px-2 py-0.5 font-mono text-[0.6rem] text-fg-3">
          {seal.verifiedStagesCount}/{seal.totalStagesCount} · {seal.sealDigestHash}
        </span>
      </summary>

      {liveStatus && liveStatus.effectiveStatus !== "active" ? (
        <p
          role="alert"
          data-testid="reader-trust-seal-revocation-alert"
          className="mt-2 rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-1.5 text-[0.64rem] font-bold text-warn"
        >
          {describeInactiveSeal(liveStatus)}
        </p>
      ) : null}
      {showFacts ? (
        <ul data-testid="reader-trust-seal-facts" className="mt-2.5 flex flex-wrap gap-1.5 text-[0.65rem] text-fg-2">
          <li className="inline-flex items-center gap-1 rounded-md border border-line bg-raised px-2 py-1">
            {seal.commercialAssetsCleared ? (
              <>
                <CheckCircle2 className="size-3 text-good" aria-hidden />
                <span>{bi("상업 클린 소재 인증", "Commercial assets cleared")}</span>
              </>
            ) : (
              <>
                <CircleMinus className="size-3 text-fg-3" aria-hidden />
                <span>{bi("소재 검토 필요", "Asset review needed")}</span>
              </>
            )}
          </li>
          <li className="inline-flex items-center gap-1 rounded-md border border-line bg-raised px-2 py-1">
            <AiTrainingFact optOut={seal.aiTrainingOptOut} />
          </li>
          {seal.voiceConsentVerified ? (
            <li className="inline-flex items-center gap-1 rounded-md border border-line bg-raised px-2 py-1">
              <Mic2 className="size-3 text-good" aria-hidden />
              <span>{bi("정식 성우 음성권 계약 인증", "Voice actor rights contract verified")}</span>
            </li>
          ) : null}
          {seal.globalLocalesCount > 0 ? (
            <li className="inline-flex items-center gap-1 rounded-md border border-line bg-raised px-2 py-1">
              <Globe2 className="size-3 text-accent" aria-hidden />
              <span>
                {formatI18nTemplate(
                  bi("글로벌 {count}개국 현지화 검증", "Localization verified for {count} countries"),
                  { count: seal.globalLocalesCount },
                )}
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
    </details>
  );
}
