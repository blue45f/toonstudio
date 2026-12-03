import { FlaskConical, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import { evaluateAgencySubmissionBatch } from "./studio-agency-submission-preview";
import {
  buildDerivativeIpChainManifest,
  DERIVATIVE_IP_MEDIUM_LABELS,
  type DerivativeIpMedium,
} from "./studio-derivative-ip-chain-bridge";
import { verifySeriesIpProvenanceChain } from "./studio-ip-provenance-chain-verifier";
import { buildIpSlateFundDdReport } from "./studio-ip-slate-fund-dd";
import { buildGlobalLocalizationRightsManifest } from "./studio-localization-rights-chain";
import { buildReaderTrustSealFromAudit } from "./studio-reader-trust-seal-bridge";
import { runSeriesCommercialPipeline } from "./studio-rights-monetization-pipeline";
import { evaluateVoiceSynthesisConsentLedger } from "./studio-voice-synthesis-consent-ledger";

import type { StudioWorkflowPack } from "../assistant/studio-workflow-pack";

import { ReaderTrustSealBadge } from "@/shared/components/ReaderTrustSealBadge";
import { useT } from "@/shared/lib/i18n";
import {
  buildReissuedReaderTrustSeal,
  type SealReissuanceRecord,
} from "@/shared/lib/reader-trust-seal-reissuance";
import {
  buildSealRevocationLedger,
  type SealRevocationEntry,
} from "@/shared/lib/reader-trust-seal-revocation";
import { cn } from "@/shared/lib/utils";

import "./studio-reader-trust-seal-preview-i18n";

const SAMPLE_LUMA_9X8 = new Uint8Array(72).map((_, idx) => (idx * 19) % 256);
const FIXED_PARTICIPANTS = [
  { role: "story" as const, displayName: "원작자", sharePercent: 50 },
  { role: "art" as const, displayName: "작화가", sharePercent: 35 },
  { role: "bg3d-assistant" as const, displayName: "3D·배경 어시스턴트", sharePercent: 15 },
];

/** 파생 매체 이름의 번역 키. 한국어 기본 문구는 DERIVATIVE_IP_MEDIUM_LABELS가 정본이다. */
const DERIVATIVE_MEDIUM_LABEL_KEYS: Readonly<Record<DerivativeIpMedium, string>> = {
  "movingtoon-shortform": "studio.trustSealPreview.medium.movingtoonShortform",
  "merchandise-goods": "studio.trustSealPreview.medium.merchandiseGoods",
  novelization: "studio.trustSealPreview.medium.novelization",
  "video-adaptation": "studio.trustSealPreview.medium.videoAdaptation",
};

/**
 * 독자 열람 페이지·작품 카드에 배지가 어떤 모양으로 보일지, 철회·재발급·파생 IP 승계 판정이 어떻게 바뀌는지를
 * 샘플 데이터로 보여 주는 예시 카드. 실제 인증이 아니다. 사람 감수·성우 동의 같은 확인 항목은 실제 체크 상태를 읽지 않고
 * 예시 값으로 넣으며, 독자 페이지에는 운영자가 발급한 인증만 보인다(apps/web/src/domains/catalog/use-title-trust-seal.ts).
 */
export function StudioReaderTrustSealPreviewCard({
  seriesTitle = "내 연재작",
  pack,
  episodeFeeKrw = 2_000_000,
}: {
  readonly seriesTitle?: string;
  readonly pack: StudioWorkflowPack;
  readonly episodeFeeKrw?: number;
}) {
  const t = useT();
  const [compactPreview, setCompactPreview] = useState(false);
  const [simulateFontRevocation, setSimulateFontRevocation] = useState(false);
  const [reissuedRecord, setReissuedRecord] = useState<SealReissuanceRecord | null>(null);
  // 철회 사유 설명은 배지 안내 문구에 그대로 들어가므로 화면 언어를 따른다.
  const revocationDetail = t(
    "studio.trustSealPreview.revocationDetail",
    "외주 타이틀 폰트 연간 라이선스 만료 시뮬레이션",
  );

  const { baseSeal, activeRevocationEntry, activeSeal, derivativeManifest } = useMemo(() => {
    const ts = "2026-11-20T00:00:00.000Z";
    const subId = `SUB-${pack.id}`;
    const pipeline = runSeriesCommercialPipeline({
      seriesTitle,
      rightsHolder: pack.teamPolicyLock?.teamLabel ?? "ToonStudio Creator",
      tier: "episode-serialization-only",
      participants: FIXED_PARTICIPANTS,
      episodes: [1, 2, 3].map((ep) => ({
        episodeLabel: `${ep}화`,
        pack,
        cuts: [{ cutId: `${subId}-ep${ep}-c01`, luma9x8: SAMPLE_LUMA_9X8 }],
        baseLicenseFeeKrw: episodeFeeKrw,
      })),
      platformFeeBps: 500,
      timestampIso: ts,
    });

    const batch = evaluateAgencySubmissionBatch(
      [
        {
          submissionId: subId,
          seriesTitle,
          rightsHolder: pack.teamPolicyLock?.teamLabel ?? "ToonStudio Creator",
          pack,
          episodeCount: 3,
          proposedEpisodeFeeKrw: episodeFeeKrw,
          tier: "episode-serialization-only",
          participants: FIXED_PARTICIPANTS,
          platformFeeBps: 500,
        },
      ],
      ts,
    );

    const dd = buildIpSlateFundDdReport({
      fundName: "ToonStudio IP Slate",
      batchReport: batch,
      targetSlateBudgetKrw: 10_000_000,
      evaluatedAtIso: ts,
    });

    const receiptHash = pipeline.seriesDossier.episodes[0]?.integrityHash ?? "";
    const packageHash = pipeline.deliveryPackages[0]?.packageIntegrityHash ?? "";

    // 예시 값: 사람 감수·성우 동의는 실제 체크 상태와 상관없이 "확인됨"으로 넣는다(카드 안내 문구와 짝).
    const locManifest = buildGlobalLocalizationRightsManifest({
      seriesTitle,
      episodeLabel: "1화",
      sourceReceiptIntegrityHash: receiptHash,
      sourcePackageIntegrityHash: packageHash,
      tracks: [
        {
          locale: "en-US",
          translatorLabel: "북미 현지화 팀",
          letteringFontAsset: "ToonStudio Sans EN",
          letteringFontLicense: "MIT",
          sfxAssetLicense: "CC0",
          aiTranslationUsed: true,
          humanPostEdited: true,
          includesVoiceDubbing: true,
          voiceActorConsentVerified: true,
        },
        {
          locale: "ja-JP",
          translatorLabel: "일본 현지화 팀",
          letteringFontAsset: "Source Han Sans JP",
          letteringFontLicense: "MIT",
          sfxAssetLicense: "CC0",
          aiTranslationUsed: true,
          humanPostEdited: true,
          includesVoiceDubbing: true,
          voiceActorConsentVerified: true,
        },
      ],
      issuedAtIso: ts,
    });

    const voiceLedger = evaluateVoiceSynthesisConsentLedger({
      seriesTitle,
      episodeLabel: "1화",
      sourceReceiptIntegrityHash: receiptHash,
      localizationChainHash: locManifest.localizationChainHash,
      contracts: [
        {
          contractId: "VA-MAIN-01",
          characterName: "주연 캐릭터 A",
          voiceActorName: "전속 성우 1",
          allowedLocales: ["en-US", "ja-JP"],
          allowAiVoiceClone: true,
          allowModelTrainingReuse: false,
          royaltyPerEpisodeKrw: 300_000,
          consentExpiresAtIso: "2028-12-31T23:59:59.000Z",
        },
      ],
      request: {
        targetLocales: ["en-US", "ja-JP"],
        usesAiVoiceClone: true,
        usesModelTrainingReuse: false,
        releaseAtIso: "2026-12-01T00:00:00.000Z",
      },
      evaluatedAtIso: ts,
    });

    const audit10 = verifySeriesIpProvenanceChain(pipeline, dd, locManifest, voiceLedger);
    const builtSeal = buildReaderTrustSealFromAudit({
      audit: audit10,
      deliveryPackage: pipeline.deliveryPackages[0],
      localizationManifest: locManifest,
      voiceLedger,
      issuedAtIso: ts,
    });

    const revEntry: SealRevocationEntry | null = simulateFontRevocation
      ? {
          revocationId: "REV-SIM-FONT-01",
          sealDigestHash: builtSeal.sealDigestHash,
          reasonCode: "font-license-expired",
          reasonDetail: revocationDetail,
          revokedAtIso: "2026-11-20T00:00:00.000Z",
        }
      : null;

    const revocationLedger = buildSealRevocationLedger({
      entries: revEntry ? [revEntry] : [],
      updatedAtIso: ts,
    });

    const effectiveSeal =
      reissuedRecord && reissuedRecord.supersedesSealDigestHash === builtSeal.sealDigestHash
        ? reissuedRecord.reissuedSeal
        : builtSeal;

    const manifest = buildDerivativeIpChainManifest({
      seal: effectiveSeal,
      revocationLedger,
      asOfIso: "2026-11-21T00:00:00.000Z",
      requests: [
        {
          medium: "movingtoon-shortform",
          projectTitle: `${seriesTitle} 숏폼 무빙툰`,
          partnerName: "ToonStudio Motion",
          targetLocales: ["en-US", "ja-JP"],
          requiresVoiceSynthesis: true,
        },
        {
          medium: "merchandise-goods",
          projectTitle: `${seriesTitle} 굿즈 에디션`,
          partnerName: "Studio Goods",
          targetLocales: [],
          requiresVoiceSynthesis: false,
        },
        {
          medium: "video-adaptation",
          projectTitle: `${seriesTitle} 영상화 패키지`,
          partnerName: "IP Video Partners",
          targetLocales: ["en-US"],
          requiresVoiceSynthesis: true,
        },
      ],
    });

    return {
      baseSeal: builtSeal,
      activeRevocationEntry: revEntry,
      activeSeal: effectiveSeal,
      derivativeManifest: manifest,
    };
  }, [seriesTitle, pack, episodeFeeKrw, simulateFontRevocation, reissuedRecord, revocationDetail]);

  function handleSimulatedReissue() {
    if (!activeRevocationEntry) return;
    const res = buildReissuedReaderTrustSeal({
      previousSeal: baseSeal,
      revocationEntry: activeRevocationEntry,
      remediationProof: {
        resolvedReasonCode: activeRevocationEntry.reasonCode,
        replacementAssetLabel: "Pretendard Commercial (OFL)",
        evidenceReferenceId: "LIC-OFL-AUTO-2026",
        verifiedBy: "ToonStudio Auto-Reissuance",
      },
      reissuedAtIso: "2026-11-21T00:00:00.000Z",
    });
    if (res.ok && res.record) {
      setReissuedRecord(res.record);
    }
  }

  const isRevokedAndUnrecovered =
    derivativeManifest.sourceLiveStatus.effectiveStatus === "revoked" && !reissuedRecord;
  let statusLabel = t("studio.trustSealPreview.status.example", "실제 인증이 아니에요");
  if (reissuedRecord) {
    statusLabel = t("studio.trustSealPreview.status.reissued", "재발급 시뮬레이션 · 실제 인증이 아니에요");
  } else if (isRevokedAndUnrecovered) {
    statusLabel = t("studio.trustSealPreview.status.revoked", "철회 시뮬레이션 · 실제 인증이 아니에요");
  }
  const title = t("studio.trustSealPreview.title", "예시 데이터로 본 독자 배지 미리보기");

  return (
    <section
      data-testid="studio-reader-trust-seal-preview-card"
      aria-label={title}
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3 text-fg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <FlaskConical className="size-4 text-fg-3" aria-hidden />
          <span>{title}</span>
        </div>
        <span
          data-testid="reader-trust-seal-preview-status"
          className="inline-flex items-center gap-1 rounded bg-warn/10 px-2 py-0.5 text-[0.62rem] font-bold text-warn"
        >
          {statusLabel}
        </span>
      </div>

      <p
        data-testid="reader-trust-seal-preview-note"
        className="text-[0.64rem] leading-relaxed text-fg-2 [word-break:keep-all]"
      >
        {t("studio.trustSealPreview.note", "샘플 회차·참여자·현지화 트랙·성우 계약으로 계산한 예시예요. 사람 감수와 성우 동의는 실제 체크 상태와 상관없이 '확인됨'으로 넣은 예시 값이에요. 독자 페이지에는 운영자가 발급한 인증만 보여요.")}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-line bg-raised/60 p-2.5">
        <div className="flex flex-col gap-1">
          <span className="text-[0.6rem] font-semibold text-fg-3">
            {t("studio.trustSealPreview.badgeCaption", "독자에게 보일 모양(예시)")}
          </span>
          <ReaderTrustSealBadge
            seal={activeSeal}
            compact={compactPreview}
            liveStatus={derivativeManifest.sourceLiveStatus}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2 text-[0.64rem] font-semibold text-fg-2">
            <input
              type="checkbox"
              checked={compactPreview}
              onChange={(event) => setCompactPreview(event.target.checked)}
              className="accent-accent"
            />
            <span>{t("studio.trustSealPreview.compactToggle", "카드용 컴팩트 배지 보기")}</span>
          </label>
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2 text-[0.64rem] font-semibold text-fg-2">
            <input
              type="checkbox"
              checked={simulateFontRevocation}
              onChange={(event) => {
                setSimulateFontRevocation(event.target.checked);
                setReissuedRecord(null);
              }}
              className="accent-accent"
            />
            <span>{t("studio.trustSealPreview.revocationToggle", "폰트 만료 철회 시뮬레이션")}</span>
          </label>
          {isRevokedAndUnrecovered ? (
            <button
              type="button"
              data-testid="one-click-reissue-seal-btn"
              onClick={handleSimulatedReissue}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[0.64rem] font-bold text-fg hover:bg-raised",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                STUDIO_TOUCH_TARGET,
              )}
            >
              <RefreshCw className="size-3" aria-hidden />
              <span>{t("studio.trustSealPreview.reissueButton", "대체 폰트로 재발급 시뮬레이션")}</span>
            </button>
          ) : null}
        </div>
      </div>

      {reissuedRecord ? (
        <p
          role="status"
          data-testid="reader-trust-seal-reissued-banner"
          className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-[0.64rem] font-bold text-fg-2"
        >
          {t("studio.trustSealPreview.reissuedBanner", { label: reissuedRecord.remediationProof.replacementAssetLabel, from: reissuedRecord.supersedesSealDigestHash, to: reissuedRecord.reissuanceChainHash }, "재발급 시뮬레이션 완료 ({label}) · 이전 {from} → {to}")}
        </p>
      ) : null}

      <div className="flex flex-col gap-1">
        <span className="text-[0.6rem] font-semibold text-fg-3">
          {t("studio.trustSealPreview.derivativeCaption", "파생 IP 승계 판정(예시)")}
        </span>
        <ul
          data-testid="derivative-ip-clearance-list"
          className="flex flex-wrap gap-1.5 text-[0.62rem] font-semibold"
        >
          {derivativeManifest.items.map((item) => {
            const medium = t(DERIVATIVE_MEDIUM_LABEL_KEYS[item.medium], DERIVATIVE_IP_MEDIUM_LABELS[item.medium]);
            return (
              <li
                key={item.medium}
                className={cn(
                  "rounded-md border border-dashed px-2 py-1",
                  item.cleared ? "border-line text-fg-2" : "border-warn/30 bg-warn/10 text-warn",
                )}
              >
                {item.cleared
                  ? t("studio.trustSealPreview.derivativePass", { medium }, "{medium}: 예시 통과")
                  : t("studio.trustSealPreview.derivativeBlocked", { medium }, "{medium}: 예시 차단")}
              </li>
            );
          })}
        </ul>
      </div>

      <p className="border-t border-line/60 pt-2 font-mono text-[0.6rem] text-fg-3 [overflow-wrap:anywhere]">
        {t("studio.trustSealPreview.hashes", { seal: activeSeal.sealDigestHash, derivative: derivativeManifest.derivativeChainHash }, "예시 해시 · 배지 {seal} · 파생 {derivative}")}
      </p>
    </section>
  );
}
