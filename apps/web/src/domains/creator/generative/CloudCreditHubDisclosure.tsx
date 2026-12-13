import { ChevronDown, Cloud } from "lucide-react";
import { Suspense, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import type { InferenceKind } from "./media-inference-client";

const LazyCloudCreditPriorityPanel = lazyRetry(
  () => import("./CloudCreditPriorityPanel").then((m) => ({ default: m.CloudCreditPriorityPanel })),
  "CloudCreditPriorityPanel",
);

const HUB_MODES: ReadonlyArray<{
  readonly kind: InferenceKind;
  readonly ko: string;
  readonly en: string;
  readonly promptKo: string;
  readonly promptEn: string;
}> = [
  {
    kind: "render-to-2d",
    ko: "Canva · AI 2D",
    en: "Canva · AI 2D",
    promptKo: "따뜻한 아틀리에 자연광 웹툰 컷 · 배경과 캐릭터 조화",
    promptEn: "Warm sunlit atelier webtoon panel with balanced foreground & background",
  },
  {
    kind: "image-to-3d",
    ko: "Meshy 3D",
    en: "Meshy 3D",
    promptKo: "웹툰 배경용 로우폴리 교실·소품 3D 에셋 브리프",
    promptEn: "Low-poly webtoon classroom & prop 3D asset brief",
  },
  {
    kind: "image-to-video",
    ko: "Google Flow · Veo",
    en: "Google Flow · Veo",
    promptKo: "웹툰 컷 카메라 틸트·시선 전환 모션 예고편",
    promptEn: "Webtoon panel camera pan and gaze transition trailer",
  },
];

export interface CloudCreditHubDisclosureProps {
  readonly dataTestId?: string;
  readonly defaultPrompt?: string;
  readonly className?: string;
}

/**
 * `/create`, `/studio/motion-webtoon`, `/membership`에서 공용으로 여는
 * 외부 AI·디자인 무료/보유 크레딧 허브 접이식 패널.
 *
 * 열기 전까지 무거운 패널 코드를 로드하지 않으며, 자동 과금 없이 프롬프트 복사·핸드오프만 지원한다.
 */
export function CloudCreditHubDisclosure({
  dataTestId = "cloud-credit-hub-disclosure",
  defaultPrompt,
  className,
}: CloudCreditHubDisclosureProps) {
  const bt = useBilingual("CloudCreditHubDisclosure");
  const [activated, setActivated] = useState(false);
  const [kind, setKind] = useState<InferenceKind>("render-to-2d");
  const activeMode = HUB_MODES.find((entry) => entry.kind === kind) ?? HUB_MODES[0]!;
  const userPrompt = defaultPrompt?.trim();
  const effectivePrompt = userPrompt || bt(activeMode.promptKo, activeMode.promptEn);

  return (
    <details
      data-testid={dataTestId}
      className={cn("group rounded-2xl border border-line bg-card", className)}
      onToggle={(event) => {
        if (event.currentTarget.open) setActivated(true);
      }}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-3 [word-break:keep-all]">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden="true">
            <Cloud size={17} />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-fg">
              {bt("Google Flow · Canva · Meshy 크레딧 연동 허브", "Google Flow · Canva · Meshy Credit Hub")}
            </span>
            <span className="mt-0.5 block text-xs font-normal text-fg-3">
              {userPrompt
                ? bt("입력한 아이디어는 보호 중이에요. 공개 자료는 생성 실험실에서 확인 후 전달할 수 있어요.", "Your idea is protected. Confirm public material in the Generative Lab to share it.")
                : bt("기본 예문으로 무료 크레딧 사용 방법을 확인해 보세요.", "Explore free credits with a sample prompt.")}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-good/40 bg-good/12 px-2.5 py-0.5 text-[11px] font-bold text-fg">
            {bt("자동 결제 없음", "No automatic billing")}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </summary>
      {activated ? (
        <div className="space-y-3 border-t border-line p-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label={bt("외부 크레딧 작업 유형", "Credit workflow mode")}>
            {HUB_MODES.map((entry) => {
              const selected = entry.kind === kind;
              return (
                <button
                  key={entry.kind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setKind(entry.kind)}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 text-xs font-semibold transition-colors",
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bt(entry.ko, entry.en)}
                </button>
              );
            })}
          </div>
          <Suspense
            fallback={
              <p role="status" className="text-xs text-fg-2">
                {bt("크레딧 연동 허브를 여는 중…", "Loading cloud credit hub…")}
              </p>
            }
          >
            <LazyCloudCreditPriorityPanel
              kind={kind}
              manuscriptVisibility={userPrompt ? "unpublished" : "published"}
              prompt={effectivePrompt}
              negative=""
              aspect="portrait"
              frames={49}
              strength={0.65}
              hasUserApiKey={false}
              managedRuntimeReady={false}
            />
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}
