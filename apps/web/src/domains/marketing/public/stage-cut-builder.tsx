import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { WEBTOON_STAGES, type WebtoonStageId } from "@/shared/navigation/webtoon-stages";

import { STAGE_CUT_STEPS } from "./stage-cut-steps";

import "./stage-cut-builder.css";

const LAST = STAGE_CUT_STEPS.length - 1;
const STEP_MS = 720;

function stepFromSearch(value: string | null): number | null {
  const index = STAGE_CUT_STEPS.findIndex((step) => step.id === value);
  return index >= 0 ? index : null;
}

/** 화면에 들어오면 한 번만, 기획부터 연재까지 한 칸씩 채운다. 손을 대면 멈춘다. */
function useStagePlayback(initial: number | null, motionAllowed: boolean) {
  const [step, setStep] = useState(() => initial ?? (motionAllowed ? 0 : LAST));
  const [auto, setAuto] = useState(initial === null && motionAllowed);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (motionAllowed || !auto) return;
    setAuto(false);
    setStep(LAST);
  }, [auto, motionAllowed]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!auto || !frame || typeof IntersectionObserver === "undefined") return;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || timer) return;
      observer.disconnect();
      timer = window.setInterval(() => {
        setStep((current) => {
          if (current >= LAST) {
            window.clearInterval(timer);
            setAuto(false);
            return LAST;
          }
          return current + 1;
        });
      }, STEP_MS);
    }, { threshold: 0.4 });
    observer.observe(frame);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [auto]);

  const choose = (next: number) => {
    setAuto(false);
    setStep(Math.max(0, Math.min(LAST, next)));
  };
  return { step, choose, frameRef };
}

export interface StageCutBuilderProps {
  readonly titleId: string;
  readonly title: string;
  /** 첫 화면의 큰 제목이면 1, 쪽 안의 칸이면 2. */
  readonly level?: 1 | 2;
  /** 둘째 줄 이하의 조작. ⋯ 하나에 모은다. */
  readonly more?: readonly MoreItem[] | ((stage: WebtoonStageId) => readonly MoreItem[]);
  /** 단추 줄 아래 한 줄(예: 저장해도 공개되지 않는다는 안내). */
  readonly footnote?: ReactNode;
  /** 예전 단계 주소(#workflow-stage-3 같은 해시)를 단계로 읽는 표. */
  readonly anchors?: Readonly<Record<string, WebtoonStageId>>;
}

/**
 * 웹툰 한 컷이 기획 → 인물 → 콘티 → 작화 → 검수 → 저장 → 연재 순서로 완성되는 그림 한 장.
 * 막대를 밀거나 그림을 누르면 단계가 바뀌고, 채운 단추는 지금 단계의 실제 도구를 연다.
 */
export function StageCutBuilder(props: StageCutBuilderProps) {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const linked = stepFromSearch(searchParams.get("stage")) ?? stepFromSearch(props.anchors?.[hash] ?? null);
  // A stage navigation resets playback; changing the role filter does not.
  return <StageCutScene key={linked ?? "default"} {...props} linked={linked} />;
}

function StageCutScene({ titleId, title, level = 1, more = [], footnote, linked }: StageCutBuilderProps & {
  readonly linked: number | null;
}) {
  const bi = useBilingualLocalizer("domains.marketing.StageCutBuilder");
  const { motionAllowed } = useAtelierMotion({ honorDefaultCalm: false, observeVisibility: false });
  const { step, choose, frameRef } = useStagePlayback(linked, motionAllowed);
  const current = STAGE_CUT_STEPS[step] ?? STAGE_CUT_STEPS[0];
  if (!current) return null;
  const items = typeof more === "function" ? more(current.id) : more;
  const Heading = level === 1 ? "h1" : "h2";
  const on = (index: number) => (step >= index ? "true" : "false");

  return (
    <section className="stage-cut" aria-labelledby={titleId} data-stage-cut={current.id} data-step={step}>
      <div className="stage-cut__narration">
        <Heading id={titleId} className="stage-cut__title" data-script={bi("hangul", "latin")}>{title}</Heading>
      </div>
      {/* 그림을 누르면 다음 단계로. 키보드와 화면 읽기는 아래 막대 하나로 같은 일을 한다. */}
      <div ref={frameRef} className="stage-cut__frame" aria-hidden="true" onClick={() => choose(step >= LAST ? 0 : step + 1)}>
        <div className="stage-cut__layer stage-cut__backdrop" data-on={on(6)}>
          <ScenePanel scene="sunset" ratio="fill" playback="still" decorative />
        </div>
        <div className="stage-cut__page" data-release={on(6)}>
          <svg className="stage-cut__grid" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            <rect x="6" y="6" width="88" height="56" />
            <rect x="6" y="66" width="42" height="28" />
            <rect x="52" y="66" width="42" height="28" />
          </svg>
          <div className="stage-cut__layer stage-cut__main stage-cut__pencil" data-on={on(1)}>
            <ScenePanel scene="courier" ratio="fill" playback="still" decorative />
          </div>
          <div className="stage-cut__layer stage-cut__left" data-on={on(2)}>
            <ScenePanel scene="story" ratio="fill" playback="still" decorative />
          </div>
          <div className="stage-cut__layer stage-cut__main stage-cut__ink" data-on={on(3)}>
            <ScenePanel scene="courier" ratio="fill" playback="still" decorative />
          </div>
          <div className="stage-cut__layer stage-cut__right" data-on={on(3)}>
            <ScenePanel scene="draw" ratio="fill" playback="still" decorative />
          </div>
          <svg className="stage-cut__layer stage-cut__balloon" data-on={on(2)} viewBox="0 0 100 60" focusable="false">
            <path d="M14 8h72a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H40l-12 12 2-12H14a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8z" />
          </svg>
          <svg className="stage-cut__layer stage-cut__marks" data-on={on(4)} viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            <ellipse cx="30" cy="24" rx="12" ry="9" pathLength={1} />
            <path d="M70 72l6 6 12-14" pathLength={1} />
          </svg>
          <span className="stage-cut__layer stage-cut__stamp" data-on={on(5)}>
            <Check size={28} strokeWidth={3} />
          </span>
        </div>
      </div>

      <div className="stage-cut__controls">
        <div className="stage-cut__scrub">
          <div className="stage-cut__rail" style={{ "--stage-fill": `${(step / LAST) * 100}%` } as CSSProperties}>
            <span className="stage-cut__track" aria-hidden="true"><span className="stage-cut__thumb" /></span>
            <input
              type="range"
              className="stage-cut__range"
              min={0}
              max={LAST}
              step={1}
              value={step}
              onChange={(event) => choose(Number(event.target.value))}
              aria-label={bi("제작 단계", "Production stage")}
              aria-valuetext={bi(`${step + 1}/${LAST + 1} ${current.ko}`, `${step + 1} of ${LAST + 1}: ${current.en}`)}
            />
          </div>
          <ol className="stage-cut__ticks" aria-hidden="true">
            {STAGE_CUT_STEPS.map((item, index) => (
              <li key={item.id} data-reached={step >= index ? "true" : "false"} data-current={step === index ? "true" : "false"}>
                {bi(item.ko, item.en)}
              </li>
            ))}
          </ol>
        </div>
        <div className="stage-cut__dock">
          <Link href={WEBTOON_STAGES[current.id].href} prefetch={false} className="scene-action stage-cut__open" data-tone="fill">
            <span>{bi(`${current.ko} 열기`, `Open ${current.en}`)}</span>
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
          {items.length > 0 ? <MoreMenu label={bi("더보기", "More")} items={[...items]} className="stage-cut__more" /> : null}
        </div>
        {footnote ? <div className="stage-cut__footnote">{footnote}</div> : null}
      </div>
    </section>
  );
}
