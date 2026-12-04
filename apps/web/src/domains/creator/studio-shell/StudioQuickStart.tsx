import {
  translateBilingualValueForLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, PanelsTopLeft, PencilLine, Plus, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useStudioHistoryEntrySessionKey } from "./studio-mode-project-create-session";
import {
  launchStudioQuickStart,
  STUDIO_QUICK_START_DEFINITIONS,
  type StudioQuickStartDefinition,
  type StudioQuickStartId,
} from "./studio-quick-start-launch";
import { STUDIO_QUICK_START_UNSAVED_HREF } from "./use-studio-quick-start-link";

const QUICK_START_ICONS = { webtoon: PanelsTopLeft, draw: PencilLine } satisfies Record<StudioQuickStartId, typeof PencilLine>;
const QUICK_STARTS = STUDIO_QUICK_START_DEFINITIONS;

type QuickStart = StudioQuickStartDefinition;

/** A deliberate click creates a real, recoverable project; mounting/prefetching never does. */
export function StudioQuickStart({ locale, presentation = "section" }: {
  readonly locale: string;
  readonly presentation?: "section" | "drawing-card";
}) {
  useBilingualI18nRevision();
  const copy = (ko: string, en: string): string =>
    translateBilingualValueForLocale(
      locale,
      "domains.creator.studio.shell.StudioQuickStart",
      ko,
      en,
    );
  const navigate = useNavigate();
  const sessionKey = useStudioHistoryEntrySessionKey();
  const errorId = useId();
  const starting = useRef(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardTilt = usePointerTilt<HTMLElement>({
    maxTilt: 4.5,
    perspectivePx: 1050,
    enableSpecularRim: true,
  });

  useEffect(() => {
    if (busyId === null || typeof window === "undefined") return;
    const resetBusy = () => {
      starting.current = false;
      setBusyId(null);
    };
    window.addEventListener("popstate", resetBusy);
    window.addEventListener("pageshow", resetBusy);
    return () => {
      window.removeEventListener("popstate", resetBusy);
      window.removeEventListener("pageshow", resetBusy);
    };
  }, [busyId]);

  function start(item: QuickStart) {
    if (starting.current) return;
    starting.current = true;
    setBusyId(item.id);
    setError(null);
    try {
      navigate(launchStudioQuickStart({ id: item.id, locale, sessionKey }), { replace: false });
    } catch {
      starting.current = false;
      setBusyId(null);
      setError(copy("이 브라우저에서 새 작업을 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인한 뒤 다시 시도해 주세요. 기존 작업은 변경하지 않았어요.", "This browser could not save a new project. Check available storage and browser settings, then retry. Existing work was not changed."));
    }
  }

  if (presentation === "drawing-card") {
    return (
      <article
        ref={cardTilt.ref}
        {...cardTilt.handlers}
        className="create-start-choice create-start-choice-drawing atelier-tilt-surface ink-frame"
        data-spectrum-domain="draw"
        data-ink-enter="panel"
        style={{ "--ink-i": 1, "--ink-radius": "18px" } as CSSProperties}
      >
        <span className="atelier-tilt-sheen" aria-hidden="true" />
        <div className="create-start-choice-copy">
          <div className="create-start-choice-text">
            <span className="create-start-choice-pill" aria-hidden="true">
              01 · {copy("즉시 캔버스", "Instant Canvas")}
            </span>
            <h2>{copy("그림부터 시작", "Start with drawing")}</h2>
            <p className="create-start-choice-description">
              {copy("새 세로 웹툰 원고를 바로 열어요. 이름과 크기는 그리면서 바꿔도 돼요", "Opens a new vertical webtoon right away. Rename or resize it later")}
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => start(QUICK_STARTS[0])}
              className="create-start-choice-action fx-sheen ink-arrow"
              aria-busy={busyId !== null}
              aria-describedby={error ? errorId : undefined}
            >
              {busyId ? copy("새 웹툰 여는 중…", "Opening a new webtoon…") : copy("바로 그리기", "Start drawing")}
              <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            {error ? (
              <p id={errorId} role="alert" className="create-start-choice-error">
                <span className="block">{error}</span>
                <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="mt-2 inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline underline-offset-4">
                  {copy("저장 없이 그려 보기", "Draw without saving")}
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </p>
            ) : null}
          </div>
        </div>
        <div className="create-start-choice-media" aria-hidden="true">
          <img
            className="create-start-choice-art"
            src="/brand/luminous-atelier-20261114/scene-hero-living-atelier.webp"
            alt=""
            width={640}
            height={420}
            loading="eager"
            decoding="async"
          />
        </div>
      </article>
    );
  }

  return (
    <section
      id="quick-draw"
      className="mt-6 rounded-2xl border border-line bg-panel px-4 py-5 sm:px-6"
      aria-label={copy("빠른 시작", "Quick start")}
      data-studio-quick-start="true"
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-medium text-fg-2">
            <Zap size={15} strokeWidth={1.6} aria-hidden="true" />
            {copy("설정 없이 시작", "Start without setup")}
          </p>
          <h2 className="mt-2 text-xl font-semibold text-fg [word-break:keep-all]">
            {copy("바로 시작하기", "Start right away")}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-fg-2">
            {translateBilingualValueForLocale(locale, "domains.creator.studio.shell.StudioQuickStart", "웹툰은 컷·말풍선 중심 작업공간으로, 그림은 브러시·레이어 중심 작업공간으로 바로 열어요.", "Webtoons open panel-and-balloon first; drawings open brush-and-layer first.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {QUICK_STARTS.map((item) => {
            const Icon = QUICK_START_ICONS[item.id];
            const busy = busyId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => start(item)}
                className={buttonClass({
                  variant: item.id === "webtoon" ? "solid" : "outline",
                  size: "lg",
                  className: "min-h-12 shrink-0 gap-2",
                })}
              >
                <Icon size={18} aria-hidden="true" />
                {busy ? (copy("여는 중…", "Opening…")) : copy(item.labelKo, item.labelEn)}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            );
          })}
          <Link href="/studio/new" className={buttonClass({ variant: "quiet", size: "lg", className: "min-h-12 gap-2" })}>
            <Plus size={17} aria-hidden="true" />
            {copy("다른 작업 만들기", "More project types")}
          </Link>
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
    </section>
  );
}
