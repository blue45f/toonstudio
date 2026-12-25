import { ChevronDown, Cpu, HardDrive, SlidersHorizontal } from "lucide-react";
import { Suspense, useId, useState } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import {
  CREDIT_CASCADE_SERVICES,
  LOCAL_GPU_TIER_PROFILES,
  LOCAL_GPU_VRAM_GUIDES,
  isTier2ServiceAvailable,
  type BrowserWebGpuProbe,
  type CascadeExhaustionReason,
  type CreditCascadeExecutionPlan,
  type CreditCascadeServiceId,
  type CreditCascadeState,
  type LocalGpuVramTierId,
} from "./credit-cascade-policy";

const CUTOFF_PRESETS: readonly number[] = Object.freeze([70, 80, 90, 95]);

const ChromeGeminiNanoLocalDeck = lazyRetry(
  () => import("./ChromeGeminiNanoLocalDeck"),
  "ChromeGeminiNanoLocalDeck",
);

export interface CreditCascadeLocalGpuSectionProps {
  readonly state: CreditCascadeState;
  readonly plan: CreditCascadeExecutionPlan;
  readonly webGpu: BrowserWebGpuProbe;
  readonly exhaustedCount: number;
  readonly onSelectVramTier: (tierId: LocalGpuVramTierId) => void;
  readonly onChangeCutoff: (serviceId: CreditCascadeServiceId, cutoffPercent: number) => void;
  readonly onSimulateExhaustion: (serviceId: CreditCascadeServiceId, reason: CascadeExhaustionReason) => void;
  readonly onRestoreService: (serviceId: CreditCascadeServiceId) => void;
}

/**
 * 3순위 로컬 AI · 로컬 GPU 준비 상태 카드와 버튼 기반 점진적 공개 패널.
 * - 브라우저 WebGPU 감지 결과, Ollama/llama.cpp/LM Studio 및 ComfyUI 직결 안내, 결정론 코치 폴백
 * - VRAM 사양별(8GB / 12GB / 24GB+) 권장 로컬 모델
 * - 서비스별 안전 차단선(70~95%) 조정 및 개별 소진 전환 점검
 */
export function CreditCascadeLocalGpuSection({
  state,
  plan,
  webGpu,
  exhaustedCount,
  onSelectVramTier,
  onChangeCutoff,
  onSimulateExhaustion,
  onRestoreService,
}: CreditCascadeLocalGpuSectionProps) {
  const baseId = useId();
  const vramPanelId = `${baseId}-vram-panel`;
  const simPanelId = `${baseId}-sim-panel`;
  const [vramOpen, setVramOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const activeVramGuide =
    LOCAL_GPU_VRAM_GUIDES.find((guide) => guide.id === state.preferredVramTier)
    ?? LOCAL_GPU_VRAM_GUIDES[1]
    ?? LOCAL_GPU_VRAM_GUIDES[0];

  const localRuntimeCards = [
    {
      profile: LOCAL_GPU_TIER_PROFILES["webgpu-browser"],
      ready: webGpu.supported,
      badgeKo: webGpu.supported ? "감지됨" : "미감지",
    },
    {
      profile: LOCAL_GPU_TIER_PROFILES["ollama-local-gpu"],
      ready: state.localOllamaConnected,
      badgeKo: state.localOllamaConnected ? "연결됨" : "직결 대기",
    },
    {
      profile: LOCAL_GPU_TIER_PROFILES["comfyui-local-gpu"],
      ready: state.localComfyUiConnected,
      badgeKo: state.localComfyUiConnected ? "연결됨" : "직결 대기",
    },
    {
      profile: LOCAL_GPU_TIER_PROFILES["deterministic-local"],
      ready: true,
      badgeKo: "상시 준비",
    },
  ] as const;

  return (
    <div
      data-testid="credit-cascade-tier3-card"
      className={cn(
        "mt-4 rounded-2xl border p-3.5 sm:p-4 [word-break:keep-all]",
        plan.activeTier === 3 ? "border-accent/50 bg-accent-soft/35" : "border-line bg-panel/70",
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <Cpu className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <h3 className="text-base font-bold text-fg">
            3순위 로컬 AI · 로컬 GPU 안전 전환 준비 상태
          </h3>
        </div>
        <span
          data-testid="cascade-webgpu-status"
          className={cn(
            "inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-bold",
            webGpu.supported ? "bg-good/12 text-good" : "bg-raised text-fg-2",
          )}
        >
          {webGpu.statusLabelKo}
        </span>
      </div>

      <p className="mt-1.5 text-xs leading-5 text-fg-2">{webGpu.detailKo}</p>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {localRuntimeCards.map(({ profile, ready, badgeKo }) => {
          const isSelectedTier3 = plan.activeTier === 3 && plan.activeLocalProfile?.id === profile.id;
          return (
            <article
              key={profile.id}
              data-testid={`cascade-local-profile-${profile.id}`}
              data-selected={isSelectedTier3 ? "true" : "false"}
              className={cn(
                "flex min-w-0 flex-col justify-between gap-2 rounded-xl border p-3",
                isSelectedTier3 ? "border-accent/50 bg-card" : "border-line bg-card/75",
              )}
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-xs font-bold text-fg">{profile.shortLabelKo}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-bold",
                      isSelectedTier3
                        ? "bg-accent text-on-accent"
                        : ready
                          ? "bg-good/12 text-good"
                          : "bg-raised text-fg-2",
                    )}
                  >
                    {isSelectedTier3 ? "활성 전환" : badgeKo}
                  </span>
                </div>
                <p className="text-xs leading-5 text-fg-2">{profile.summaryKo}</p>
              </div>
              <div className="space-y-0.5 border-t border-line/70 pt-2 text-xs text-fg-3 tabular-nums">
                <p className="font-semibold text-fg-2">{profile.recommendedModel}</p>
                <p>{profile.defaultEndpoint ? `로컬 주소: ${profile.defaultEndpoint}` : profile.costLabelKo}</p>
              </div>
            </article>
          );
        })}
      </div>

      <div className="mt-3.5 space-y-2">
        <section
          data-testid="cascade-local-gpu-details"
          data-open={vramOpen ? "true" : "false"}
          className="rounded-xl border border-line bg-card/80"
        >
          <button
            type="button"
            aria-expanded={vramOpen}
            aria-controls={vramPanelId}
            onClick={() => setVramOpen((prev) => !prev)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-bold text-fg outline-none transition-[background-color,color] duration-150 hover:bg-raised/40 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <span className="flex min-w-0 items-center gap-2">
              <HardDrive className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>로컬 GPU VRAM 사양별 권장 모델 · Ollama · llama.cpp · LM Studio · ComfyUI 연결 가이드</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-raised px-2.5 py-0.5 text-xs font-bold text-fg-2 tabular-nums">
                {activeVramGuide?.labelKo ?? "12GB VRAM"}
              </span>
              <ChevronDown
                className={cn(
                  "size-4 text-fg-3 transition-transform duration-150 motion-reduce:transition-none",
                  vramOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </span>
          </button>

          <div id={vramPanelId} className={cn("space-y-3 border-t border-line p-3.5", !vramOpen && "hidden")}>
            <div role="group" aria-label="내 GPU VRAM 용량 선택" className="flex flex-wrap gap-2">
              {LOCAL_GPU_VRAM_GUIDES.map((guide) => {
                const selected = guide.id === state.preferredVramTier;
                return (
                  <button
                    key={guide.id}
                    type="button"
                    data-testid={`cascade-vram-tier-${guide.id}`}
                    aria-pressed={selected}
                    onClick={() => onSelectVramTier(guide.id)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold tabular-nums transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      selected
                        ? "bg-accent text-on-accent"
                        : "border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <span>{guide.labelKo}</span>
                    <span className={cn("text-xs font-normal", selected ? "text-on-accent/85" : "text-fg-3")}>
                      · {guide.hardwareClassKo}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeVramGuide ? (
              <div
                data-testid="cascade-vram-recommendation"
                className="grid gap-3 rounded-xl border border-line bg-panel/80 p-3.5 sm:grid-cols-2"
              >
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-fg">로컬 LLM 권장 (Ollama · llama.cpp · LM Studio)</p>
                  <ul className="space-y-1 text-xs text-fg-2 tabular-nums">
                    {activeVramGuide.llmModels.map((model) => (
                      <li key={model} className="rounded-lg bg-card px-2.5 py-1.5 font-medium text-fg">
                        {model}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs leading-5 text-fg-3">
                    {LOCAL_GPU_TIER_PROFILES["ollama-local-gpu"].setupHintKo}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-fg">로컬 GPU 미디어 권장 (ComfyUI · 127.0.0.1:8188)</p>
                  <ul className="space-y-1 text-xs text-fg-2 tabular-nums">
                    {activeVramGuide.mediaModels.map((model) => (
                      <li key={model} className="rounded-lg bg-card px-2.5 py-1.5 font-medium text-fg">
                        {model}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs leading-5 text-fg-3">
                    {LOCAL_GPU_TIER_PROFILES["comfyui-local-gpu"].setupHintKo}
                  </p>
                </div>
                <p className="text-xs leading-5 text-fg-2 sm:col-span-2">{activeVramGuide.summaryKo}</p>
              </div>
            ) : null}
          </div>
        </section>

        <section
          data-testid="cascade-simulation-details"
          data-open={simOpen ? "true" : "false"}
          className="rounded-xl border border-line bg-card/80"
        >
          <button
            type="button"
            aria-expanded={simOpen}
            aria-controls={simPanelId}
            onClick={() => setSimOpen((prev) => !prev)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-bold text-fg outline-none transition-[background-color,color] duration-150 hover:bg-raised/40 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <span className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
              <span>서비스별 안전 차단선 조정 및 개별 소진 전환 점검</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-raised px-2.5 py-0.5 text-xs font-bold text-fg-2 tabular-nums">
                {exhaustedCount > 0 ? `소진 ${exhaustedCount}/${plan.totalTier2Count}` : "전체 정상 · 90% 차단"}
              </span>
              <ChevronDown
                className={cn(
                  "size-4 text-fg-3 transition-transform duration-150 motion-reduce:transition-none",
                  simOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </span>
          </button>

          <div id={simPanelId} className={cn("space-y-2.5 border-t border-line p-3.5", !simOpen && "hidden")}>
            <p className="text-xs leading-5 text-fg-2">
              각 서비스의 안전 차단선은 최대 95%로 잠겨 있어 100% 유료 초과 과금이 발생하지 않아요.
              특정 서비스에서 402·429 오류가 났을 때 다음 풀로 넘어가는 흐름을 바로 점검할 수 있어요.
            </p>
            <div className="space-y-2">
              {state.tier2Order.map((serviceId) => {
                const spec = CREDIT_CASCADE_SERVICES[serviceId];
                const pool = state.tier2Pools[serviceId];
                const available = isTier2ServiceAvailable(pool, state.blockPaidOverage);
                return (
                  <div
                    key={serviceId}
                    className="flex flex-col gap-2 rounded-xl border border-line bg-panel/80 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-fg">{spec.labelKo}</p>
                      <p className="text-xs text-fg-3 tabular-nums">
                        현재 차단선 {pool.safetyCutoffPercent}% · {available ? "호출 가능" : "차단됨"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div role="group" aria-label={`${spec.labelKo} 안전 차단선 비율`} className="flex items-center gap-1">
                        {CUTOFF_PRESETS.map((pct) => {
                          const selected = pool.safetyCutoffPercent === pct;
                          return (
                            <button
                              key={pct}
                              type="button"
                              data-testid={`cascade-cutoff-${serviceId}-${pct}`}
                              aria-pressed={selected}
                              onClick={() => onChangeCutoff(serviceId, pct)}
                              className={cn(
                                "min-h-11 min-w-11 rounded-lg px-2 text-xs font-bold tabular-nums transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                                selected
                                  ? "bg-accent text-on-accent"
                                  : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                              )}
                            >
                              {pct}%
                            </button>
                          );
                        })}
                      </div>
                      {available ? (
                        <button
                          type="button"
                          data-testid={`cascade-exhaust-${serviceId}`}
                          onClick={() => onSimulateExhaustion(serviceId, "http_402")}
                          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                        >
                          소진 전환 테스트
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`cascade-restore-${serviceId}`}
                          onClick={() => onRestoreService(serviceId)}
                          className="inline-flex min-h-11 items-center rounded-lg bg-good/12 px-3 text-xs font-bold text-good transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                        >
                          복구
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <Suspense
        fallback={(
          <div
            data-testid="chrome-gemini-nano-deck-fallback"
            className="mt-4 rounded-2xl border border-line bg-card/80 p-4 text-xs font-semibold text-fg-2 [word-break:keep-all]"
          >
            Chrome 온디바이스 Gemini Nano 작업대를 불러오는 중이에요…
          </div>
        )}
      >
        <ChromeGeminiNanoLocalDeck />
      </Suspense>
    </div>
  );
}
