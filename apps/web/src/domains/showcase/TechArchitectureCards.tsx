// 기술 여덟 가지 — 그림과 이름, 되는지만 먼저 보이고, 쓰인 기술과 구현 위치는 눌러야 펼쳐진다.
import { TECH_ARCHITECTURE_CARDS } from "./modern-tech-showcase-data";
import type { TechSpectrumDomain } from "./TechArchitectureVisualDeck";

import { cn } from "@/shared/lib/utils";

const CARD_DOMAINS: Readonly<Record<string, TechSpectrumDomain>> = {
  "webgpu-wasm64": "draw", "sqlite-opfs": "3d", "yjs-webrtc": "collab", "remotion-pipeline": "character",
  "ai-agent-harness": "market", "multi-device-io": "3d", "webaudio-foley": "character", "chrome-nextgen-apis": "draw",
};

export function TechArchitectureCards({ locale, currentLabel, expandingLabel }: {
  readonly locale: "ko" | "en";
  readonly currentLabel: string;
  readonly expandingLabel: string;
}) {
  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
      {TECH_ARCHITECTURE_CARDS.map((card) => {
        const domain = CARD_DOMAINS[card.id] ?? "3d";
        const current = card.status === "current";
        return (
          <article key={card.id} data-testid={`tech-arch-card-${card.id}`} data-spectrum-domain={domain} className="flex min-w-0 gap-3">
            {card.spritePath ? (
              <span aria-hidden="true" data-spectrum-domain={domain} className="atelier-emblem-stage size-14 shrink-0 self-start p-1.5">
                <img src={card.spritePath} alt="" width={192} height={192} loading="lazy" decoding="async" className="size-full object-contain" />
              </span>
            ) : null}
            <div className="min-w-0 flex-1">
              <h3 className="m-0 text-base font-bold text-fg">{card.title[locale]}</h3>
              <span className={cn("ts-status-pill mt-1.5", current ? "ts-status-good" : "ts-status-warn")}>{current ? currentLabel : expandingLabel}</span>
              <details className="text-sm text-fg-2">
                <summary className="min-h-11 cursor-pointer rounded py-3 font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  {locale === "ko" ? "구현 모듈 위치" : "Implementation paths"}
                </summary>
                <p className="m-0 pb-2 leading-6">{card.subtitle[locale]}</p>
                <p className="m-0 pb-2 leading-6">{card.whyInteresting[locale]}</p>
                <p className="m-0 pb-2 leading-6">{card.indexLabel} · {card.stackTags.join(" · ")}</p>
                <p className="m-0 break-all pb-2 font-mono text-xs leading-5">{card.repoPaths.join(" · ")}</p>
              </details>
            </div>
          </article>
        );
      })}
    </div>
  );
}
