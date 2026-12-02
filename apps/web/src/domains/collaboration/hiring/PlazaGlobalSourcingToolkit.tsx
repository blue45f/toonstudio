import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileCheck2,
  Globe2,
  Languages,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";

import type { PlazaTrustBadgeView } from "@/platform/studio-ecosystem-client";

import {
  PLAZA_LANGUAGE_OPTIONS,
  THREE_CUT_TRIAL_CHECKLIST,
  WEBTOON_GLOSSARY_TERMS,
  calculateTimezoneOverlap,
  evaluateObjectiveTrustAndBonusTier,
  evaluateThreeCutTrialReadiness,
  generateMilestoneVerificationReceipt,
  getPlazaAvatarGeoMeta,
  translateWebtoonWorkOrder,
  type MilestoneVerificationReceipt,
  type PlazaLanguageCode,
} from "./plaza-global-sourcing-bridge";
import type { ExtendedWebtoonRoleCode, PlazaAssistantAvatar } from "./mmorpg-plaza-matching";

export interface PlazaGlobalSourcingToolkitProps {
  readonly partyId: string;
  readonly activeRoleCode: ExtendedWebtoonRoleCode;
  readonly activeBudgetPerCutKrw: number;
  readonly avatars: readonly PlazaAssistantAvatar[];
  readonly trustBadges: Readonly<Record<string, PlazaTrustBadgeView>>;
  readonly targetLang: PlazaLanguageCode;
  readonly onChangeTargetLang: (lang: PlazaLanguageCode) => void;
  readonly onInsertBriefToChat?: (briefText: string) => void;
}

const TIMEZONE_PRESETS = [
  { id: "vn-id-th", labelKo: "하노이·자카르타·방콕 (UTC+7)", offset: 7 },
  { id: "ph-sg", labelKo: "마닐라·싱가포르 (UTC+8)", offset: 8 },
  { id: "kr-jp", labelKo: "서울·도쿄 (UTC+9)", offset: 9 },
  { id: "us-west", labelKo: "미 서부 LA (UTC-8)", offset: -8 },
] as const;

export function PlazaGlobalSourcingToolkit({
  partyId,
  activeRoleCode,
  activeBudgetPerCutKrw,
  avatars,
  trustBadges,
  targetLang,
  onChangeTargetLang,
  onInsertBriefToChat,
}: PlazaGlobalSourcingToolkitProps) {
  const [activeTab, setActiveTab] = useState<"translator" | "trial" | "receipt">("translator");
  const [selectedUtcOffset, setSelectedUtcOffset] = useState<number>(7);
  const [selectedTermIds, setSelectedTermIds] = useState<readonly string[]>([
    "base-color",
    "source-layer-lock",
    "rights-bom-check",
  ]);
  const [cutCount, setCutCount] = useState<number>(15);
  const [deadlineKst, setDeadlineKst] = useState<string>("내일 22:00 KST");
  const [customNoteKo, setCustomNoteKo] = useState<string>("원본 레이어명 유지, sRGB 저장");

  const [trialCheckedIds, setTrialCheckedIds] = useState<readonly string[]>([
    "resolution",
    "flat-layers",
    "source-compat",
  ]);

  const [receiptAvatarId, setReceiptAvatarId] = useState<string>(avatars[0]?.id ?? "av-1");
  const [rightsBomVerified, setRightsBomVerified] = useState<boolean>(true);
  const [receipt, setReceipt] = useState<MilestoneVerificationReceipt | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const timezoneOverlap = useMemo(
    () => calculateTimezoneOverlap(selectedUtcOffset),
    [selectedUtcOffset],
  );

  const translatedOrder = useMemo(
    () =>
      translateWebtoonWorkOrder({
        termIds: selectedTermIds,
        cutCount,
        deadlineKstLabel: deadlineKst,
        ratePerCutKrw: activeBudgetPerCutKrw,
        targetLang,
        targetUtcOffsetHours: selectedUtcOffset,
        customNoteKo,
      }),
    [selectedTermIds, cutCount, deadlineKst, activeBudgetPerCutKrw, targetLang, selectedUtcOffset, customNoteKo],
  );

  const trialReadiness = useMemo(
    () => evaluateThreeCutTrialReadiness(trialCheckedIds),
    [trialCheckedIds],
  );

  const selectedReceiptAvatar =
    avatars.find((item) => item.id === receiptAvatarId) ?? avatars[0];
  const selectedReceiptTrust = useMemo(() => {
    if (!selectedReceiptAvatar) return null;
    const badge = trustBadges[selectedReceiptAvatar.id];
    const geo = getPlazaAvatarGeoMeta(selectedReceiptAvatar.id);
    return evaluateObjectiveTrustAndBonusTier({
      onTimeDeliveryRatePct: badge?.onTimeDeliveryRatePct ?? 92,
      cleanPassRatePct: badge?.cleanPassRatePct ?? 85,
      verifiedHandoffCount: badge?.verifiedHandoffCount ?? selectedReceiptAvatar.completedEpisodes,
      medianResponseMinutes: badge?.medianResponseMinutes ?? selectedReceiptAvatar.responseMinutes,
      threeCutTrialPassed: geo?.threeCutTrialPassed ?? true,
    });
  }, [selectedReceiptAvatar, trustBadges]);

  const toggleTerm = (id: string) => {
    setSelectedTermIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleTrialItem = (id: string) => {
    setTrialCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setStatusNotice(`${label} 내용을 클립보드에 복사했어요.`);
    } catch {
      setStatusNotice(`${label} 미리보기를 확인해 직접 복사해 주세요.`);
    }
  };

  const handleGenerateReceipt = async () => {
    if (!selectedReceiptAvatar || !selectedReceiptTrust) return;
    const created = await generateMilestoneVerificationReceipt({
      partyId,
      avatarId: selectedReceiptAvatar.id,
      avatarNickname: selectedReceiptAvatar.nickname,
      roleCode: activeRoleCode,
      cutCount,
      unitRateKrw: selectedReceiptAvatar.cutRateKrw,
      recommendedDirectBonusPct: selectedReceiptTrust.recommendedDirectBonusPct,
      rightsBomVerified,
      trialPassed: trialReadiness.ready,
    });
    setReceipt(created);
    setStatusNotice(`SHA-256 검수·인계 영수증(${created.sha256Proof.slice(0, 12)}…)을 발급했어요.`);
  };

  return (
    <section
      data-testid="plaza-global-sourcing-toolkit"
      aria-label="동남아·글로벌 원격 어시 브리지 및 SHA-256 검수 도구"
      className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5 text-xs text-fg [word-break:keep-all] sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="size-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
          <h4 className="text-xs font-semibold text-fg">
            동남아·글로벌 원격 어시 브리지 (시차·공정 번역·3컷 트라이얼·SHA-256 영수증)
          </h4>
        </div>
        <span className="rounded-md border border-accent/35 bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
          중개 수수료 0% · 직접 정산 전용
        </span>
      </div>

      <div
        className="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label="글로벌 어시 브리지 도구 선택"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "translator"}
          data-testid="global-bridge-tab-translator"
          onClick={() => setActiveTab("translator")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs sm:min-h-8 ${
            activeTab === "translator"
              ? "border-accent bg-accent-soft font-semibold text-accent"
              : "border-line bg-panel text-fg-2 hover:text-fg"
          }`}
        >
          <Languages className="size-3.5" aria-hidden="true" />
          시차·다국어 작업 지시서
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "trial"}
          data-testid="global-bridge-tab-trial"
          onClick={() => setActiveTab("trial")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs sm:min-h-8 ${
            activeTab === "trial"
              ? "border-accent bg-accent-soft font-semibold text-accent"
              : "border-line bg-panel text-fg-2 hover:text-fg"
          }`}
        >
          <ClipboardCheck className="size-3.5" aria-hidden="true" />
          3컷 샘플 트라이얼 검증 ({trialReadiness.passedCount}/{trialReadiness.totalCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "receipt"}
          data-testid="global-bridge-tab-receipt"
          onClick={() => setActiveTab("receipt")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs sm:min-h-8 ${
            activeTab === "receipt"
              ? "border-accent bg-accent-soft font-semibold text-accent"
              : "border-line bg-panel text-fg-2 hover:text-fg"
          }`}
        >
          <FileCheck2 className="size-3.5" aria-hidden="true" />
          SHA-256 검수·인계 영수증
        </button>
      </div>

      {activeTab === "translator" ? (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-fg-2">
              협업 대상 언어권 (KO·EN·JA·ID·VI·TH·PH·ES)
              <select
                aria-label="작업 지시서 대상 언어"
                value={targetLang}
                onChange={(e) => {
                  const nextLang = e.target.value as PlazaLanguageCode;
                  onChangeTargetLang(nextLang);
                  const found = PLAZA_LANGUAGE_OPTIONS.find((item) => item.code === nextLang);
                  if (found) setSelectedUtcOffset(found.defaultUtcOffset);
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg sm:min-h-9"
              >
                {PLAZA_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.shortCode} · {opt.labelKo} ({opt.nativeLabel})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-medium text-fg-2">
              서울(KST UTC+9) 대비 현지 시간대 시차 겹침
              <select
                aria-label="시차 겹침 기준 시간대"
                value={selectedUtcOffset}
                onChange={(e) => setSelectedUtcOffset(Number(e.target.value))}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg sm:min-h-9"
              >
                {TIMEZONE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.offset}>
                    {preset.labelKo}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            data-testid="plaza-timezone-overlap-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-good/35 bg-good/10 px-3 py-2 text-[11px] text-good"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Clock className="size-3.5 shrink-0" aria-hidden="true" />
              {timezoneOverlap.summaryKo}
            </span>
            <span className="tabular-nums">{timezoneOverlap.overlapWindowKstKo}</span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="웹툰 공정 용어집 선택">
            {WEBTOON_GLOSSARY_TERMS.map((term) => {
              const selected = selectedTermIds.includes(term.id);
              return (
                <button
                  key={term.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleTerm(term.id)}
                  className={`min-h-11 rounded-md border px-2.5 text-[11px] font-medium transition-colors duration-150 motion-reduce:transition-none sm:min-h-8 ${
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {term.ko}
                </button>
              );
            })}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              작업 컷 수
              <input
                type="number"
                min={1}
                max={200}
                value={cutCount}
                onChange={(e) => setCutCount(Math.max(1, Number(e.target.value) || 1))}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              마감 기준 (KST)
              <input
                type="text"
                value={deadlineKst}
                onChange={(e) => setDeadlineKst(e.target.value)}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg sm:min-h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              추가 메모
              <input
                type="text"
                value={customNoteKo}
                onChange={(e) => setCustomNoteKo(e.target.value)}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg sm:min-h-9"
              />
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <pre className="whitespace-pre-wrap rounded-lg border border-line bg-card p-2.5 font-sans text-[11px] leading-[1.55] text-fg-2">
              {translatedOrder.koBrief}
            </pre>
            <pre
              data-testid="plaza-translated-work-order"
              className="whitespace-pre-wrap rounded-lg border border-accent/35 bg-card p-2.5 font-sans text-[11px] leading-[1.55] text-fg"
            >
              {translatedOrder.translatedBrief}
            </pre>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyText(translatedOrder.translatedBrief, "다국어 작업 지시서")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:text-fg sm:min-h-8"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              변환 지시서 복사
            </button>
            {onInsertBriefToChat ? (
              <button
                type="button"
                data-testid="plaza-insert-brief-to-chat-btn"
                onClick={() => {
                  onInsertBriefToChat(
                    `${translatedOrder.matchedTerms.map((t) => t.ko).join(" · ")} ${cutCount}컷 (${deadlineKst}) — ${translatedOrder.matchedTerms.map((t) => t.translations[targetLang]).join(" / ")}`,
                  );
                  setStatusNotice("변환된 작업 지시 요약을 광장 실시간 대화 입력창에 채웠어요.");
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-on-accent hover:opacity-90 sm:min-h-8"
              >
                <Send className="size-3.5" aria-hidden="true" />
                광장 채팅에 넣기
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {activeTab === "trial" ? (
        <div className="flex flex-col gap-2.5 rounded-lg border border-line bg-panel p-3">
          <p className="text-[11px] text-fg-3">
            본 회차 투입 전 3컷 유료 샘플 트라이얼의 필수 기술·권리 항목을 점검해요.
          </p>
          <ul className="space-y-2">
            {THREE_CUT_TRIAL_CHECKLIST.map((item) => {
              const checked = trialCheckedIds.includes(item.id);
              return (
                <li key={item.id}>
                  <div className="flex min-h-11 items-start gap-2.5 rounded-lg border border-line bg-card p-2.5">
                    <input
                      id={`plaza-trial-check-${item.id}`}
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTrialItem(item.id)}
                      className="mt-0.5 size-4 accent-accent"
                    />
                    <label
                      htmlFor={`plaza-trial-check-${item.id}`}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <strong className="block text-xs font-semibold text-fg">{item.labelKo}</strong>
                      <span className="block text-[11px] text-fg-3">{item.detailKo}</span>
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
          <p
            data-testid="plaza-trial-readiness-verdict"
            role="status"
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
              trialReadiness.ready
                ? "border-good/35 bg-good/10 text-good"
                : "border-warn/35 bg-warn/10 text-warn"
            }`}
          >
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            {trialReadiness.verdictKo}
          </p>
        </div>
      ) : null}

      {activeTab === "receipt" ? (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-3">
          <p className="flex items-start gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-[11px] leading-[1.5] text-fg-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
            <span>
              중개 수수료 0% · 에스크로 예치나 결제 대행 없이 당사자 간 직접 정산 시 컷 수·단가·권장 보너스·Rights BOM 확인 이력을 SHA-256으로 봉인해 분쟁을 예방해요.
            </span>
          </p>

          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              인계 대상 작업자
              <select
                aria-label="영수증 대상 작업자"
                value={selectedReceiptAvatar?.id ?? ""}
                onChange={(e) => setReceiptAvatarId(e.target.value)}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg sm:min-h-9"
              >
                {avatars.map((avatar) => (
                  <option key={avatar.id} value={avatar.id}>
                    {avatar.nickname} (컷당 {avatar.cutRateKrw.toLocaleString("ko-KR")}원)
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              검수 완료 컷 수
              <input
                type="number"
                min={1}
                max={200}
                value={cutCount}
                onChange={(e) => setCutCount(Math.max(1, Number(e.target.value) || 1))}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>

            <label
              htmlFor="plaza-receipt-rights-bom-checkbox"
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs text-fg sm:mt-4 sm:min-h-9"
            >
              <input
                id="plaza-receipt-rights-bom-checkbox"
                type="checkbox"
                checked={rightsBomVerified}
                onChange={(e) => setRightsBomVerified(e.target.checked)}
                className="size-4 accent-accent"
              />
              <span>Rights BOM 출처 확인 완료</span>
            </label>
          </div>

          {selectedReceiptTrust ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-[11px] tabular-nums text-fg-2">
              <span>
                객관 신뢰도 <strong className="text-fg">{selectedReceiptTrust.trustScore}점</strong> ({selectedReceiptTrust.tierLabelKo}) · {selectedReceiptTrust.directBonusGuideKo}
              </span>
              <span className="font-medium text-accent">{selectedReceiptTrust.platformCreditGuideKo}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="plaza-generate-sha256-receipt-btn"
              onClick={() => void handleGenerateReceipt()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium text-on-accent hover:opacity-90 sm:min-h-9"
            >
              <FileCheck2 className="size-3.5" aria-hidden="true" />
              SHA-256 검수·인계 영수증 발급
            </button>
            {receipt ? (
              <button
                type="button"
                onClick={() => void handleCopyText(JSON.stringify(receipt, null, 2), "SHA-256 검수 영수증 JSON")}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:text-fg sm:min-h-9"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                영수증 JSON 복사
              </button>
            ) : null}
          </div>

          {receipt ? (
            <div
              data-testid="plaza-sha256-receipt-output"
              className="rounded-lg border border-good/35 bg-good/10 p-3 text-[11px] text-fg"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-good">
                <span>검수 영수증 봉인 완료 · 중개 수수료 {receipt.feePct}%</span>
                <span className="tabular-nums">
                  참고 직접 정산 합계 {receipt.referenceDirectTotalKrw.toLocaleString("ko-KR")}원
                  {receipt.recommendedDirectBonusPct > 0
                    ? ` (권장 보너스 +${receipt.recommendedDirectBonusPct}% 포함)`
                    : ""}
                </span>
              </div>
              <p className="mt-1.5 break-all font-mono text-[10px] text-fg-2">
                SHA-256: {receipt.sha256Proof}
              </p>
              <p className="mt-1 text-[10px] text-fg-3">{receipt.legalGuardKo}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {statusNotice ? (
        <p role="status" className="text-[11px] font-medium text-good">
          {statusNotice}
        </p>
      ) : null}
    </section>
  );
}
