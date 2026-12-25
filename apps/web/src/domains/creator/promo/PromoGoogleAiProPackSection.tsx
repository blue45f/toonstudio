import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Coins, Copy, Download, ExternalLink, Layers, Music, Play, Upload, WalletCards, X } from "lucide-react";
import { Link, useInRouterContext } from "react-router-dom";

import { listPromoFlowMusicCues } from "@/shared/audio/flow-music-cue-catalog";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { buildFlowBudgetText, buildGoogleFlowMusicPack, buildGoogleFlowReferencePack } from "./google-flow-ecosystem-packs";
import {
  FLOW_BUDGET_PRESETS, FLOW_CREDIT_SOURCE_URL, FLOW_IMAGE_SOURCE_URL, FLOW_SUBSCRIPTION_PLANS,
  EMPTY_FLOW_ACCOUNT_BUDGET, isFlowSubscriptionPlan, parseFlowBalanceInput, planFlowBudget,
  type FlowAccountBudget, type FlowBudgetPresetId,
} from "./video-credit-budget";
import { downloadPromoBlob } from "./promo-media";
import { PromoFlowSocialHooksStrip } from "./PromoFlowSocialHooksStrip";
import { PromoFlowVeoMvGallery } from "./PromoFlowVeoMvGallery";
import type { PromoProject } from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export interface PromoGoogleAiProPackSectionProps {
  readonly project: PromoProject;
  readonly hookArchetype: PromoHookArchetypeId;
  readonly applyAtelierArtDirectionLock: boolean;
  readonly account: FlowAccountBudget;
  readonly onAccountChange: (account: FlowAccountBudget) => void;
  readonly disabled?: boolean;
  readonly onNotice?: (message: string) => void;
  readonly onImportAudioFile?: (file: File) => void | Promise<void>;
}

const ACTION_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const FIELD_CLASS = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 text-sm text-fg";

const PROMO_BGM_ORDER: readonly string[] = [
  "trailer-hook",
  "world-opening",
  "boss-climax",
  "murim-duel",
  "citypop-night",
  "rofan-waltz",
  "cyber-chase",
];

const FLOW_TEAM_REFERENCE_SCENES = [
  { id: "drawing", src: "/brand/atelier-editorial/flow-team-01-drawing.webp", ko: "1. 작화 공간 (16:9·9:16)", en: "1. Drawing workspace (16:9 · 9:16)" },
  { id: "review", src: "/brand/atelier-editorial/flow-team-02-review.webp", ko: "2. 컷 검토 (16:9·9:16)", en: "2. Panel review (16:9 · 9:16)" },
  { id: "handoff", src: "/brand/atelier-editorial/flow-team-03-handoff.webp", ko: "3. 승인 인계 (16:9)", en: "3. Approval handoff (16:9)" },
  { id: "background", src: "/brand/atelier-editorial/flow-team-04-background.webp", ko: "4. 배경 제작 (16:9)", en: "4. Background production (16:9)" },
  { id: "audiotoon", src: "/brand/atelier-editorial/flow-team-05-audiotoon.webp", ko: "5. 오디오툰 편집 (16:9)", en: "5. Audiotoon editing (16:9)" },
  { id: "mobile", src: "/brand/atelier-editorial/flow-team-06-mobile.webp", ko: "6. 모바일 확인 (16:9·9:16)", en: "6. Mobile check (16:9 · 9:16)" },
] as const;

export function PromoGoogleAiProPackSection({
  project, hookArchetype, applyAtelierArtDirectionLock, account, onAccountChange, disabled = false, onNotice, onImportAudioFile,
}: PromoGoogleAiProPackSectionProps) {
  const bt = useBilingual("PromoGoogleAiProPackSection");
  const inRouter = useInRouterContext();
  const id = useId();
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [presetId, setPresetId] = useState<FlowBudgetPresetId>("balanced");
  const [safeZoneSelection, setSafeZoneSelection] = useState<{
    readonly ratio: PromoProject["ratio"];
    readonly value: boolean;
  } | null>(null);
  const [copiedPayload, setCopiedPayload] = useState<string | null>(null);
  const [activePromoCueId, setActivePromoCueId] = useState<string | null>(null);
  const [showEstimateRules, setShowEstimateRules] = useState(false);
  const [showReferencePrompts, setShowReferencePrompts] = useState(false);
  const [showMusicPrompt, setShowMusicPrompt] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    if (!copiedPayload && !localNotice) return;
    const timer = globalThis.setTimeout(() => {
      if (mountedRef.current) { setCopiedPayload(null); setLocalNotice(""); }
    }, 2200);
    return () => globalThis.clearTimeout(timer);
  }, [copiedPayload, localNotice]);

  const includeCenter9x16SafeZone =
    safeZoneSelection?.ratio === project.ratio ? safeZoneSelection.value : project.ratio === "16:9";
  const budgetPlan = useMemo(() => planFlowBudget(account, presetId), [account, presetId]);
  const budgetText = useMemo(() => buildFlowBudgetText(budgetPlan, project.title), [budgetPlan, project.title]);
  const references = useMemo(
    () => buildGoogleFlowReferencePack(project, { applyAtelierArtDirectionLock, includeCenter9x16SafeZone }),
    [project, applyAtelierArtDirectionLock, includeCenter9x16SafeZone],
  );
  const musicPack = useMemo(() => buildGoogleFlowMusicPack(project, { hookArchetype }), [project, hookArchetype]);
  const promoMusicCues = useMemo(() => {
    const rank = new Map(PROMO_BGM_ORDER.map((cueId, index) => [cueId, index] as const));
    return [...listPromoFlowMusicCues()].sort(
      (left, right) => (rank.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(right.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, []);
  const subscription = FLOW_SUBSCRIPTION_PLANS.find((entry) => entry.id === account.plan);
  const showBalance = (value: number | null) => value === null ? bt("확인 필요", "Not checked") : String(value);

  const emitNotice = (message: string) => { if (onNotice) onNotice(message); else setLocalNotice(message); };
  const handleCopy = async (payload: string, okKo: string, okEn: string) => {
    const ok = await copyText(payload);
    if (!mountedRef.current) return;
    setCopiedPayload(ok ? payload : null);
    emitNotice(ok ? bt(okKo, okEn)
      : bt("클립보드에 복사하지 못했어요. 본문을 직접 선택해 복사해 주세요.", "Could not copy to clipboard. Copy the text manually."));
  };
  const downloadReferences = () => {
    downloadPromoBlob(new Blob([references.exportJson], { type: "application/json;charset=utf-8" }), references.exportFilename);
    emitNotice(bt("Flow 참고 자료 팩을 저장했어요.", "Saved the Flow reference pack."));
  };
  const updateBalance = (field: "videoCredits" | "imageGenerations" | "musicCredits", value: string) => {
    onAccountChange({ ...account, [field]: parseFlowBalanceInput(value) });
  };

  return (
    <details className="promo-shot-direction" data-testid="flow-ai-pro-ecosystem-disclosure">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2.5 leading-6 font-semibold [word-break:keep-all]">
        <Layers size={15} className="shrink-0 text-accent" aria-hidden="true" />
        <span>{bt("예고편 예산 짜기 · 영상, 이미지, 음악", "Plan trailer resources · video, images and music")}</span>
      </summary>
      <div className="atelier-surface-card ink-frame mt-3 grid gap-4 rounded-xl p-3.5 text-xs">
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel/60 p-2.5 sm:flex-row sm:items-center">
          <span
            aria-hidden="true"
            data-testid="flow-pro-pack-visual-strip"
            className="block aspect-video w-full shrink-0 rounded-lg bg-raised bg-cover bg-center outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 sm:w-44"
            style={{
              backgroundImage:
                'url("/brand/atelier-editorial/ultra-wallet-flow-video.webp"), url("/brand/atelier-editorial/start-promo-trailer.webp")',
            }}
          />
          <div className="min-w-0 space-y-1.5 [word-break:keep-all]">
            <p className="m-0 font-semibold text-fg">
              {bt("영상·이미지·음악 지갑을 분리해 계획해요.", "Plan video, image, and music wallets separately.")}
            </p>
            <ol className="m-0 flex list-none flex-wrap gap-1.5 p-0 text-xs font-semibold text-fg-2 tabular-nums">
              <li className="rounded-md border border-line bg-card px-2 py-1">{bt("1. 잔액 입력", "1. Enter balances")}</li>
              <li className="rounded-md border border-line bg-card px-2 py-1">{bt("2. 명령 복사", "2. Copy commands")}</li>
              <li className="rounded-md border border-line bg-card px-2 py-1">{bt("3. 음원·영상 합류", "3. Import media")}</li>
            </ol>
          </div>
        </div>

        <div className="grid gap-3">
          <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent [word-break:keep-all]">
            <Coins size={14} aria-hidden="true" />
            <span>{bt("직접 확인한 무료·구독 잔액", "Free and included balances you checked")}</span>
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={`${id}-plan`} className="[word-break:keep-all]">
              {bt("현재 Google AI 구독", "Current Google AI plan")}
              <select id={`${id}-plan`} className={FIELD_CLASS} value={account.plan} disabled={disabled}
                onChange={(event) => {
                  if (isFlowSubscriptionPlan(event.target.value)) onAccountChange({ ...EMPTY_FLOW_ACCOUNT_BUDGET, plan: event.target.value });
                }}>
                {FLOW_SUBSCRIPTION_PLANS.map((entry) => <option key={entry.id} value={entry.id}>{bt(entry.label, entry.labelEn)}</option>)}
              </select>
            </label>
            <label htmlFor={`${id}-video`} className="[word-break:keep-all]">
              {bt("영상 잔여 크레딧", "Remaining video credits")}
              <input id={`${id}-video`} type="text" inputMode="numeric" pattern="[0-9]*" className={FIELD_CLASS}
                value={account.videoCredits ?? ""} disabled={disabled} placeholder={bt("Flow 잔액 입력", "Enter Flow balance")}
                onChange={(event) => updateBalance("videoCredits", event.target.value)} />
            </label>
          </div>
          <p className="m-0 leading-relaxed text-fg-2 [word-break:keep-all]" data-testid="flow-allotment-note">
            {subscription?.monthlyVideoCredits == null
              ? bt("구독과 실제 잔액을 확인해 입력하세요.", "Check and enter your plan and balance.")
              : bt(`일일 50cr + 월간 ${subscription.monthlyVideoCredits}cr (직접 입력)`,
                `50 daily + ${subscription.monthlyVideoCredits} monthly cr (manual entry)`)}
            {" "}<a className={`${ACTION_BTN_CLASS} text-accent underline`} href={FLOW_CREDIT_SOURCE_URL} target="_blank" rel="noopener noreferrer">
              {bt("현재 비용 안내", "Current costs")}<ExternalLink size={12} aria-hidden="true" />
            </a>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={`${id}-image`} className="rounded-lg border border-line bg-card p-2.5 [word-break:keep-all]">
              <strong className="block">Nano Banana 3</strong>
              <span>{bt("선택한 이미지 설정의 일일 잔여 횟수", "Daily images remaining for the selected settings")}</span>
              <input id={`${id}-image`} type="text" inputMode="numeric" pattern="[0-9]*" className={FIELD_CLASS}
                value={account.imageGenerations ?? ""} disabled={disabled} placeholder={bt("미확인", "Not checked")}
                onChange={(event) => updateBalance("imageGenerations", event.target.value)} />
              <span className="mt-1 block text-fg-2">{bt("영상 0cr · 해상도별 일일 한도", "0 video cr · daily cap by size")}</span>
            </label>
            <label htmlFor={`${id}-music`} className="rounded-lg border border-line bg-card p-2.5 [word-break:keep-all]">
              <strong className="block">Flow Music</strong>
              <span>{bt("음악 잔여 크레딧", "Remaining music credits")}</span>
              <input id={`${id}-music`} type="text" inputMode="numeric" pattern="[0-9]*" className={FIELD_CLASS}
                value={account.musicCredits ?? ""} disabled={disabled} placeholder={bt("미확인", "Not checked")}
                onChange={(event) => updateBalance("musicCredits", event.target.value)} />
              <span className="mt-1 block text-fg-2">{bt("별도 지갑 · 트랙별 비용 확인", "Separate wallet · check per track")}</span>
            </label>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-2 text-fg-2 [word-break:keep-all]">
            <span>{bt("3개 지갑은 합산하지 않아요(자동 조회 아님).", "3 wallets stay separate (not auto-synced).")}</span>
            <a href={FLOW_IMAGE_SOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${ACTION_BTN_CLASS} text-accent underline`}>
              {bt("이미지 한도 안내", "Image limits")}
            </a>
          </p>
        </div>

        <div className="grid gap-3 border-t border-line pt-3.5">
          <div className="flex flex-wrap gap-2" role="group" aria-label={bt("영상 크레딧 배분 방식", "Video credit allocation")}>
            {FLOW_BUDGET_PRESETS.map((preset) => (
              <button key={preset.id} type="button" aria-pressed={presetId === preset.id} disabled={disabled}
                className={`${ACTION_BTN_CLASS} px-3 ${presetId === preset.id ? "promo-primary" : ""}`} onClick={() => setPresetId(preset.id)}>
                {bt(preset.labelKo, preset.labelEn)}
              </button>
            ))}
          </div>
          <p className="m-0 font-semibold tabular-nums [word-break:keep-all]" data-testid="flow-budget-summary">
            {budgetPlan.allocatedVideoCredits === null
              ? bt("구독과 영상 잔액 확인 필요", "Check your plan and video balance")
              : bt(`영상 예산 ${budgetPlan.availableVideoCredits} · 배분 ${budgetPlan.allocatedVideoCredits} · 미배분 ${budgetPlan.remainingVideoCredits}`,
                `Video budget ${budgetPlan.availableVideoCredits} · Allocated ${budgetPlan.allocatedVideoCredits} · Unallocated ${budgetPlan.remainingVideoCredits}`)}
          </p>
          <div className="flex h-3 w-full overflow-hidden rounded-full border border-line bg-raised" aria-hidden="true" data-testid="flow-budget-stack-meter">
            {budgetPlan.items.map((item) => item.sharePct > 0
              ? <div key={item.id} style={{ width: `${item.sharePct}%`, backgroundColor: item.colorToken }} className="h-full" /> : null)}
          </div>
          <ul className="m-0 grid list-none gap-1.5 p-0" data-testid="flow-budget-items">
            {budgetPlan.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 tabular-nums">
                <span className="font-semibold text-fg [word-break:keep-all]">{item.label}</span>
                <span className="text-fg-2">{showBalance(item.units)}{bt("회", " outputs")} · {showBalance(item.allocatedCredits)}cr</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled} className={ACTION_BTN_CLASS}
              onClick={() => void handleCopy(budgetText, "영상·이미지·음악 계획을 복사했어요.", "Copied the video, image and music plan.")}>
              {copiedPayload === budgetText ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {bt("제작 계획 복사", "Copy production plan")}
            </button>
            <div className="rounded-lg border border-line bg-panel/50 px-3 py-0.5">
              <button
                type="button"
                aria-expanded={showEstimateRules}
                aria-controls={`${id}-estimate-rules`}
                onClick={() => setShowEstimateRules((prev) => !prev)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-medium text-fg-2 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>{bt("예상 기준 안내", "Estimate rules")}</span>
                <span aria-hidden="true" className="shrink-0 text-fg-3">{showEstimateRules ? "−" : "+"}</span>
              </button>
              <p
                id={`${id}-estimate-rules`}
                hidden={!showEstimateRules}
                className={showEstimateRules ? "m-0 pb-2 text-fg-2 [word-break:keep-all]" : "hidden"}
              >
                {bt("8초·표준·출력 1개 예상치예요. 실행·결제는 하지 않아요.",
                  "8s, standard-priority, single-output estimate. No generation or billing.")}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-reference-pack-section">
          <h3 className="m-0 text-xs font-bold text-accent [word-break:keep-all]">
            {bt("Flow 참고 자료 · /image · /animate", "Flow references · /image · /animate")}
          </h3>
          <div className="grid gap-2" data-testid="flow-direct-commands-section">
            <label htmlFor={`${id}-safe-zone`} className="promo-toggle inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
              <input
                id={`${id}-safe-zone`}
                type="checkbox"
                checked={includeCenter9x16SafeZone}
                disabled={disabled}
                className="size-4 shrink-0 cursor-pointer accent-accent"
                onChange={(event) => {
                  setSafeZoneSelection({ ratio: project.ratio, value: event.target.checked });
                }}
              />
              <span>{bt("16:9 내 중앙 9:16 안전영역 포함", "Include central 9:16 safe zone inside 16:9")}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled}
                className={ACTION_BTN_CLASS}
                onClick={() =>
                  void handleCopy(
                    references.directCommands.imageSlashCommand,
                    "Flow /image 명령을 복사했어요. 워터마크 끄기와 0cr 일일 한도를 확인하세요.",
                    "Copied Flow /image command. Confirm watermark OFF and 0-credit daily quota.",
                  )
                }
              >
                {copiedPayload === references.directCommands.imageSlashCommand
                  ? <Check size={14} aria-hidden="true" />
                  : <Copy size={14} aria-hidden="true" />}
                <span>
                  {copiedPayload === references.directCommands.imageSlashCommand
                    ? bt("Flow /image 명령 복사됨", "Flow /image command copied")
                    : bt("Flow /image 명령 복사", "Copy Flow /image command")}
                </span>
              </button>
              <button
                type="button"
                disabled={disabled}
                className={ACTION_BTN_CLASS}
                onClick={() =>
                  void handleCopy(
                    references.directCommands.animateSlashCommand,
                    "Flow /animate 명령을 복사했어요. 첫 프레임과 표준·1개 출력을 확인하세요.",
                    "Copied Flow /animate command. Attach the approved start frame and check single-output cost.",
                  )
                }
              >
                {copiedPayload === references.directCommands.animateSlashCommand
                  ? <Check size={14} aria-hidden="true" />
                  : <Copy size={14} aria-hidden="true" />}
                <span>
                  {copiedPayload === references.directCommands.animateSlashCommand
                    ? bt("Flow /animate 명령 복사됨", "Flow /animate command copied")
                    : bt("Flow /animate 명령 복사", "Copy Flow /animate command")}
                </span>
              </button>
              <button type="button" disabled={disabled} className={ACTION_BTN_CLASS}
                onClick={() => void handleCopy(references.clipboardText, "Flow 참고 자료 프롬프트를 복사했어요.", "Copied Flow reference prompts.")}>
                <Copy size={14} aria-hidden="true" />{bt("참고 자료 복사", "Copy references")}
              </button>
              <button type="button" disabled={disabled} className={ACTION_BTN_CLASS} onClick={downloadReferences}>
                <Download size={14} aria-hidden="true" />{bt("참고 자료 JSON 저장", "Save reference JSON")}
              </button>
            </div>
            <div className="rounded-lg border border-line bg-panel/50 px-3 py-0.5">
              <button
                type="button"
                aria-expanded={showReferencePrompts}
                aria-controls={`${id}-reference-prompts`}
                onClick={() => setShowReferencePrompts((prev) => !prev)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>{bt("참고 프롬프트 3종 · 실행 체크리스트 보기", "View 3 reference prompts & checklist")}</span>
                <span aria-hidden="true" className="shrink-0 text-fg-3">{showReferencePrompts ? "−" : "+"}</span>
              </button>
              <div
                id={`${id}-reference-prompts`}
                hidden={!showReferencePrompts}
                className={showReferencePrompts ? "grid gap-2 pb-2.5" : "hidden"}
              >
                <p className="m-0 leading-relaxed text-fg-2 [word-break:keep-all]" data-testid="flow-direct-command-reminder">
                  {bt(references.directCommands.checklistReminderKo, references.directCommands.checklistReminderEn)}
                </p>
                <ol className="m-0 grid list-none gap-2 p-0">
                  {references.slots.map((slot) => (
                    <li key={slot.kind} className="rounded-lg border border-line bg-card p-2.5 leading-relaxed">
                      <strong className="block font-semibold text-fg [word-break:keep-all]">{bt(slot.labelKo, slot.labelEn)}</strong>
                      <p className="mt-0.5 mb-1 text-fg-2 [word-break:keep-all]">{bt(slot.usageHintKo, slot.usageHintEn)}</p>
                      <p className="m-0 font-mono text-xs text-fg [overflow-wrap:anywhere]">{slot.prompt}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-music-pack-section">
          <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent [word-break:keep-all]">
            <Music size={14} aria-hidden="true" />{bt("Flow Music 배경 음악", "Flow Music soundtrack")}
          </h3>
          <p className="m-0 tabular-nums text-fg-2 [word-break:keep-all]">
            {musicPack.bpmRange.label} · {musicPack.durationSeconds}s · {bt("음악 잔액", "Music balance")} {showBalance(account.musicCredits)}
          </p>
          <div className="grid gap-2 sm:grid-cols-3" data-testid="flow-music-arc-grid">
            {musicPack.arcSegments.map((segment) => (
              <div key={segment.stage} className="rounded-lg border border-line bg-card p-2.5 tabular-nums">
                <strong className="block text-fg">{bt(segment.labelKo, segment.labelEn)} · {segment.startSec.toFixed(1)}–{segment.endSec.toFixed(1)}s</strong>
                <p className="mt-1 mb-0 text-xs leading-snug text-fg-2 [word-break:keep-all]">{bt(segment.cueKo, segment.cueEn)}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={disabled} className={ACTION_BTN_CLASS}
              onClick={() => void handleCopy(musicPack.clipboardText, "Flow Music 프롬프트를 복사했어요.", "Copied the Flow Music prompt.")}>
              <Copy size={14} aria-hidden="true" />{bt("BGM 프롬프트 복사", "Copy soundtrack prompt")}
            </button>
            <a href={musicPack.musicUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={`${ACTION_BTN_CLASS} text-accent underline`}>
              {bt("Flow Music 열기", "Open Flow Music")}<ExternalLink size={14} aria-hidden="true" />
            </a>
            {onImportAudioFile ? (
              <>
                <input
                  ref={audioInputRef}
                  id={`${id}-flow-music-file`}
                  data-testid="flow-music-quick-import-input"
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4,.mp3,.wav,.ogg,.m4a"
                  disabled={disabled}
                  className="sr-only"
                  aria-label={bt("Flow Music 완성 트랙 바로 불러오기", "Quick import finished Flow Music track")}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void onImportAudioFile(file);
                    emitNotice(bt(`Flow Music 음원(${file.name})을 BGM으로 연결해요.`, `Connecting Flow Music track (${file.name}) as BGM.`));
                  }}
                />
                <button
                  type="button"
                  data-testid="flow-music-quick-import-btn"
                  disabled={disabled}
                  className={ACTION_BTN_CLASS}
                  onClick={() => audioInputRef.current?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{bt("Flow Music 음원 바로 넣기", "Drop in Flow Music audio")}</span>
                </button>
              </>
            ) : null}
          </div>
          <div className="rounded-lg border border-line bg-panel/50 px-3 py-0.5">
            <button
              type="button"
              aria-expanded={showMusicPrompt}
              aria-controls={`${id}-music-prompt`}
              onClick={() => setShowMusicPrompt((prev) => !prev)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>{bt("BGM 프롬프트 원문 보기", "View soundtrack prompt")}</span>
              <span aria-hidden="true" className="shrink-0 text-fg-3">{showMusicPrompt ? "−" : "+"}</span>
            </button>
            <pre
              id={`${id}-music-prompt`}
              hidden={!showMusicPrompt}
              className={showMusicPrompt ? "mt-0 mb-2.5 overflow-x-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]" : "hidden"}
            >
              <code>{musicPack.musicPrompt}</code>
            </pre>
          </div>
          <div className="grid gap-2 border-t border-line pt-3" data-testid="flow-promo-bgm-preview-strip">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="m-0 text-xs font-bold text-fg [word-break:keep-all]">
                {bt("트레일러 BGM 빠른 미리듣기 (Lyria 4 · -14 LUFS)", "Quick trailer BGM preview (Lyria 4 · -14 LUFS)")}
              </h4>
              <span className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
                {bt(`${promoMusicCues.length}곡 · 누를 때만 로드`, `${promoMusicCues.length} cues · loads on click`)}
              </span>
            </div>
            <ul className="m-0 list-none divide-y divide-line border-y border-line p-0">
              {promoMusicCues.map((cue) => {
                const isOpen = activePromoCueId === cue.id;
                const cueLabel = bt(cue.labelKo, cue.labelEn);
                const cueGenre = bt(cue.genreKo, cue.genreEn);
                return (
                  <li key={cue.id} data-testid={`flow-promo-bgm-cue-${cue.id}`} className="py-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <strong className="block text-xs font-semibold text-fg [word-break:keep-all]">
                          {cueLabel}
                        </strong>
                        <span className="block text-xs text-fg-2 tabular-nums [word-break:keep-all]">
                          {cueGenre} · {cue.bpm} BPM · {cue.durationSec}s
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={disabled}
                          aria-pressed={isOpen}
                          aria-label={
                            isOpen
                              ? bt(`${cue.labelKo} 미리듣기 닫기`, `Close ${cue.labelEn} preview`)
                              : bt(`${cue.labelKo} 미리듣기`, `Preview ${cue.labelEn}`)
                          }
                          data-testid={`flow-promo-bgm-toggle-${cue.id}`}
                          className={`${ACTION_BTN_CLASS} rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:border-line-strong ${isOpen ? "promo-primary" : ""}`}
                          onClick={() => setActivePromoCueId((prev) => (prev === cue.id ? null : cue.id))}
                        >
                          {isOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          <span>{isOpen ? bt("닫기", "Close") : bt("미리듣기", "Preview")}</span>
                        </button>
                        <a
                          href={cue.src}
                          download={`${cue.id}.mp3`}
                          aria-label={bt(`${cue.labelKo} MP3 저장`, `Download ${cue.labelEn} MP3`)}
                          data-testid={`flow-promo-bgm-download-${cue.id}`}
                          className={`${ACTION_BTN_CLASS} rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:border-line-strong`}
                        >
                          <Download size={13} aria-hidden="true" />
                          <span>MP3</span>
                        </a>
                      </div>
                    </div>
                    {isOpen ? (
                      <audio
                        key={cue.id}
                        controls
                        preload="none"
                        src={cue.src}
                        aria-label={bt(`${cue.labelKo} 오디오 미리듣기`, `${cue.labelEn} audio preview`)}
                        data-testid={`flow-promo-bgm-audio-${cue.id}`}
                        className="mt-2 block min-h-11 w-full"
                      >
                        <track
                          kind="captions"
                          src="data:text/vtt;charset=utf-8,WEBVTT"
                          srcLang={bt("ko", "en")}
                          label={bt("연주곡 자막 없음", "Instrumental track")}
                        />
                      </audio>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-fg-2 [word-break:keep-all]" data-testid="flow-ultra-hub-bridge">
            <span>
              {bt("Ultra 분리 지갑·16무드 스코어는 연동 허브에서 열어요.", "Open separate wallets and 16-mood scores in the hub.")}
            </span>
            {inRouter ? (
              <Link
                to="/settings/integrations?view=guide#google-ultra-hub"
                data-testid="flow-ultra-hub-link"
                className={`${ACTION_BTN_CLASS} text-accent underline`}
              >
                <WalletCards size={14} aria-hidden="true" />
                <span>{bt("Ultra 6지갑 생태계 허브", "Ultra 6-wallet hub")}</span>
              </Link>
            ) : (
              <a
                href="/settings/integrations?view=guide#google-ultra-hub"
                data-testid="flow-ultra-hub-link"
                className={`${ACTION_BTN_CLASS} text-accent underline`}
              >
                <WalletCards size={14} aria-hidden="true" />
                <span>{bt("Ultra 6지갑 생태계 허브", "Ultra 6-wallet hub")}</span>
              </a>
            )}
          </div>
        </div>

        <PromoFlowVeoMvGallery disabled={disabled} />

        <PromoFlowSocialHooksStrip disabled={disabled} />

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-team-reference-scenes">
          <h3 className="m-0 text-xs font-bold text-accent [word-break:keep-all]">
            {bt("아틀리에 6장면 기준 컷", "Atelier 6-scene reference stills")}
          </h3>
          <p className="m-0 text-fg-2 [word-break:keep-all]">
            {bt("Nano Banana 3 기준 컷 예시(실제 화면 캡처 아님).", "Nano Banana 3 concept stills (not live UI captures).")}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {FLOW_TEAM_REFERENCE_SCENES.map((scene) => (
              <figure key={scene.id} className="m-0 grid gap-1">
                <img
                  src={scene.src}
                  alt={bt(scene.ko, scene.en)}
                  width={1280}
                  height={720}
                  loading="lazy"
                  decoding="async"
                  className="aspect-video w-full rounded-lg object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                />
                <figcaption className="text-xs font-medium text-fg-2 [word-break:keep-all]">{bt(scene.ko, scene.en)}</figcaption>
              </figure>
            ))}
          </div>
        </div>
        {!onNotice && localNotice ? <p className="promo-notice mb-0 [word-break:keep-all]" data-tone="good" role="status">{localNotice}</p> : null}
      </div>
    </details>
  );
}
