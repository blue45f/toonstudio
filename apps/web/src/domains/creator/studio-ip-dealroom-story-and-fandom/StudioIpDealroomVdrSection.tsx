/**
 * B2B IP 딜룸 VDR 탭 뷰 (Rights BOM · 6×6 Avails · 이중 독점 잠금 · NDA 만료 토큰 & 워터마크 감사 로그).
 */

import { FileText } from "lucide-react";
import type { ReactElement } from "react";

import {
  DEAL_MEDIA, DEAL_MEDIUM_LABELS_KO, DEAL_TERRITORIES, DEAL_TERRITORY_LABELS_KO,
  type AvailsMatrixResult, type DealMedium, type DealTerritory, type OptionAgreementDraftOutput,
  type RightsBomVerificationResult, type VdrWatermarkAuditEntry,
} from "./rights-verified-ip-dealroom-vdr";

export interface StudioIpDealroomVdrSectionProps {
  readonly workTitleKo: string;
  readonly bomVerification: RightsBomVerificationResult;
  readonly availsMatrix: AvailsMatrixResult;
  readonly selectedTerritory: DealTerritory;
  readonly selectedMedium: DealMedium;
  readonly partnerName: string;
  readonly ndaViewerOrg: string;
  readonly ndaViewerEmail: string;
  readonly issuedNdaToken: string | null;
  readonly vdrAuditLog: readonly VdrWatermarkAuditEntry[];
  readonly optionDraft: OptionAgreementDraftOutput;
  readonly btnPrimaryClass: string;
  readonly fieldClass: string;
  readonly cardClass: string;
  readonly onTerritoryChange: (value: DealTerritory) => void;
  readonly onMediumChange: (value: DealMedium) => void;
  readonly onPartnerNameChange: (value: string) => void;
  readonly onNdaViewerOrgChange: (value: string) => void;
  readonly onNdaViewerEmailChange: (value: string) => void;
  readonly onLockOption: () => void;
  readonly onIssueAndVerifyNda: () => void;
}

export function StudioIpDealroomVdrSection(props: StudioIpDealroomVdrSectionProps): ReactElement {
  const {
    workTitleKo, bomVerification, availsMatrix, selectedTerritory, selectedMedium, partnerName,
    ndaViewerOrg, ndaViewerEmail, issuedNdaToken, vdrAuditLog, optionDraft,
    btnPrimaryClass, fieldClass, cardClass,
  } = props;

  return (
    <div className="space-y-4">
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#182920]">{workTitleKo} · 권리 검증 완료 Avails 매트릭스</h3>
            <p className="text-xs text-[#425A4E] tabular-nums">
              Rights BOM {bomVerification.clearedAssets}/{bomVerification.totalAssets}건 통과 · 인간 제작 비중 {Math.round(bomVerification.averageHumanAuthoredRatio * 100)}% · 거래 가능 {availsMatrix.availableCount}셀 · 독점 잠금 {availsMatrix.exclusiveLockedCount}셀
            </p>
          </div>
          <span className="rounded-full bg-[#E6F0EB] px-3 py-1 text-xs font-semibold text-[#1F4435]">
            {bomVerification.isDealRoomReady ? "Rights BOM 검증 통과" : "BOM 보류"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] text-[#425A4E]">
                <th className="px-2.5 py-2 font-semibold">지역 \ 매체</th>
                {DEAL_MEDIA.map((m) => <th key={m} className="px-2 py-2 font-semibold">{DEAL_MEDIUM_LABELS_KO[m]}</th>)}
              </tr>
            </thead>
            <tbody>
              {DEAL_TERRITORIES.map((territory) => (
                <tr key={territory} className="border-b border-[rgba(34,62,48,0.12)]">
                  <th scope="row" className="px-2.5 py-2 font-semibold text-[#182920]">{DEAL_TERRITORY_LABELS_KO[territory]}</th>
                  {DEAL_MEDIA.map((medium) => {
                    const isLocked = availsMatrix.cells.find((c) => c.territory === territory && c.medium === medium)?.status === "exclusive-locked";
                    return (
                      <td key={medium} className="px-2 py-1.5">
                        <span className={`inline-block rounded-md px-2 py-1 text-[11px] font-semibold ${isLocked ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#E6F0EB] text-[#1F4435]"}`}>
                          {isLocked ? "독점 잠금" : "거래 가능"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className={cardClass}>
          <h3 className="mb-3 text-sm font-bold text-[#182920]">이중 독점 계약 자동 잠금 시험</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-[#425A4E]">
              대상 지역
              <select aria-label="옵션 대상 지역" value={selectedTerritory} onChange={(e) => props.onTerritoryChange(e.target.value as DealTerritory)} className={fieldClass}>
                {DEAL_TERRITORIES.map((t) => <option key={t} value={t}>{DEAL_TERRITORY_LABELS_KO[t]}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-[#425A4E]">
              대상 매체
              <select aria-label="옵션 대상 매체" value={selectedMedium} onChange={(e) => props.onMediumChange(e.target.value as DealMedium)} className={fieldClass}>
                {DEAL_MEDIA.map((m) => <option key={m} value={m}>{DEAL_MEDIUM_LABELS_KO[m]}</option>)}
              </select>
            </label>
          </div>
          <label className="mt-2.5 block space-y-1 text-xs font-medium text-[#425A4E]">
            계약 파트너사
            <input type="text" value={partnerName} onChange={(e) => props.onPartnerNameChange(e.target.value)} className={fieldClass} />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={props.onLockOption} className={btnPrimaryClass}>독점 옵션 잠금 등록</button>
          </div>
          <details className="mt-3 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-3 text-xs">
            <summary className="min-h-11 cursor-pointer font-semibold text-[#182920] leading-10">
              <FileText className="mr-1.5 inline h-3.5 w-3.5" aria-hidden="true" />
              표준 옵션 계약 초안 및 외부 전자서명 경계 보기
            </summary>
            <p className="mb-2 text-[#92400E]">{optionDraft.legalBoundaryNoticeKo}</p>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-[#FFFFFF] p-2.5 text-[11px] text-[#182920]">{optionDraft.markdownKo}</pre>
          </details>
        </div>

        <div className={cardClass}>
          <h3 className="mb-3 text-sm font-bold text-[#182920]">NDA 만료 열람 토큰 & 워터마크 감사 로그</h3>
          <div className="space-y-2.5">
            <label className="block space-y-1 text-xs font-medium text-[#425A4E]">
              열람 파트너 기관
              <input type="text" value={ndaViewerOrg} onChange={(e) => props.onNdaViewerOrgChange(e.target.value)} className={fieldClass} />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#425A4E]">
              NDA 서명자 이메일
              <input type="email" value={ndaViewerEmail} onChange={(e) => props.onNdaViewerEmailChange(e.target.value)} className={fieldClass} />
            </label>
            <button type="button" onClick={props.onIssueAndVerifyNda} className={btnPrimaryClass}>HMAC-SHA-256 만료 토큰 발급 및 열람 기록</button>
            {issuedNdaToken ? <p className="truncate rounded-lg bg-[#F3F0E8] px-2.5 py-2 text-[11px] text-[#425A4E] tabular-nums">최근 토큰: {issuedNdaToken.slice(0, 48)}…</p> : null}
            <ul className="space-y-1.5 text-xs text-[#425A4E] tabular-nums">
              {vdrAuditLog.length === 0 ? <li>아직 기록된 NDA 열람 감사 로그가 없습니다.</li> : vdrAuditLog.map((entry) => (
                <li key={entry.entryId} className="rounded-lg bg-[#F3F0E8] px-2.5 py-1.5">
                  #{entry.sequence} · {entry.viewerOrg} · {entry.watermarkCode} · {entry.resourceLabel}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
