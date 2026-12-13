import {
  Check,
  ChevronRight,
  Clapperboard,
  Cloud,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { aiStudioSurface } from "../ai/ai-studio-hub";
import { SHOWCASE_PROMO_PATH } from "../publishing/showcase-links";
import {
  downloadGenerativeHandoffJson,
  planGenerativeMediaRoute,
  type GenerativeMediaRouteInput,
  type GenerativeRoutingTier,
  type GenerativeTierStatus,
} from "./cloud-credit-media-adapter";
import { generativeMode } from "./generative-modes";
import type { InferenceKind, InferenceRequest } from "./media-inference-client";

const AI_SETTINGS_HREF = aiStudioSurface("settings").href;

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const PRIMARY_ACTION = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent shadow-sm hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
  TACTILE_TRANSITION,
);

const SECONDARY_ACTION = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
  TACTILE_TRANSITION,
);

const TIER_ICONS = {
  "user-key": KeyRound,
  "cloud-free-credit": Cloud,
  "local-gpu": Cpu,
} as const;

export interface CloudCreditPriorityPanelProps {
  readonly manuscriptVisibility: NonNullable<GenerativeMediaRouteInput["manuscriptVisibility"]>;
  readonly onPublicationChange?: (published: boolean) => void;
  readonly kind: InferenceKind;
  readonly prompt: string;
  readonly negative: string;
  readonly aspect: InferenceRequest["aspect"];
  readonly frames: InferenceRequest["frames"];
  readonly strength: number;
  readonly hasUserApiKey: boolean;
  readonly managedRuntimeReady: boolean;
}

function tierStatusBadgeClass(status: GenerativeTierStatus): string {
  switch (status) {
    case "active":
      return "border-accent/50 bg-accent text-on-accent";
    case "standby":
      return "border-good/45 bg-good/12 text-fg";
    case "exhausted":
    case "privacy-blocked":
      return "border-warn/50 bg-warn/15 text-fg";
    case "unconfigured":
    case "setup-required":
      return "border-line bg-raised text-fg-2";
  }
}

function tierCardClass(status: GenerativeTierStatus, isActive: boolean): string {
  if (isActive && status === "active") {
    return "border-accent bg-accent-soft/75";
  }
  if (status === "exhausted" || status === "privacy-blocked") {
    return "border-warn/45 bg-warn/8";
  }
  if (isActive && status === "setup-required") {
    return "border-warn/50 bg-panel/80";
  }
  return "border-line bg-panel/60";
}

/**
 * `/studio/generate` 클라우드 크레딧 우선 라우팅 패널.
 *
 * 로컬 GPU가 준비되지 않은 창작자도 1순위 사용자 키(BYOK) 또는 2순위 무료·구독 크레딧 풀
 * (Google Flow · Veo · Cloudflare Workers AI · Meshy)로 즉시 작업할 수 있도록
 * 원클릭 프롬프트 팩 복사, JSON 핸드오프 저장, 크레딧 소진 시뮬레이션을 제공한다.
 */
export function CloudCreditPriorityPanel({
  manuscriptVisibility,
  onPublicationChange,
  kind,
  prompt,
  negative,
  aspect,
  frames,
  strength,
  hasUserApiKey,
  managedRuntimeReady,
}: CloudCreditPriorityPanelProps) {
  const bt = useBilingual("CloudCreditPriorityPanel");
  const headingId = useId();
  const [simulatedUserKey, setSimulatedUserKey] = useState<boolean | null>(null);
  const [exhaustedTiers, setExhaustedTiers] = useState<readonly GenerativeRoutingTier[]>([]);
  const [copiedPayloadText, setCopiedPayloadText] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [downloadedName, setDownloadedName] = useState<string | null>(null);

  const effectiveHasUserKey = simulatedUserKey ?? hasUserApiKey;

  const plan = useMemo(
    () =>
      planGenerativeMediaRoute({
        manuscriptVisibility,
        kind,
        prompt,
        negative,
        aspect,
        frames,
        strength,
        hasUserApiKey: effectiveHasUserKey,
        exhaustedTiers,
        managedRuntimeReady,
      }),
    [aspect, effectiveHasUserKey, exhaustedTiers, frames, kind, managedRuntimeReady, manuscriptVisibility, negative, prompt, strength],
  );

  const privacyBlocked = plan.payload.targetId === "privacy-blocked";
  const isCopied = copiedPayloadText === plan.payload.copyablePrompt;
  const simulationOverrideCount = (simulatedUserKey !== null ? 1 : 0) + exhaustedTiers.length;

  const toggleExhaustedTier = (tier: GenerativeRoutingTier) => {
    setExhaustedTiers((current) =>
      current.includes(tier) ? current.filter((item) => item !== tier) : [...current, tier],
    );
  };

  const resetSimulation = () => {
    setSimulatedUserKey(null);
    setExhaustedTiers([]);
  };

  const handleCopyPrompt = async () => {
    if (privacyBlocked) return;
    setCopyFailed(false);
    const ok = await copyText(plan.payload.copyablePrompt);
    if (ok) {
      setCopiedPayloadText(plan.payload.copyablePrompt);
    } else {
      setCopiedPayloadText(null);
      setCopyFailed(true);
    }
  };

  const handleDownloadHandoff = () => {
    if (privacyBlocked) return;
    const filename = downloadGenerativeHandoffJson(plan);
    setDownloadedName(filename);
  };

  return (
    <section
      aria-labelledby={headingId}
      data-generative-cloud-priority={plan.activeTier}
      data-spectrum-domain="3d"
      data-ink="panel"
      className="atelier-surface-card ink-frame min-w-0 rounded-3xl border border-line bg-card p-4 [word-break:keep-all] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <p className="text-xs font-bold tracking-wide text-accent">
            {bt("클라우드 크레딧 우선 경로", "Cloud-credit priority")}
          </p>
          <h2
            id={headingId}
            className="mt-1 text-lg font-bold tracking-[-0.02em] text-fg [text-wrap:balance] sm:text-xl"
          >
            {plan.unblockedWithoutLocalGpu
              ? bt(
                  `${plan.modeTitle.ko} · 로컬 GPU 없이 바로 시작`,
                  `${plan.modeTitle.en} · start now without local GPU`,
                )
              : bt(
                  `${plan.modeTitle.ko} · 로컬 GPU 폴백 단계`,
                  `${plan.modeTitle.en} · local GPU fallback stage`,
                )}
          </h2>
          <p className="mt-1 text-xs leading-5 text-fg-2 sm:text-sm sm:leading-6">
            {bt(
              "개인 키, 무료·구독 크레딧, GPU 순으로 사용 가능한 경로를 보여 줘요. 원고를 자동 전송하지 않아요.",
              "Check your personal key, free or subscription credits, then GPU availability. Nothing is sent automatically.",
            )}
          </p>
        </div>

        <span className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-good/45 bg-good/12 px-3 text-xs font-bold tabular-nums text-fg">
          <ShieldCheck size={14} className="text-good" aria-hidden="true" />
          {bt(
            plan.zeroOverageGuard.confirmationLabel.ko,
            plan.zeroOverageGuard.confirmationLabel.en,
          )}
        </span>
      </div>

      <ol
        aria-label={bt("생성 우선순위 단계", "Generative priority tiers")}
        data-ink-stagger="panel"
        className="mt-4 grid gap-2.5 md:grid-cols-3"
      >
        {plan.tiers.map((tierItem) => {
          const Icon = TIER_ICONS[tierItem.tier];
          const isActive = plan.activeTier === tierItem.tier;
          const isNeutralSurface =
            !isActive && tierItem.status !== "exhausted" && tierItem.status !== "setup-required" && tierItem.status !== "privacy-blocked";
          return (
            <li
              key={tierItem.tier}
              aria-current={isActive ? "step" : undefined}
              className={cn(
                "ink-frame flex min-w-0 flex-col rounded-2xl border p-3.5",
                isNeutralSurface
                  ? "atelier-surface-card border-line bg-card"
                  : tierCardClass(tierItem.status, isActive),
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-fg">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-6 place-items-center rounded-lg",
                      isActive ? "bg-accent text-on-accent" : "bg-panel text-accent",
                    )}
                  >
                    <Icon size={13} />
                  </span>
                  {bt(tierItem.title.ko, tierItem.title.en)}
                </span>
                <span
                  className={cn(
                    "inline-flex min-h-6 items-center rounded-full border px-2 text-[11px] font-bold tabular-nums",
                    tierStatusBadgeClass(tierItem.status),
                  )}
                >
                  {bt(tierItem.statusLabel.ko, tierItem.statusLabel.en)}
                </span>
              </div>

              <p className="mt-2 text-xs font-semibold leading-5 text-fg tabular-nums">
                {tierItem.providers.join(" · ")}
              </p>
              <p className="mt-1 text-xs leading-5 tabular-nums text-fg-2">
                {bt(tierItem.detail.ko, tierItem.detail.en)}
              </p>
              <p className="mt-2 border-t border-line pt-2 text-[11px] leading-4 tabular-nums text-fg-3">
                {bt(tierItem.quotaSummary.ko, tierItem.quotaSummary.en)}
              </p>
            </li>
          );
        })}
      </ol>

      {onPublicationChange ? (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold leading-5 text-fg">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-accent"
            checked={manuscriptVisibility === "published"}
            onChange={(event) => onPublicationChange(event.currentTarget.checked)}
          />
          {bt("현재 원고와 프롬프트가 모두 이미 공개된 자료임을 확인합니다.", "I confirm that the current manuscript and prompts are already public.")}
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {privacyBlocked ? (
          <p className="text-sm leading-5 text-fg-2">
            {bt("원고 보호 중에는 외부 링크, 프롬프트 복사, JSON 저장을 사용할 수 없어요.", "Manuscript protection disables external links, prompt copying and JSON export.")}
          </p>
        ) : (
          <>
            <button
              type="button"
              className={PRIMARY_ACTION}
              onClick={() => void handleCopyPrompt()}
            >
              {isCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {isCopied ? bt("프롬프트 복사됨", "Prompt copied") : bt("프롬프트 팩 복사", "Copy prompt pack")}
            </button>

            <button
              type="button"
              className={SECONDARY_ACTION}
              onClick={handleDownloadHandoff}
            >
              <Download size={14} aria-hidden="true" />
              {bt("JSON 핸드오프 저장", "Save JSON handoff")}
            </button>

            <a
              href={plan.payload.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(SECONDARY_ACTION, "border-accent/40 text-accent hover:bg-accent-soft")}
            >
              {bt(plan.payload.externalLabel.ko, plan.payload.externalLabel.en)}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <a
              href="https://www.canva.com"
              target="_blank"
              rel="noopener noreferrer"
              className={SECONDARY_ACTION}
            >
              {bt("Canva 열기", "Open Canva")}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </>
        )}

        <Link href={AI_SETTINGS_HREF} className={SECONDARY_ACTION}>
          <SlidersHorizontal size={14} aria-hidden="true" />
          {bt("AI 키·우선순위 설정", "AI key & priority settings")}
        </Link>

        <Link href={SHOWCASE_PROMO_PATH} className={SECONDARY_ACTION}>
          <Clapperboard size={14} aria-hidden="true" />
          {bt("홍보 영상 조립실", "Promo video studio")}
        </Link>
      </div>

      {!privacyBlocked && (copyFailed || downloadedName) ? (
        <p role="status" aria-live="polite" className="mt-2 text-xs leading-5 text-fg-2">
          {copyFailed
            ? bt("클립보드 복사 권한을 확인한 뒤 아래 프롬프트 미리보기에서 직접 복사해 주세요.", "Allow clipboard access or copy directly from the prompt preview below.")
            : bt(`${downloadedName} 파일을 저장했어요.`, `Saved ${downloadedName}.`)}
        </p>
      ) : null}

      <div className="mt-4 grid gap-2.5 lg:grid-cols-2">
        <details className="ink-frame group rounded-2xl border border-line bg-panel/70 px-3.5 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-bold text-fg sm:text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span>{bt("크레딧 소진 전환·시뮬레이션", "Simulate credit exhaustion")}</span>
              <span
                className={cn(
                  "inline-flex min-h-6 items-center rounded-full border px-2 text-[11px] font-bold tabular-nums",
                  simulationOverrideCount > 0
                    ? "border-accent/50 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-3",
                )}
              >
                {simulationOverrideCount > 0
                  ? bt(`적용 ${simulationOverrideCount}건`, `${simulationOverrideCount} active`)
                  : bt("기본 순서", "Default order")}
              </span>
            </span>
            <ChevronRight
              size={15}
              className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>

          <div className="grid gap-3 pb-3 pt-1">
            <p className="text-xs leading-5 text-fg-2">
              {bt(
                "실제 과금이나 외부 호출 없이 크레딧 소진 시 다음 순위로 넘어가는 동작을 미리 점검해요.",
                "Preview tier fallback with zero billing or network calls.",
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={effectiveHasUserKey}
                onClick={() => setSimulatedUserKey(!effectiveHasUserKey)}
                className={cn(
                  SECONDARY_ACTION,
                  effectiveHasUserKey && "border-accent bg-accent-soft text-accent",
                )}
              >
                {effectiveHasUserKey
                  ? bt("사용자 API 키 연결됨", "Personal key connected")
                  : bt("사용자 API 키 연결 가정", "Assume personal key")}
              </button>

              <button
                type="button"
                aria-pressed={exhaustedTiers.includes("user-key")}
                onClick={() => toggleExhaustedTier("user-key")}
                className={cn(
                  SECONDARY_ACTION,
                  exhaustedTiers.includes("user-key") && "border-warn/60 bg-warn/15 text-fg",
                )}
              >
                {bt("1순위 사용자 키 소진", "Exhaust Tier 1 key")}
              </button>

              <button
                type="button"
                aria-pressed={exhaustedTiers.includes("cloud-free-credit")}
                onClick={() => toggleExhaustedTier("cloud-free-credit")}
                className={cn(
                  SECONDARY_ACTION,
                  exhaustedTiers.includes("cloud-free-credit") && "border-warn/60 bg-warn/15 text-fg",
                )}
              >
                {bt("2순위 무료 크레딧 소진", "Exhaust Tier 2 free pool")}
              </button>

              <button
                type="button"
                disabled={simulationOverrideCount === 0}
                onClick={resetSimulation}
                className={SECONDARY_ACTION}
              >
                <RotateCcw size={13} aria-hidden="true" />
                {bt("기본 상태로 초기화", "Reset simulation")}
              </button>
            </div>
          </div>
        </details>

        <details className="ink-frame group rounded-2xl border border-line bg-panel/70 px-3.5 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-bold text-fg sm:text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span>{privacyBlocked
                ? bt("로컬 GPU VRAM 사양", "Local GPU VRAM")
                : bt("프롬프트 미리보기 · 로컬 GPU VRAM 사양", "Prompt preview & local GPU VRAM")}</span>
              <span className="inline-flex min-h-6 shrink-0 items-center whitespace-nowrap rounded-full border border-line bg-card px-2 text-[11px] font-bold tabular-nums text-fg-2">
                {bt(`권장 ${plan.recommendedVramGb}GB`, `${plan.recommendedVramGb}GB rec.`)}
              </span>
            </span>
            <ChevronRight
              size={15}
              className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>

          <div className="grid gap-3 pb-3 pt-1">
            {!privacyBlocked ? (
              <div>
                <p className="text-xs font-bold text-fg">
                  {bt(plan.payload.title.ko, plan.payload.title.en)}
                </p>
                <pre className="mt-1.5 max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-xl border border-line bg-card p-3 font-mono text-[11px] leading-5 text-fg-2">
                  {plan.payload.copyablePrompt}
                </pre>
              </div>
            ) : null}

            <div>
              <p className="text-xs font-bold text-fg">
                {bt("로컬 GPU 폴백 VRAM 권장 사양 (8 · 12 · 24GB)", "Local GPU fallback VRAM guide (8 / 12 / 24 GB)")}
              </p>
              <ul className="mt-1.5 grid gap-2">
                {plan.localGpuVramGuide.map((entry) => {
                  const isRecommended = entry.vramGb === plan.recommendedVramGb;
                  return (
                    <li
                      key={entry.vramGb}
                      className={cn(
                        "ink-frame rounded-xl border p-2.5 text-xs leading-5 tabular-nums",
                        isRecommended
                          ? "border-accent/50 bg-accent-soft/50"
                          : "atelier-surface-card border-line bg-card",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <strong className="font-bold tabular-nums text-fg">{entry.tierLabel}</strong>
                        <span className="text-[11px] font-semibold text-fg-2 tabular-nums">
                          {entry.engines.join(" · ")}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-fg-3 tabular-nums">
                        {bt(entry.note.ko, entry.note.en)}
                      </p>
                      <p className="mt-1 text-[11px] text-fg-2">
                        {bt("지원 모드", "Modes")}:{" "}
                        {entry.recommendedModes
                          .map((modeKind) => {
                            const info = generativeMode(modeKind);
                            return bt(info.title.ko, info.title.en);
                          })
                          .join(" · ")}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
