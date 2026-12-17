import type { ProductionTaskBriefBlock } from "@toonstudio/contracts/production";
import { BatteryCharging, ChevronDown, ChevronUp, ClipboardCheck, Copy, ListPlus, Wand2 } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type {
  AdvisorySpecialistSwapId,
  EnergyBandwidthState,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { evaluateTaskBriefEnergyAndVoice } from "../editorial-remix/advisory/task-triage-brief";

export interface ProductionTaskBriefEnergyVoiceBarProps {
  readonly blocks: readonly ProductionTaskBriefBlock[];
  readonly onChange: (blocks: readonly ProductionTaskBriefBlock[]) => void;
  readonly disabled?: boolean;
}

const ENERGY_OPTIONS: ReadonlyArray<{
  readonly id: EnergyBandwidthState;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "sharp", labelKo: "몰입 여유", labelEn: "Sharp" },
  { id: "steady", labelKo: "안정 리듬", labelEn: "Steady" },
  { id: "fried", labelKo: "방전 직전", labelEn: "Fried" },
];

const SPECIALIST_OPTIONS: ReadonlyArray<{
  readonly id: AdvisorySpecialistSwapId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "editorial-pd", labelKo: "연재 PD", labelEn: "Editorial PD" },
  { id: "legal-ip", labelKo: "에셋·IP", labelEn: "Asset/IP" },
  { id: "security", labelKo: "보안·유출", labelEn: "Security" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "concise-lead", labelKo: "단문 리드", labelEn: "Concise Lead" },
  { id: "warm-creator-note", labelKo: "부드러운 협업", labelEn: "Warm Peer" },
  { id: "formal-partner", labelKo: "외주·파트너 격식", labelEn: "Formal Spec" },
  { id: "custom-sample", labelKo: "내 말투 샘플", labelEn: "My Sample" },
];

function createBriefBlockId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `brief-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ProductionTaskBriefEnergyVoiceBar(
  props: ProductionTaskBriefEnergyVoiceBarProps,
) {
  const { blocks, onChange, disabled = false } = props;
  const bt = useBilingual("ProductionTaskBriefEnergyVoiceBar");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("editorial-pd");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("concise-lead");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(
    () =>
      evaluateTaskBriefEnergyAndVoice({
        blocks,
        lang,
        energyState,
        hardDeadlineToday,
        specialistSwap,
        voicePresetId,
        customVoiceSample: appliedSample,
        privacyMaskEnabled,
      }),
    [
      blocks,
      lang,
      energyState,
      hardDeadlineToday,
      specialistSwap,
      voicePresetId,
      appliedSample,
      privacyMaskEnabled,
    ],
  );

  const handleSampleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const trimmed = draftSample.trim();
      setAppliedSample(trimmed);
      if (trimmed.length >= 8) setVoicePresetId("custom-sample");
    }
  };

  const handleInsertMicroStarter = (): void => {
    if (disabled || blocks.length >= 40) return;
    const starterBlock: ProductionTaskBriefBlock = {
      id: createBriefBlockId(),
      kind: "checklist",
      text: report.microStarterChecklistText,
      checked: false,
    };
    onChange([starterBlock, ...blocks]);
    showFeedback(
      bt("10분 첫 단계 체크 블록을 맨 위에 삽입했어요.", "Inserted 10m starter step at top."),
    );
  };

  const handleApplyCalibratedBlocks = (): void => {
    if (disabled) return;
    const nextBlocks = report.calibratedBlocks.map((b) =>
      b.id.startsWith("brief-starter-") ? { ...b, id: createBriefBlockId() } : b,
    );
    onChange(nextBlocks);
    showFeedback(
      bt(
        "모호어 정돈 및 내 말투 윤문을 작업 지시 블록에 반영했어요.",
        "Applied clarity & voice polish to brief blocks.",
      ),
    );
  };

  const handleCopyBrief = (): void => {
    void copyText(report.calibratedClipboardText)
      .then((ok) => {
        showFeedback(ok ? bt("윤문된 작업 지시서를 복사했어요.", "Copied polished task brief.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  return (
    <div
      data-testid="task-brief-energy-voice-card"
      className="mb-3 rounded-xl border border-line bg-card p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BatteryCharging className="size-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt(
              "에너지 10분 쪼개기 · 5인 모호성 감사 · 내 말투 지시문 윤문",
              "10m Starter · 5-Advisor Clarity · Voice Brief Polisher",
            )}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              report.ambiguousTermCount > 0 ? "bg-warn/15 text-warn" : "bg-raised text-fg-2"
            }`}
          >
            {report.ambiguousTermCount > 0
              ? bt(
                  `모호어 ${report.ambiguousTermCount}건 감지 · ${report.voteSummary}`,
                  `${report.ambiguousTermCount} vague term(s) · ${report.voteSummary}`,
                )
              : report.voteSummary}
          </span>
        </div>
        <button
          type="button"
          data-testid="task-brief-energy-voice-toggle"
          aria-expanded={expanded}
          disabled={disabled}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
        >
          <span>
            {expanded
              ? bt("지시서 도우미 접기", "Hide Assistant")
              : bt("10분 쪼개기·말투 윤문 열기", "Open Starter & Voice")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {ENERGY_OPTIONS.map((opt) => {
                const active = energyState === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`task-brief-energy-${opt.id}`}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => setEnergyState(opt.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-raised text-fg-2 hover:text-fg"
                    }`}
                  >
                    {bt(opt.labelKo, opt.labelEn)}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="task-brief-deadline-toggle"
                aria-pressed={hardDeadlineToday}
                disabled={disabled}
                onClick={() => setHardDeadlineToday((v) => !v)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                  hardDeadlineToday
                    ? "border-warn bg-warn text-on-accent"
                    : "border-line bg-raised text-fg-2 hover:text-fg"
                }`}
              >
                {bt("마감 10분 쪼개기", "10m Deadline Split")}
              </button>
            </div>
            <button
              type="button"
              data-testid="task-brief-insert-starter-btn"
              disabled={disabled || blocks.length >= 40}
              onClick={handleInsertMicroStarter}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-50"
            >
              <ListPlus className="size-3.5" aria-hidden="true" />
              <span>{bt("10분 첫 단계 삽입", "Insert 10m Step")}</span>
            </button>
          </div>

          <p className="text-xs text-fg-2" data-testid="task-brief-donow-summary">
            {report.doNowSummary}
          </p>

          <div className="rounded-lg border border-line bg-raised/60 p-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {SPECIALIST_OPTIONS.map((sp) => {
                const active = specialistSwap === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    data-testid={`task-brief-specialist-${sp.id}`}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => setSpecialistSwap(sp.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:text-fg"
                    }`}
                  >
                    {bt(sp.labelKo, sp.labelEn)}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="task-brief-privacy-toggle"
                aria-pressed={privacyMaskEnabled}
                disabled={disabled}
                onClick={() => setPrivacyMaskEnabled((v) => !v)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                  privacyMaskEnabled
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:text-fg"
                }`}
              >
                {bt("민감정보 마스킹", "Privacy Mask")}
              </button>
            </div>
            <p className="font-semibold text-fg">{report.consensusVerdict}</p>
            <p className="text-xs font-medium text-warn">{report.decisionFlipThreshold}</p>
          </div>

          <div className="rounded-lg border border-line bg-raised/60 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {VOICE_OPTIONS.map((vo) => {
                  const active = report.voiceCard.presetId === vo.id;
                  return (
                    <button
                      key={vo.id}
                      type="button"
                      data-testid={`task-brief-voice-${vo.id}`}
                      aria-pressed={active}
                      disabled={disabled}
                      onClick={() => setVoicePresetId(vo.id)}
                      className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:text-fg"
                      }`}
                    >
                      {bt(vo.labelKo, vo.labelEn)}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-fg-3">{report.voiceCard.registerLabel}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="task-brief-voice-sample-input"
                value={draftSample}
                disabled={disabled}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "내 작업 지시 문장 샘플 입력 (Enter 시 말투 고정)",
                  "Paste your instruction sample (Enter to lock voice)",
                )}
                aria-label={bt("작업 지시 내 말투 샘플", "Task brief voice sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="task-brief-apply-voice-btn"
                disabled={disabled}
                onClick={handleApplyCalibratedBlocks}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
              >
                <Wand2 className="size-3.5" aria-hidden="true" />
                <span>{bt("지시문 윤문 반영", "Apply Voice Polish")}</span>
              </button>
              <button
                type="button"
                data-testid="task-brief-copy-btn"
                disabled={disabled}
                onClick={handleCopyBrief}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("윤문 지시서 복사", "Copy Brief")}</span>
              </button>
            </div>

            {feedback ? (
              <p role={feedback.ok ? "status" : "alert"} className={`inline-flex items-center gap-1 text-xs font-medium ${feedback.ok ? "text-good" : "text-bad"}`}>
                <ClipboardCheck className="size-3.5" aria-hidden="true" />
                <span>{feedback.message}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
