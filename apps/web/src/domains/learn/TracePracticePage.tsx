import { ChevronDown, Download, Eye, FlaskConical, FlipHorizontal2, ImagePlus, Layers3, PenTool, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { MotionReveal } from "@/shared/motion-assets";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { LearnSceneHead } from "./LearnSceneHead";
import "./learn-filter-row.css";
import {
  buildTracePracticeGuideCsv,
  downloadTracePracticeCsv,
  parseTraceFocusParam,
  parseTraceGuideCheckParam,
  type TraceFocusId,
  type TraceGuideCheckId,
} from "./trace-practice-csv";
import { TraceDirectionVisualStrip } from "./TraceDirectionVisualStrip";

const PRACTICE_FOCUS = [
  { id: "gesture", ko: "30초 동세 연습", en: "30-second gesture practice", tipKo: "짧게 연습할 때는 세부 묘사보다 큰 동작을 그려 보세요. 시간은 별도 타이머로 확인하세요.", tipEn: "Focus on the overall gesture rather than details. Use a separate timer to track the time." },
  { id: "anatomy", ko: "2분 형태 연습", en: "2-minute form practice", tipKo: "몸통과 팔다리의 방향을 먼저 잡고 형태를 더해 보세요. 시간은 별도 타이머로 확인하세요.", tipEn: "Start with the direction of the torso and limbs, then add form. Use a separate timer to track the time." },
  { id: "perspective", ko: "투시 확인", en: "Check perspective", tipKo: "참고 이미지의 수평선과 소실 방향을 살펴보고 직접 선을 그어 비교하세요.", tipEn: "Look for the horizon and vanishing directions, then draw your own lines to compare." },
  { id: "clean-lines", ko: "선 정리", en: "Refine your lines", tipKo: "큰 형태부터 선을 정리하고 가이드를 숨겨 내 선만으로도 형태가 읽히는지 확인하세요.", tipEn: "Refine the larger shapes first, then hide the guide to check whether your own lines read clearly." },
] as const;

const GUIDE_CHECKS = [
  { id: "light", ko: "옅은 가이드", en: "Faint guide", tipKo: "Studio에서 불투명도를 낮춰 내 선이 잘 보이도록 조절하세요.", tipEn: "Lower the guide opacity in Studio so your own lines remain visible." },
  { id: "balanced", ko: "반투명 가이드", en: "Translucent guide", tipKo: "Studio에서 가이드와 내 선을 함께 보기 편한 불투명도를 직접 고르세요.", tipEn: "Choose an opacity in Studio that lets you compare the guide and your own lines." },
  { id: "contrast", ko: "흑백·반전 비교", en: "Grayscale and flip comparison", tipKo: "Studio의 흑백·반전 도구로 형태를 확인하고 원래 보기로 돌아와 비교하세요.", tipEn: "Use Studio's grayscale and flip tools to check the forms, then return to the original view to compare." },
] as const;

const STEPS: readonly {
  readonly icon: typeof ImagePlus;
  /** `/brand/ink-tide` 아래 그림 이름. */
  readonly art: string;
  readonly title: string;
  readonly titleEn: string;
  readonly body: string;
  readonly bodyEn: string;
}[] = [
  {
    icon: ImagePlus,
    art: "objects/glasses",
    title: "레퍼런스를 선택해 가이드 시작",
    titleEn: "Pick a reference to start",
    body: "Studio 레퍼런스에서 이미지를 선택하고 ‘이 이미지로 따라 그리기’를 누르세요. 선택한 이미지는 참고용 가이드로 표시되며 내보내는 결과에는 포함되지 않아요.",
    bodyEn: "Choose an image in Studio references and select ‘Trace this image’. The image is displayed as a reference guide and is excluded from exports.",
  },
  {
    icon: Eye,
    art: "tools/layers",
    title: "겹쳐 보고 선을 익히기",
    titleEn: "Overlay it and learn the lines",
    body: "겹쳐 보기와 옆에 보기를 전환하고 불투명도·흑백·반전을 조절하세요. 잠긴 가이드는 펜 입력을 받지 않아 그대로 그릴 수 있어요.",
    bodyEn: "Switch between overlay and side-by-side views, and adjust opacity, grayscale, and flipping. A locked guide does not receive pen input, so you can draw over it.",
  },
  {
    icon: Layers3,
    art: "tools/line",
    title: "내 원고에서 직접 그리기",
    titleEn: "Draw on your own page",
    body: "실제 획은 현재 원고의 일반 드로잉 도구로 기록돼요. 참고판을 숨기거나 닫아도 원고 획은 그대로 유지돼요.",
    bodyEn: "Your strokes are recorded on the current manuscript using the normal drawing tools. Hiding or closing the reference keeps your manuscript strokes intact.",
  },
] as const;

const THUMB_OUTLINE_CLASS =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";

export function TracePracticePage() {
  const t = useBilingual("domains.learn.TracePracticePage");
  const locale: "ko" | "en" = useI18n((state) => state.lang.toLowerCase().startsWith("ko")) ? "ko" : "en";
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);
  const traceHeroBase = resolveAtelierUltraHeroLocale("trace-practice-sheet", locale);
  const traceHero = {
    ...traceHeroBase,
    chips: traceHeroBase.chips.map((chip, idx) =>
      idx === 2 && locale === "ko" ? { ...chip, value: "원본 이용권 점검" } : chip,
    ),
  };
  const [searchParams, setSearchParams] = useSearchParams();
  const [focusId, setFocusId] = useState<TraceFocusId>(() =>
    parseTraceFocusParam(searchParams.get("focus")),
  );
  const [guideId, setGuideId] = useState<TraceGuideCheckId>(() =>
    parseTraceGuideCheckParam(searchParams.get("guide")),
  );
  useDocumentTitle(t("따라 그리기 연습", "Trace practice"));

  const practiceFocus = PRACTICE_FOCUS.find((item) => item.id === focusId) ?? PRACTICE_FOCUS[0];
  const guideCheck = GUIDE_CHECKS.find((item) => item.id === guideId) ?? GUIDE_CHECKS[1];

  const selectFocus = (nextFocus: TraceFocusId) => {
    setFocusId(nextFocus);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextFocus === "gesture") next.delete("focus");
        else next.set("focus", nextFocus);
        return next;
      },
      { replace: true },
    );
  };

  const selectGuide = (nextGuide: TraceGuideCheckId) => {
    setGuideId(nextGuide);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextGuide === "balanced") next.delete("guide");
        else next.set("guide", nextGuide);
        return next;
      },
      { replace: true },
    );
  };

  const handleExportTraceCsv = () => {
    const csv = buildTracePracticeGuideCsv(PRACTICE_FOCUS, GUIDE_CHECKS, focusId, guideId);
    downloadTracePracticeCsv("toonstudio-trace-practice-guide.csv", csv);
  };

  return <div
    data-testid="trace-practice-root"
    data-ui-experience={experienceLevel}
    className="learn-page pb-10 [word-break:keep-all]"
  >
    <LearnSceneHead
      scene="trace"
      title={t("따라 그리기", "Trace practice")}
      action={{ label: t("따라 그리기", "Start tracing"), icon: PenTool, to: "/studio/canvas?practice=trace" }}
      showProgress
      more={[
        { id: "trace-recipes", label: t("다른 실습 보기", "Other practice"), icon: FlaskConical, to: "/learn/recipes" },
        { id: "trace-csv", label: t("따라 그리기 가이드 CSV", "Export trace guide CSV"), icon: Download, onSelect: handleExportTraceCsv },
      ]}
    />
    <MotionReveal className="mt-6">
      <section aria-label={t("따라 그리기 흐름 요약", "How tracing works")}>
        <ol className="learn-trace-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <img
                src={`/brand/ink-tide/${step.art}.webp`}
                alt=""
                width={480}
                height={480}
                loading="lazy"
                decoding="async"
                className={THUMB_OUTLINE_CLASS}
              />
              <span><span className="text-accent tabular-nums">{index + 1}</span> {t(step.title, step.titleEn)}</span>
            </li>
          ))}
        </ol>
      </section>
    </MotionReveal>
    <SiteDisclosure className="mt-6" title={t("연습 방법과 도구", "Practice methods and tools")} badge={<span className="text-sm text-fg-2 tabular-nums">{PRACTICE_FOCUS.length + GUIDE_CHECKS.length}</span>}>
      <section className="mt-4" aria-label={t("연습 방법 참고", "Practice suggestions")}>
        <p className="text-sm leading-7 text-fg-2">
          {t("아래 선택은 참고 설명만 바꿔요. Studio 설정은 자동으로 바뀌지 않으며, 타이머도 실행되지 않아요.", "These choices only change the suggestions below. They do not change Studio settings or start a timer.")}
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t("연습 목표 참고", "Suggested practice focus")}>
          {PRACTICE_FOCUS.map((item) => <button
            key={item.id} type="button" aria-pressed={practiceFocus.id === item.id}
            onClick={() => selectFocus(item.id)}
            className={`inline-flex min-h-11 items-center rounded-full border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${practiceFocus.id === item.id ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-accent/50"}`}
          >{t(item.ko, item.en)}</button>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t("가이드 보기 참고", "Suggested guide checks")}>
          {GUIDE_CHECKS.map((item) => <button
            key={item.id} type="button" aria-pressed={guideCheck.id === item.id}
            onClick={() => selectGuide(item.id)}
            className={`inline-flex min-h-11 items-center rounded-full border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${guideCheck.id === item.id ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-accent/50"}`}
          >{t(item.ko, item.en)}</button>)}
        </div>
        <div role="status" className="mt-4 rounded-xl bg-card p-4 text-sm leading-7 text-fg-2">
          <p>{t(practiceFocus.tipKo, practiceFocus.tipEn)}</p>
          <p className="mt-2">{t(guideCheck.tipKo, guideCheck.tipEn)}</p>
        </div>
      </section>
      <MotionReveal className="mt-6">
        <section className="grid gap-3 lg:grid-cols-3" aria-label={t("따라 그리기 흐름", "Tracing steps")}>
          {STEPS.map(({ icon: Icon, title, titleEn, body, bodyEn }, index) => <article key={title} className="rounded-2xl bg-card p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent"><Icon size={19} aria-hidden="true" /></span>
            </div>
            <p className="mt-4 text-xs font-bold tracking-wide text-fg-3 tabular-nums">STEP {index + 1}</p>
            <h2 className="mt-2 text-lg font-bold text-fg">{t(title, titleEn)}</h2>
            <p className="mt-2 text-sm leading-7 text-fg-2">{t(body, bodyEn)}</p>
          </article>)}
        </section>
      </MotionReveal>
      <section className="mt-6 border-t border-line/70 pt-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><FlipHorizontal2 size={18} className="text-accent" />{t("연습 도구", "Practice tools")}</h2>
          <ul className="mt-3 space-y-2 text-sm leading-7 text-fg-2">
            <li>{t("겹쳐 보기와 레퍼런스 창 보기 전환", "Switch between overlay and reference window")}</li>
            <li>{t("불투명도·흑백·좌우/상하 반전과 배치 잠금", "Opacity, grayscale, flip and position lock")}</li>
            <li>{t("원본 숨기기·비교·다시 연습·완료 상태", "Hide or compare the original, retry, mark as done")}</li>
            <li>{t("가이드는 결과 이미지·썸네일·타임랩스에서 제외", "Guides stay out of exports, thumbnails and timelapses")}</li>
          </ul>
        </div>
      </section>
    </SiteDisclosure>
    <SiteDisclosure className="mt-3" icon={ShieldCheck} title={t("공개 전 확인", "Before you publish")}>
      <div className="space-y-3 text-sm leading-7 text-fg-2">
        <p>{t("공개 전 원본 이용권을 확인하세요(이 실습은 참고 이미지를 자동 게시하거나 학습 데이터로 전송하지 않아요).", "Check your rights to the original before you publish (this practice never posts reference images or sends them as training data).")}</p>
        <p>
          {t(
            "화면 공유 중이라면 개인 사진이나 비공개 참고자료가 보이지 않는지 먼저 확인하세요. 브라우저가 운영체제 전체 화면 공유의 내용을 자동으로 숨겨준다고 가정하지 않아요.",
            "If you are sharing your screen, first make sure no personal photos or private references are visible. Do not count on the browser to hide them when you share the whole screen.",
          )}
        </p>
      </div>
    </SiteDisclosure>
    <details
      data-testid="trace-practice-telemetry-disclosure"
      className="group/trace-telemetry mt-4 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
      open={telemetryOpen}
      onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span>{t("따라 그리기 실습 구성 · 오디오 요약", "Trace practice breakdown & audio summary")}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/trace-telemetry:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="border-t border-line/70 pb-3 pt-2" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
        <SurfaceTelemetryAudioHud
          testId="trace-practice-telemetry-hud"
          audioButtonTestId="trace-practice-audio-btn"
          active={telemetryOpen}
          locale={locale}
          title={t("따라 그리기 실습 단계·모드 구성", "Trace practice steps & guide modes")}
          summaryBadge={t(practiceFocus.ko, practiceFocus.en)}
          segments={[
            { id: "steps", label: t("핵심 단계", "Core steps"), value: STEPS.length, tone: "good" },
            { id: "focus", label: t("연습 목표", "Focus presets"), value: PRACTICE_FOCUS.length, tone: "accent" },
            { id: "guides", label: t("가이드 보기", "Guide modes"), value: GUIDE_CHECKS.length, tone: "cool" },
          ]}
        />
      </div>
    </details>
    <div className="mt-5">
      <AtelierPageVisualHero
        {...traceHero}
        testId="trace-practice-visual-hero"
        actions={
          <AtelierDockedMediaDeck
            ko={locale !== "en"}
            heroPreview={{ src: traceHero.imageSrc, alt: traceHero.imageAlt }}
            reel={FLOW_ATELIER_SHOWCASE_REELS_10[8]}
            visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[7]}
            testIdPrefix="trace-media"
          />
        }
      />
    </div>
    <PageExtra>
      <p className="text-sm leading-7 text-fg-2 [word-break:keep-all]">
        {t("연습을 시작해 참고 이미지를 고른 뒤 ‘이 이미지로 따라 그리기’를 누르세요. 이미지를 가이드로 보며 내 원고에 직접 그릴 수 있어요.", "Start practicing, choose a reference image, then select ‘Trace this image’. Draw on your own manuscript while using the image as a guide.")}
      </p>
      <TraceDirectionVisualStrip variant="trace" />
    </PageExtra>
  </div>;
}
