/* [자료 안내] IR 덱의 웹 문서판이다. 발표 대표본은 IR 프레젠테이션 24씬(/ir/present)이며, 이 페이지는 발표 후 읽는 문서로 유지한다. 시장·BM·요금제 수치를 바꿀 때는 대표본과 함께 갱신한다. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";

import "./ir-interactive-moat.css";

import { useI18n } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight, Check, ChevronLeft, ChevronRight, CirclePlay, Cpu, Download,
  FileText, Handshake, Link2, Mail, Maximize, Presentation, ShieldCheck, X,
} from "lucide-react";

import { buildIrPitchSummaryCsv, downloadIrPitchCsv, parseIrPresentSceneParam } from "./ir-pitch-csv";
import { productTourChapterHref } from "./product-tour-content";
import {
  ASKS, BUSINESS_MODEL, CAPABILITIES, FLOW_STEPS, FOUNDER_CAREER, GTM_STEPS,
  IR_DECK_PDF, IR_DECK_PPTX, IR_DECK_SLIDE_COUNT, IR_DECK_UPDATED_AT,
  IR_FILM_POSTER, IR_FILM_SRC, LANDSCAPE, MARKET_DRAWING_TOOLS, MARKET_GAP,
  MARKET_LEAD, PROBLEMS, VALIDATION_GOALS, WHY_WEBTOON,
} from "./ir-pitch-data";

import Link from "@/shared/navigation/router-link";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";
import { IntroSectionHeading } from "@/domains/marketing/public/intro-primitives";
import { INTRO_PAGE } from "@/domains/marketing/public/intro-tokens";

import { IrBriefLayout, IrBriefSection } from "./IrBriefLayout";
import { IrBriefOverview } from "./IrBriefOverview";
import { resolveIrBriefSection } from "./ir-brief-navigation";
import { IrDecisionProofStage } from "./IrDecisionProofStage";
import { IrInteractiveMoatShowcase } from "./IrInteractiveMoatShowcase";
import { IrDefenseQaAccordion, IrSoloLicenseIntegrityCard, IrVerifiedSnapshotStrip } from "./IrQaAndLicenseSection";

import { WAVE_IMPLEMENTATION_MILESTONES } from "./business-plan-data";

const SCOPE = "domains.marketing.IrPitchPage";

export function IrPitchPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const activeLang: "ko" | "en" = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const location = useLocation();
  const isOverview = resolveIrBriefSection(location.search, location.hash) === "overview";
  const eyebrow = (text: string) => translateCurrentStaticSourceText(SCOPE, "en", text);

  useDocumentTitle(bi("ToonStudio IR · 웹툰 제작 OS 투자 소개", "ToonStudio IR · Investor brief for the webtoon production OS"));

  const SCENE_COUNT = 10;
  const FILM_SCENE = 1;
  const [presenting, setPresenting] = useState(false);
  const [scene, setScene] = useState(() => parseIrPresentSceneParam(location.search, SCENE_COUNT));
  const [copiedIrLink, setCopiedIrLink] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const presentTriggerRef = useRef<HTMLElement | null>(null);
  const filmRef = useRef<HTMLVideoElement>(null);

  const goTo = (next: number) => setScene(Math.min(SCENE_COUNT - 1, Math.max(0, next)));

  const copyIrBriefLink = async () => {
    try {
      await navigator.clipboard?.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopiedIrLink(true);
      window.setTimeout(() => setCopiedIrLink(false), 1800);
    } catch {
      setCopiedIrLink(false);
    }
  };

  const exportIrSummaryCsv = () => {
    const csv = buildIrPitchSummaryCsv(CAPABILITIES, BUSINESS_MODEL, VALIDATION_GOALS, activeLang === "ko");
    downloadIrPitchCsv("toonstudio-ir-summary.csv", csv);
  };

  const openPresentation = (trigger?: HTMLElement | null) => {
    presentTriggerRef.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setScene(0);
    setPresenting(true);
  };

  const closePresentation = () => {
    setPresenting(false);
    const trigger = presentTriggerRef.current;
    if (trigger && document.contains(trigger)) trigger.focus();
    requestAnimationFrame(() => {
      if (trigger && document.contains(trigger)) trigger.focus();
    });
  };

  const toggleFullscreen = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void overlayRef.current?.requestFullscreen();
    } catch {
      /* 전체화면이 막힌 환경에서는 오버레이만으로 발표를 계속한다. */
    }
  };

  useEffect(() => {
    const search = location.search || window.location.search;
    if (new URLSearchParams(search).has("present")) {
      setScene(parseIrPresentSceneParam(search, SCENE_COUNT));
      setPresenting(true);
    }
  }, [location.search]);

  useEffect(() => {
    if (!presenting) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!presentTriggerRef.current && document.activeElement instanceof HTMLElement) {
      presentTriggerRef.current = document.activeElement;
    }
    if (!overlayRef.current?.contains(document.activeElement)) {
      (closeButtonRef.current ?? overlayRef.current)?.focus();
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        const dialog = overlayRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
        if (focusables.length === 0) { event.preventDefault(); dialog.focus(); return; }
        const first = focusables[0], last = focusables[focusables.length - 1];
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (event.shiftKey && (!active || !dialog.contains(active) || active === first)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (!active || !dialog.contains(active) || active === last)) { event.preventDefault(); first.focus(); }
        return;
      }
      if (event.key === "Escape") { event.preventDefault(); closePresentation(); }
      else if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); goTo(scene + 1); }
      else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); goTo(scene - 1); }
      else if (event.key === "Home") { event.preventDefault(); goTo(0); }
      else if (event.key === "End") { event.preventDefault(); goTo(SCENE_COUNT - 1); }
      else if (event.key === "f" || event.key === "F") toggleFullscreen();
      else if (event.key === " ") {
        event.preventDefault();
        if (scene === FILM_SCENE && filmRef.current) {
          if (filmRef.current.paused) void filmRef.current.play();
          else filmRef.current.pause();
        } else goTo(scene + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [presenting, scene]);

  const sceneTitle = (index: number): string => [
    bi("표지", "Cover"),
    bi("IR 영상", "IR film"),
    bi("문제", "Problem"),
    bi("경쟁 지형", "Landscape"),
    bi("솔루션", "Solution"),
    bi("차별화", "Differentiation"),
    bi("제품 역량", "Product"),
    bi("시장", "Market"),
    bi("비즈니스 모델·검증", "Model & validation"),
    bi("예비 창업 도전자·Ask", "Aspiring founder & ask"),
  ][index] ?? "";

  const bigTitle = "text-balance font-display text-4xl font-bold leading-tight tracking-tight text-fg sm:text-5xl lg:text-6xl";
  const sceneShell = "mx-auto grid w-full max-w-6xl content-center gap-8 px-6 py-16 sm:px-10";

  const scenes = [
    (
      <div key="cover" className={sceneShell}>
        <p className="eyebrow text-accent">IR · TOONSTUDIO</p>
        <h2 className={bigTitle}>{bi("웹툰의 기획부터 연재·운영까지, 흩어진 제작 도구와 협업 과정을 브라우저 하나로 연결합니다.", "From planning through release and operations, ToonStudio connects the scattered tools and collaboration of webtoon production in one browser.")}</h2>
        <p className="text-xl font-semibold text-fg-2">{bi("지금 toonstudio.cloud에서 베타로 공개돼, 계속 고도화하고 있는 웹툰 제작 OS예요 · 김희준 · 예비 창업 도전자", "A webtoon production OS in beta at toonstudio.cloud, still being improved · Heejun Kim, aspiring founder")}</p>
      </div>
    ),
    (
      <div key="film" className={sceneShell}>
        <p className="eyebrow text-accent">IR FILM · 4:48</p>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- IR cut film; the full product tour at /product-tour provides the captioned version of this footage. */}
        <video ref={filmRef} className="aspect-video w-full rounded-2xl border border-line/70 bg-panel object-cover" src={IR_FILM_SRC} poster={IR_FILM_POSTER} controls playsInline aria-label={bi("ToonStudio IR 영상", "ToonStudio IR film")} />
        <p className="text-lg text-fg-2">{bi("제품 투어에서 실제 화면만 골라 담은 IR 컷이에요. Space를 누르면 재생·정지합니다.", "An IR cut made only of real product screens from the tour. Press Space to play or pause.")}</p>
      </div>
    ),
    (
      <div key="problem" className={sceneShell}>
        <p className="eyebrow text-accent">PROBLEM</p>
        <h2 className={bigTitle}>{bi("창작자는 작품보다 도구 사이의 빈틈에 시간을 씁니다.", "Creators spend more time between tools than on the work itself.")}</h2>
        <ul className="grid gap-3 md:grid-cols-3">
          {PROBLEMS.map((problem) => {
            const copy = bi(problem.ko, problem.en);
            return (
              <li key={problem.en.title} className="rounded-2xl border border-line/70 bg-card/65 p-5">
                <h3 className="font-display text-xl font-bold text-fg">{copy.title}</h3>
                <p className="mt-2 text-base leading-7 text-fg-2">{copy.body}</p>
              </li>
            );
          })}
        </ul>
      </div>
    ),
    (
      <div key="landscape" className={sceneShell}>
        <p className="eyebrow text-accent">LANDSCAPE</p>
        <h2 className={bigTitle}>{bi("좋은 도구들은 이미 있습니다. 다만, 나뉘어 있습니다.", "Good tools already exist — they are just split apart.")}</h2>
        <ul className="grid gap-2">
          {LANDSCAPE.map((row) => {
            const copy = bi(row.ko, row.en);
            return (
              <li key={row.en.category} className="flex flex-wrap items-baseline gap-x-4 rounded-2xl border border-line/70 bg-card/65 px-5 py-3.5">
                <span className="w-32 shrink-0 font-display text-base font-bold text-fg">{copy.category}</span>
                <span className="text-base text-fg-2">{copy.tools}</span>
              </li>
            );
          })}
        </ul>
        <p className="max-w-4xl text-lg leading-8 text-fg-2">{bi("가장 가까운 경쟁자 크레코는 완성된 결과물을 관리하는 허브, ToonStudio는 만드는 도구 자체가 들어 있는 통합 제작 OS예요.", "The closest competitor, CRECO, manages finished outputs; ToonStudio has the creation tools themselves built in.")}</p>
      </div>
    ),
    (
      <div key="flow" className={sceneShell}>
        <p className="eyebrow text-accent">SOLUTION</p>
        <h2 className={bigTitle}>{bi("작품·회차·장면을 중심으로 전 공정을 한 흐름으로.", "Every stage connects around the work, its episodes and its scenes.")}</h2>
        <ol className="flex flex-wrap items-center gap-3" aria-label={bi("제작 파이프라인", "Production pipeline")}>
          {FLOW_STEPS.map((step, index) => (
            <li key={step.en} className="inline-flex items-center gap-3">
              <span className="inline-flex min-h-14 items-center rounded-full border border-accent/40 bg-accent-soft/25 px-6 font-display text-xl font-bold text-fg">{bi(step.ko, step.en)}</span>
              {index < FLOW_STEPS.length - 1 ? <ArrowRight size={20} className="text-accent" aria-hidden="true" /> : null}
            </li>
          ))}
        </ol>
        <p className="text-lg text-fg-2">{bi("앞 단계에서 만든 게 다음 단계로 그대로 넘어갑니다.", "What you make in one stage carries straight into the next.")}</p>
      </div>
    ),
    (
      <div key="difference" className={sceneShell}>
        <p className="eyebrow text-accent">DIFFERENTIATION</p>
        <h2 className={bigTitle}>{bi("네 가지 차별화", "Four points of difference")}</h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {[
            { ko: "아직 비어 있는 자리 — 브라우저 로컬 WebGPU·Wasm64(1 GiB 3D) + 전 공정 통합", en: "A position still open — browser-local WebGPU/Wasm64 (1 GiB 3D) + full workflow" },
            { ko: "WebGPU 7밴드 KM 분광 안료(₩0 자체 IP) · 클린룸 자체 제작 엔진 8종", en: "WebGPU 7-band KM spectral pigment (KRW 0 IP) · 8 cleanroom engines" },
            { ko: "베타 인프라 월 ₩0 (Cloudflare Static·R2 + 서울 onpod) · 상용 라이선스 590 통과 (2026-11-22 실측)", en: "KRW 0/mo beta infra (Cloudflare Static/R2 + Seoul onpod) · 590 license checks passed (measured 2026-11-22)" },
            { ko: "PostgreSQL 17 스키마 0133 (2026-11-22 실측) · 크로스-LLM 배포 매니페스트 · 웹툰식 분업 내장", en: "PostgreSQL 17 schema 0133 (measured 2026-11-22) · cross-LLM deploy manifest · webtoon workflow built in" },
          ].map((item) => (
            <li key={item.en} className="rounded-2xl border border-line/70 bg-card/65 p-6 font-display text-xl font-bold leading-snug text-fg">{bi(item.ko, item.en)}</li>
          ))}
        </ul>
      </div>
    ),
    (
      <div key="product" className={sceneShell}>
        <p className="eyebrow text-accent">PRODUCT</p>
        <h2 className={bigTitle}>{bi("계획만 있는 게 아니에요. 베타지만, 실제로 돌아가고 있는 제품입니다.", "Not just a plan — a working product, currently in beta.")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {CAPABILITIES.map((capability) => {
            const copy = bi(capability.ko, capability.en);
            return (
              <li key={capability.id} className="grid overflow-hidden rounded-2xl border border-line/70 bg-card/65">
                <img src={capability.image} alt={bi(`${copy.title} 실제 제품 화면`, `${copy.title} — actual product screen`)} width={1280} height={720} loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
                <div className="grid gap-1.5 p-4">
                  <h3 className="font-display text-lg font-bold text-fg">{copy.title}</h3>
                  <p className="text-sm font-bold text-accent">{capability.stats.map((stat) => bi(stat.ko, stat.en)).join(" · ")}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    ),
    (
      <div key="market" className={sceneShell}>
        <p className="eyebrow text-accent">MARKET</p>
        <h2 className={bigTitle}>{bi("웹툰 시장, 이미 크고 더 빠르게 자라고 있어요.", "The webtoon market is already big — and growing faster.")}</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-3xl border border-line/70 bg-card/65 p-6">
            <p className="font-display text-5xl font-bold tracking-tight text-fg">{bi("2조 2,856억 원", "KRW 2.2856T")}</p>
            <p className="mt-2 font-bold text-fg">{bi("2024년 국내 웹툰 산업 매출 (문체부·콘진원 실태조사)", "Korean webtoon industry revenue, 2024 (MCST · KOCCA survey)")}</p>
          </div>
          <div className="rounded-3xl border border-line/70 bg-card/65 p-6">
            <p className="font-display text-5xl font-bold tracking-tight text-fg">{bi("약 102억 → 427억~453억 달러", "$10.2B → $42.7–45.3B")}</p>
            <p className="mt-2 font-bold text-fg">{bi("글로벌 시장 2024 → 2030 전망 · 연평균 약 27% (복수 기관 추정치)", "Global market 2024 → 2030 · about 27% CAGR (multiple research estimates)")}</p>
          </div>
        </div>
        <p className="max-w-4xl text-lg leading-8 text-fg-2">{bi("제작 표준 도구는 전부 외산이고, 국산 전문 제작 코어는 비어 있어요(구조 산정). 그 빈자리가 ToonStudio의 자리입니다.", "Every standard production tool is foreign, and the Korean professional core is empty (structural estimate). That gap is ToonStudio's position.")}</p>
      </div>
    ),
    (
      <div key="model" className={sceneShell}>
        <p className="eyebrow text-accent">BUSINESS MODEL & VALIDATION</p>
        <h2 className={bigTitle}>{bi("지망생 이상 전문 창작자에서 시작해 팀·교육·마켓으로.", "Starting with aspiring professionals, then teams, education and a marketplace.")}</h2>
        <ul className="grid gap-2 md:grid-cols-2">
          {BUSINESS_MODEL.map((model) => {
            const copy = bi(model.ko, model.en);
            return (
              <li key={copy.tier} className="rounded-2xl border border-line/70 bg-card/65 p-5">
                <h3 className="font-display text-lg font-bold text-fg">{copy.tier}</h3>
                <p className="mt-1 text-sm leading-6 text-fg-2">{copy.body}</p>
              </li>
            );
          })}
        </ul>
        <ul className="flex flex-wrap gap-x-8 gap-y-2">
          {VALIDATION_GOALS.map((goal) => (
            <li key={goal.en} className="flex items-baseline gap-3">
              <span className="font-display text-3xl font-bold text-fg">{goal.value}</span>
              <span className="font-semibold text-fg-2">{bi(goal.ko, goal.en)} <span className="rounded-full border border-accent/40 px-2 py-0.5 text-xs font-bold text-accent">{bi("목표", "Goal")}</span></span>
            </li>
          ))}
        </ul>
      </div>
    ),
    (
      <div key="ask" className={sceneShell}>
        <p className="eyebrow text-accent">ASPIRING FOUNDER & ASK</p>
        <h2 className={bigTitle}>{bi("창작자가 작품에만 집중할 수 있는 제작 기반을 만들겠습니다.", "We are building the production foundation that lets creators focus only on their work.")}</h2>
        <p className="text-xl font-semibold text-fg-2">{bi("김희준 · 예비 창업 도전자 — 배달의민족·스마일게이트·삼쩜삼·카카오·엔씨소프트를 거친 18년차 개발자예요. 설계부터 배포까지 직접 만듭니다.", "Heejun Kim · Aspiring founder — an 18-year developer who came through Baemin, Smilegate, Samjjeomsam, Kakao and NCSOFT, building everything from design to deployment himself.")}</p>
        <ul className="flex flex-wrap gap-2">
          {ASKS.map((ask) => (
            <li key={ask.en} className="rounded-full border border-line/70 bg-panel px-4 py-2.5 font-display text-base font-bold text-fg">{bi(ask.ko, ask.en)}</li>
          ))}
        </ul>
        <p className="text-lg font-semibold text-fg-2">toonstudio.cloud · blue45f@gmail.com</p>
      </div>
    ),
  ];

  const renderWaveMilestones = (heading: string) => (
    <section
      className="ir-moat-scope ir-moat-card grid gap-4"
      data-surface="site"
      data-testid="ir-wave-milestones"
      aria-label={heading}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ir-moat-pill" data-tone="current">{bi("현재 구현 · 2026-11-25 (핵심 엔진)", "Current Build · 2026-11-25 (Core Engine)")}</span>
          <span className="ir-moat-pill" data-tone="target">{bi("매출·고객 목표와 분리", "Separate from Revenue/User Targets")}</span>
        </div>
        <Link href="/compare/studio" className="ir-moat-btn inline-flex min-h-11 items-center">
          {bi("제작 도구 비교 자료", "Studio tool comparison references")}<ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <h2 className="break-keep text-base font-bold text-fg sm:text-lg">{heading}</h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {WAVE_IMPLEMENTATION_MILESTONES.map((item) => {
          const copy = bi(item.ko, item.en);
          return (
            <li key={item.id} className="ir-moat-subpanel grid content-start gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="break-keep text-sm text-fg">{copy.title}</strong>
                <span className="ir-moat-pill" data-tone="current">{copy.tag}</span>
              </div>
              <p className="break-keep text-xs leading-5 text-fg-2">{copy.detail}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <Container size="wide" className={INTRO_PAGE}>
      <IrBriefLayout onPresent={openPresentation}>
      {isOverview ? (
        <div className="mb-5 grid gap-4">
          <IrDecisionProofStage />
          <IrVerifiedSnapshotStrip surface="site" lang={activeLang} />
          {renderWaveMilestones(bi("2026-11-25 소스·예제 기록과 남은 검증", "Source examples and verification still required (2026-11-25)"))}
          <SurfaceTelemetryAudioHud
            testId="ir-pitch-telemetry-hud"
            locale={activeLang}
            title={bi("IR 핵심 역량·수익모델·검증목표 분포", "IR capabilities, business tiers & validation goals")}
            summaryBadge={bi(`${IR_DECK_SLIDE_COUNT}씬 덱 기준`, `${IR_DECK_SLIDE_COUNT}-slide deck`)}
            segments={[
              { id: "capabilities", label: bi("제품 역량", "Capabilities"), value: CAPABILITIES.length, tone: "good" },
              { id: "bm", label: bi("수익 등급", "Pricing tiers"), value: BUSINESS_MODEL.length, tone: "accent" },
              { id: "goals", label: bi("검증 목표", "Validation goals"), value: VALIDATION_GOALS.length, tone: "cool" },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="ir-pitch-copy-link" onClick={() => void copyIrBriefLink()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg">{copiedIrLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}{copiedIrLink ? bi("IR 주소 복사됨", "IR link copied") : bi("IR 주소 복사", "Copy IR link")}</button>
            <button type="button" data-testid="ir-pitch-export-csv" onClick={exportIrSummaryCsv} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"><Download size={14} aria-hidden="true" />{bi("IR 핵심지표 CSV", "Export IR metrics CSV")}</button>
          </div>
        </div>
      ) : null}
      <IrBriefOverview />

      <IrBriefSection id="problem">
        <IntroSectionHeading
          id="ir-problem-title"
          eyebrow={eyebrow("PROBLEM")}
          title={bi("창작자는 작품보다 도구 사이의 빈틈에 시간을 씁니다.", "Creators spend more time between tools than on the work itself.")}
          body={bi("결국 문제는 기능이 부족해서가 아니에요. 제작 흐름이 중간에 끊기는 게 문제입니다.", "In the end it is not about missing features. The problem is the flow breaking in the middle.")}
        />
        <ul className="mt-5 grid gap-3 md:grid-cols-3">
          {PROBLEMS.map((problem) => {
            const Icon = problem.icon;
            const copy = bi(problem.ko, problem.en);
            return (
              <li key={problem.en.title} className="relative overflow-hidden rounded-2xl border border-line bg-card p-5">
                <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[var(--spectrum-pigment-draw)] to-[var(--spectrum-pigment-character)] opacity-80" />
                <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent"><Icon size={19} aria-hidden="true" /></span>
                <h3 className="mt-3 break-keep font-display text-lg font-bold text-fg">{copy.title}</h3>
                <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">{copy.body}</p>
              </li>
            );
          })}
        </ul>
      </IrBriefSection>

      <IrBriefSection id="landscape">
        <IntroSectionHeading
          id="ir-landscape-title"
          eyebrow={eyebrow("LANDSCAPE")}
          title={bi("좋은 도구들은 이미 있습니다. 다만, 나뉘어 있습니다.", "Good tools already exist — they are just split apart.")}
        />
        <ul className="mt-5 grid gap-2">
          {LANDSCAPE.map((row) => {
            const copy = bi(row.ko, row.en);
            return (
              <li key={row.en.category} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-2xl border border-line/70 bg-card/65 px-5 py-3.5">
                <span className="w-28 shrink-0 font-display text-sm font-bold text-fg">{copy.category}</span>
                <span className="break-keep text-sm text-fg-2">{copy.tools}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 max-w-3xl break-keep text-sm leading-7 text-fg-2">
          {bi(
            "가장 가까운 경쟁자는 협업 플랫폼 크레코(CRECO)예요. 대형 제작사들이 베타로 써 보며 다져진 곳이라, 완성된 결과물의 버전·피드백·권한을 관리하는 데 강합니다. ToonStudio는 그보다 한 단계 앞을 봅니다. 드로잉·3D·콘티·AI 도구 자체가 안에 들어 있어서, 만드는 과정이 곧 관리 기록이 되는 통합 제작 OS예요.",
            "The closest competitor is CRECO, a collaboration platform hardened by beta testing with large studios — it is strong at managing versions, feedback and permissions for finished outputs. ToonStudio looks one step earlier: the drawing, 3D, storyboard and AI tools live inside, so the act of making is itself the management record.",
          )}
        </p>
        <div className="mt-4">
          <Link href="/compare/studio" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/50 bg-accent-soft px-4 py-2 text-sm font-bold text-accent transition-colors hover:border-accent">
            {bi("제작 도구 비교 자료 보기 (/compare/studio)", "View studio tool comparison references (/compare/studio)")}<ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </IrBriefSection>

      <IrBriefSection id="flow">
        <IntroSectionHeading
          id="ir-flow-title"
          eyebrow={eyebrow("SOLUTION")}
          title={bi("전 공정이 작품 하나를 중심으로 한 흐름으로 이어집니다.", "One work, one unbroken flow through every stage.")}
          body={bi("앞 단계에서 만든 게 다음 단계로 그대로 넘어갑니다. 역할마다 보는 화면은 달라도, 작품 정보는 하나로 이어져요.", "What you make in one stage carries straight into the next. Each role sees a different screen, but the work itself stays one.")}
        />
        <ol className="mt-5 flex flex-wrap items-center gap-2" aria-label={bi("제작 파이프라인", "Production pipeline")}>
          {FLOW_STEPS.map((step, index) => (
            <li key={step.en} className="inline-flex items-center gap-2">
              <span className="inline-flex min-h-11 items-center rounded-full border border-line/70 bg-card/65 px-4 font-display text-sm font-bold text-fg">
                {bi(step.ko, step.en)}
              </span>
              {index < FLOW_STEPS.length - 1 ? <ArrowRight size={15} className="text-accent" aria-hidden="true" /> : null}
            </li>
          ))}
        </ol>
      </IrBriefSection>

      <IrBriefSection id="difference">
        <IntroSectionHeading
          id="ir-difference-title"
          eyebrow={eyebrow("DIFFERENTIATION")}
          title={bi("네 가지 차별화", "Four points of difference")}
        />
        <ul className="mt-5 grid gap-3 md:grid-cols-2">
          {[
            {
              ko: { title: "아직 비어 있는 자리", body: "전문 도구는 데스크톱 앱에 있고, 협업 도구는 결과물을 관리하는 허브에 머물러 있어요. 브라우저에서 전문 드로잉부터 전 공정을 하나로 합친 자리는 아직 비어 있습니다." },
              en: { title: "A position still open", body: "Pro tools live in desktop apps, and collaboration tools stop at managing outputs. Nobody has yet put pro drawing and the whole process together in a browser." },
            },
            {
              ko: { title: "필압·질감 브러시 · WebGPU 스트로크 렌더링", body: "브러시의 필압·크기·질감을 조절하고 GPU 렌더링을 활용하는 제작 환경을 개발하고 있어요. 선택 가능한 브러시와 품질 검증 범위는 현재 제품에서 확인할 수 있습니다." },
              en: { title: "Pressure and texture brushes · WebGPU stroke rendering", body: "We are developing a production environment with adjustable brush pressure, size and texture, and GPU rendering. Check the current product for available brushes and their validation status." },
            },
            {
              ko: { title: "지망생 이상 전문 창작자부터 팀까지, 한곳에서 협업", body: "지금은 지망생 이상 전문 작가와 소규모 팀이 실제로 연재하는 흐름에 맞춰 설계하고 검증하고 있어요. 대규모 스튜디오로 넓히는 건 같은 구조를 키우는 일이라, 지원 설계와 로드맵 단계로 구분해 둡니다." },
              en: { title: "Collaboration in one place, from aspiring professionals to teams", body: "Right now we design and validate around how aspiring professionals and small teams actually publish. Growing to large studios means scaling the same structure — we keep that clearly marked as support design and roadmap." },
            },
            {
              ko: { title: "회차-공정-담당-승인, 웹툰식 분업 그대로", body: "웹툰 팀이 일하는 방식 그대로, 회차·공정·담당자·승인을 제품 구조에 넣었어요. 팀이 커져도 흐름이 흐트러지지 않습니다." },
              en: { title: "Division of labor, the webtoon way", body: "Episodes, processes, owners and approvals are built into the product, exactly the way webtoon teams already work — so the flow holds as the team grows." },
            },
          ].map((item) => {
            const copy = bi(item.ko, item.en);
            return (
              <li key={item.en.title} className="relative overflow-hidden rounded-2xl border border-line bg-card p-5">
                <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[var(--spectrum-pigment-3d)] to-[var(--spectrum-pigment-collab)] opacity-80" />
                <h3 className="break-keep font-display text-base font-bold text-fg">{copy.title}</h3>
                <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">{copy.body}</p>
              </li>
            );
          })}
        </ul>
        <div className="mt-6">
          <IrInteractiveMoatShowcase mode="spectral" surface="site" lang={activeLang} />
        </div>
      </IrBriefSection>

      <IrBriefSection id="product">
        <IntroSectionHeading
          id="ir-product-title"
          eyebrow={eyebrow("PRODUCT")}
          title={bi("계획만 있는 게 아니에요. 베타지만, 실제로 돌아가고 있는 제품입니다.", "Not just a plan — a working product, currently in beta.")}
        />
        <ul className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {CAPABILITIES.map((capability) => {
            const Icon = capability.icon;
            const copy = bi(capability.ko, capability.en);
            return (
              <li key={capability.id} className="grid overflow-hidden rounded-2xl border border-line/70 bg-card/65">
                <img src={capability.image} alt={bi(`${copy.title} 실제 제품 화면`, `${copy.title} — actual product screen`)} width={1280} height={720} loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
                <div className="grid gap-2 p-5">
                  <h3 className="flex items-center gap-2 break-keep font-display text-lg font-bold text-fg">
                    <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />{copy.title}
                  </h3>
                  <p className="break-keep text-sm leading-6 text-fg-2">{copy.body}</p>
                  <ul className="flex flex-wrap gap-1.5" aria-label={bi("핵심 수치와 기술", "Key figures and technologies")}>
                    {capability.stats.map((stat) => (
                      <li key={stat.en} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">{bi(stat.ko, stat.en)}</li>
                    ))}
                  </ul>
                  <Link href={capability.href} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-2">
                    {copy.cta}<ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  {capability.chapterStart !== null ? (
                    <Link href={productTourChapterHref(capability.chapterStart)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-fg-2 hover:text-fg">
                      <CirclePlay size={14} className="text-accent" aria-hidden="true" />{bi("투어에서 이 장면 보기", "Watch this in the tour")}
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-6">
          {renderWaveMilestones(bi("핵심 엔진 최신 구현 마일스톤 (현재 구현 · 운영 성과 별도)", "Core engine current implementation milestones (distinct from business traction)"))}
        </div>
      </IrBriefSection>

      <IrBriefSection id="market">
        <IntroSectionHeading id="ir-market-title" eyebrow={eyebrow("MARKET")} title={bi("웹툰 시장, 이미 크고 더 빠르게 자라고 있어요.", "The webtoon market is already big — and growing faster.")} />
        <div className="mt-5 grid gap-3 lg:grid-cols-2">
          <div className="rounded-3xl border border-line/70 bg-card/65 p-6 sm:p-8">
            <p className="font-display text-5xl font-bold tracking-tight text-fg">{bi("2조 2,856억 원", "KRW 2.2856T")}</p>
            <p className="mt-2 break-keep font-bold text-fg">{bi("2024년 국내 웹툰 산업 매출", "South Korean webtoon industry revenue, 2024")}</p>
          </div>
          <div className="rounded-3xl border border-line/70 bg-card/65 p-6 sm:p-8">
            <p className="font-display text-5xl font-bold tracking-tight text-fg">{bi("약 102억 달러 → 427억~453억 달러", "$10.2B → $42.7–45.3B")}</p>
            <p className="mt-2 break-keep font-bold text-fg">{bi("글로벌 웹툰 시장 2024년 → 2030년 전망 (연평균 약 27% 성장, 복수 시장조사 기관 추정치)", "Global webtoon market, 2024 → 2030 forecast (about 27% CAGR, estimates by multiple research firms)")}</p>
          </div>
        </div>
        <p className="mt-4 max-w-3xl break-keep text-sm leading-7 text-fg-2">{bi(MARKET_LEAD.ko, MARKET_LEAD.en)}</p>
        <div className="mt-4 rounded-2xl border border-line/70 bg-card/65 p-4">
          <p className="font-bold text-fg">{bi("이름난 전문 드로잉 툴의 원산지", "Origins of the best-known professional drawing tools")}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {MARKET_DRAWING_TOOLS.map((tool) => {
              const copy = bi(tool.ko, tool.en);
              return (
                <li key={copy.tool} className="inline-flex items-center gap-2 rounded-full border border-line/70 px-3 py-1.5 text-sm">
                  <span className="break-keep font-semibold text-fg">{copy.tool}</span>
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
                  <span className="break-keep text-fg-2">{copy.origin}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="mt-4 max-w-3xl break-keep text-sm leading-7 text-fg-2">{bi(MARKET_GAP.ko, MARKET_GAP.en)}</p>
        <h3 className="mt-5 font-display text-base font-bold text-fg">{bi("왜 웹툰인가", "Why webtoons")}</h3>
        <ul className="mt-2 grid gap-2">
          {WHY_WEBTOON.map((reason) => (
            <li key={reason.en} className="flex gap-2.5 break-keep text-sm leading-7 text-fg-2"><Check size={16} className="mt-1.5 shrink-0 text-accent" aria-hidden="true" /><span>{bi(reason.ko, reason.en)}</span></li>
          ))}
        </ul>
        <p className="mt-2 text-xs leading-5 text-fg-3">
          {bi("출처: 문화체육관광부·한국콘텐츠진흥원 「2025 웹툰 산업 실태조사」 · 글로벌 시장 규모는 복수 시장조사 기관 추정치 · 클립스튜디오 수치는 셀시스 공식 발표(2025년 4월)", "Sources: MCST · KOCCA, 2025 Webtoon Industry Survey · global market size estimated by multiple research firms · Clip Studio figures from Celsys' official announcement (April 2025)")}
        </p>
      </IrBriefSection>

      <IrBriefSection id="model">
        <IntroSectionHeading id="ir-model-title" eyebrow={eyebrow("BUSINESS MODEL & VALIDATION")} title={bi("지망생 이상 전문 창작자에서 시작해 팀·교육·마켓으로 넓혀 갑니다.", "Starting with aspiring professionals, then teams, education and a marketplace.")} />
        <div className="mt-5 grid gap-3 lg:grid-cols-2">
          <ul className="grid gap-3">
            {BUSINESS_MODEL.map((model) => {
              const copy = bi(model.ko, model.en);
              return (
                <li key={copy.tier} className="rounded-2xl border border-line/70 bg-card/65 p-5">
                  <h3 className="font-display text-base font-bold text-fg">{copy.tier}</h3>
                  <p className="mt-1 break-keep text-sm leading-6 text-fg-2">{copy.body}</p>
                </li>
              );
            })}
          </ul>
          <div className="rounded-2xl border border-accent/35 bg-accent-soft/25 p-5 sm:p-6">
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-fg">
              <Cpu size={17} className="text-accent" aria-hidden="true" />
              {bi("검증 로드맵 — 아래 숫자는 성과가 아니라 목표예요", "Validation roadmap — these numbers are goals, not results")}
            </h3>
            <ul className="mt-4 grid gap-4">
              {VALIDATION_GOALS.map((goal) => (
                <li key={goal.en} className="flex items-baseline gap-4">
                  <span className="font-display text-3xl font-bold tracking-tight text-fg">{goal.value}</span>
                  <span className="break-keep text-sm font-semibold text-fg-2">
                    {bi(goal.ko, goal.en)}
                    <span className="ml-2 rounded-full border border-accent/40 px-2 py-0.5 text-xs font-bold text-accent">{bi("목표", "Goal")}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 break-keep text-sm leading-6 text-fg-2">
              {bi("먼저 작은 창작팀이 실제로 연재하는 현장에서 써 보게 할 거예요. 역할마다 어디서 막히는지, 얼마면 쓸지를 코호트별로 확인할 계획입니다.", "First, small creator teams will use it in their real publishing flow. Then we check, cohort by cohort, where each role gets stuck and what they would pay.")}
            </p>
            <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-accent/25 pt-4 text-sm font-semibold text-fg-2">
              <span className="rounded-full border border-accent/40 px-2 py-0.5 text-xs font-bold text-accent">{bi("사실", "Fact")}</span>
              {bi("모두의 창업 1라운드에 선정돼, 지금 프로그램에 참여하고 있어요.", "Selected for Round 1 of the Modoo Startup program (Ministry of SMEs and Startups) and participating now.")}
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-2xl border border-line/70 bg-card/65 p-5 sm:p-6">
          <h3 className="font-display text-base font-bold text-fg">{bi("성장 전략 — 사람을 모으는 순서", "Go-to-market — the order we grow in")}</h3>
          <ol className="mt-4 grid gap-4 md:grid-cols-3">
            {GTM_STEPS.map((step, index) => {
              const copy = bi(step.ko, step.en);
              return (
                <li key={copy.title} className="flex gap-3">
                  <span className="font-display text-2xl font-bold tracking-tight text-accent">{index + 1}</span>
                  <span>
                    <span className="block break-keep text-sm font-bold text-fg">{copy.title}</span>
                    <span className="mt-1 block break-keep text-sm leading-6 text-fg-2">{copy.body}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 break-keep border-t border-line/60 pt-4 text-sm leading-6 text-fg-2">
            {bi("기본 제작·협업 기능은 무료로 시작하고, AI는 제공된 크레딧 범위에서 사용합니다. 요금은 사업계획서 기준입니다. 개인 월 9,900원(20GB), 팀 5석 월 29,000원(80GB)·15석 월 79,000원(250GB), 제작사는 2년차부터 월 990,000원이며, 부가세는 별도이고 과금은 2027년 6월부터입니다.", "Basic creation and collaboration start free, and AI runs within the provided credits. Pricing follows the business plan: individual KRW 9,900 a month (20 GB), team 5 seats KRW 29,000 a month (80 GB) and 15 seats KRW 79,000 a month (250 GB), studio KRW 990,000 a month from year 2, VAT excluded, billing from June 2027.")}
          </p>
          <p className="mt-4 break-keep border-t border-line/60 pt-4 text-sm leading-6 text-fg-2">
            <span className="font-bold text-fg">{bi("장기 비전 — 웹툰 포털로 진화", "Long-term vision — evolving into a webtoon portal")}</span>
            <br />
            {bi("멀리 보면 제작 도구를 넘어 웹툰 포털로 진화하는 그림을 그리고 있어요. 네이버·카카오·리디 같은 기존 사업자와의 업무협의를 추진해, 포털과 통합 랭킹, 자체 연재 플랫폼, 교육 정보와 커뮤니티를 한곳에 모으는 계획입니다. 다만 지금 단계의 집중은 제작과 협업 도구 자체에 있어요 — 제휴는 성사된 일이 아니라 추진 계획 단계입니다.", "Further out, we picture ToonStudio growing past a production tool into a webtoon portal: pursuing business talks with established players such as Naver, Kakao and Ridi to bring a portal, unified rankings, our own serialisation platform, education content and community together in one place. For now, though, the focus stays on the production and collaboration tool itself — partnerships are a plan to pursue, not a done deal.")}
          </p>
        </div>
        <div className="mt-5">
          <IrInteractiveMoatShowcase mode="economics" surface="site" lang={activeLang} />
        </div>
      </IrBriefSection>

      <IrBriefSection id="founder">
        <IntroSectionHeading id="ir-founder-title" eyebrow={eyebrow("ASPIRING FOUNDER & ASK")} title={bi("직접 만드는 예비 창업 도전자라, 검증이 빠릅니다.", "The aspiring founder builds it himself — so validation moves fast.")} />
        <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_1.2fr]">
          <div className="rounded-2xl border border-line/70 bg-card/65 p-5 sm:p-6">
            <p className="font-display text-xl font-bold text-fg">{bi("김희준 · 예비 창업 도전자", "Heejun Kim · Aspiring founder")}</p>
            <p className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full border border-accent/40 px-2.5 py-1 text-xs font-bold text-accent">{bi("모두의 창업 1라운드 선정", "Modoo Startup · Round 1 selected")}</span>
            </p>
            <p className="mt-2 break-keep text-sm leading-6 text-fg-2">
              {bi("18년차 개발자예요. 제품 설계부터 프론트엔드, 인프라, AI 연결, 테스트 자동화까지 혼자 다 만들고, 프로토타입을 지금의 베타 서비스까지 키워 왔어요. 채용 예정 역할은 영업·마케팅, 고객지원, 엔지니어, 도메인 리드이며, 이름과 시기는 미확정입니다.", "A developer of 18 years. He builds everything himself — product design, front-end, infrastructure, AI wiring, test automation — and has grown the prototype into today's beta service. Planned hires are sales & marketing, customer support, engineering and a domain lead; names and timing are undecided.")}
            </p>
            <ul className="mt-4 grid gap-2.5 border-t border-line/60 pt-4">
              {FOUNDER_CAREER.map((career) => (
                <li key={career.en} className="break-keep text-sm leading-6 text-fg-2">{bi(career.ko, career.en)}</li>
              ))}
            </ul>
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-fg-2">
              <span>toonstudio.cloud</span>
              <a href="mailto:blue45f@gmail.com" className="inline-flex min-h-11 items-center gap-1.5 text-accent hover:text-accent-2">
                <Mail size={14} aria-hidden="true" />blue45f@gmail.com
              </a>
            </p>
          </div>
          <div className="rounded-2xl border border-line/70 bg-card/65 p-5 sm:p-6">
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-fg">
              <Handshake size={17} className="text-accent" aria-hidden="true" />
              {bi("지금 이런 연결을 찾고 있어요", "What we are looking for now")}
            </h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {ASKS.map((ask) => (
                <li key={ask.en} className="rounded-full border border-line/70 bg-panel px-3.5 py-2 text-sm font-bold text-fg">{bi(ask.ko, ask.en)}</li>
              ))}
            </ul>
            <p className="mt-4 break-keep font-display text-lg font-bold leading-snug text-fg">
              {bi("창작자가 작품에만 집중할 수 있는 제작 기반을 만들겠습니다.", "We are building the production foundation that lets creators focus only on their work.")}
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-4">
          <IrSoloLicenseIntegrityCard surface="site" lang={activeLang} />
          <div className="rounded-2xl border border-line/70 bg-card/65 p-5" data-testid="ir-security-governance-update">
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-fg">
              <ShieldCheck size={16} className="shrink-0 text-accent" aria-hidden="true" />
              {bi("2026-11-25 보안·공급망 정비 기록 (최종 검증 필요)", "2026-11-25 Security source changes (final verification pending)")}
            </p>
            <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">
              {bi("워크플로 권한·의존성 고정·SECURITY.md·rustix 관련 소스 정비 기록입니다. 취약점 수·권한 적용 범위는 최종 SHA에서 다시 확인해야 합니다. 운영 보안 감사 완료를 뜻하지 않습니다.", "Source changes cover workflow permissions, dependency pinning, SECURITY.md and rustix patches. Vulnerability counts and permission coverage require verification on the final SHA; a production security audit is not established.")}
            </p>
          </div>
        </div>
      </IrBriefSection>

      <IrBriefSection id="downloads">
        <IntroSectionHeading id="ir-downloads-title" eyebrow={eyebrow("DOWNLOADS")} title={bi("최신 발표 검토본 내려받기", "Download the current presentation for review")} />
        <p className="mt-3 break-keep text-sm leading-6 text-fg-2">{bi(`${IR_DECK_UPDATED_AT} 검토본입니다. 웹 발표의 ${IR_DECK_SLIDE_COUNT}개 주제에 확인된 일정·가격 조건·기능 안내를 반영했습니다.`, `Review edition dated ${IR_DECK_UPDATED_AT}. It covers the web presentation’s ${IR_DECK_SLIDE_COUNT} topics with verified schedules, pricing qualifications and feature descriptions.`)} <Link href="/ir/present" className="inline-flex min-h-11 items-center font-bold text-accent underline">{bi("최신 웹 발표 보기", "View the current web presentation")}</Link></p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <a href={IR_DECK_PPTX} download className="group rounded-2xl border border-line/70 bg-card/65 p-5 transition-colors hover:border-accent/50 sm:p-6">
            <p className="flex items-center gap-2 font-display text-base font-bold text-fg">
              <Presentation size={17} className="text-accent" aria-hidden="true" />
              {bi("IR 검토본 · PPTX", "IR review edition · PPTX")}
            </p>
            <p className="mt-2 break-keep text-sm leading-6 text-fg-2">
              {bi(`${IR_DECK_UPDATED_AT} 기준 ${IR_DECK_SLIDE_COUNT}장 발표자료입니다. 문구와 도형을 편집할 수 있어요.`, `${IR_DECK_SLIDE_COUNT} editable slides dated ${IR_DECK_UPDATED_AT}, including editable text and shapes.`)}
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-accent group-hover:text-accent-2">
              <Download size={14} aria-hidden="true" />{bi("PPTX 내려받기", "Download the PPTX")}
            </p>
          </a>
          <a href={IR_DECK_PDF} download className="group rounded-2xl border border-line/70 bg-card/65 p-5 transition-colors hover:border-accent/50 sm:p-6">
            <p className="flex items-center gap-2 font-display text-base font-bold text-fg">
              <FileText size={17} className="text-accent" aria-hidden="true" />
              {bi("IR 검토본 · PDF", "IR review edition · PDF")}
            </p>
            <p className="mt-2 break-keep text-sm leading-6 text-fg-2">
              {bi(`${IR_DECK_UPDATED_AT} 기준 ${IR_DECK_SLIDE_COUNT}쪽 열람용 발표자료입니다.`, `${IR_DECK_SLIDE_COUNT} pages for review, dated ${IR_DECK_UPDATED_AT}.`)}
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-accent group-hover:text-accent-2">
              <Download size={14} aria-hidden="true" />{bi("PDF 내려받기", "Download the PDF")}
            </p>
          </a>
        </div>
        <div className="mt-5">
          <IrDefenseQaAccordion surface="site" lang={activeLang} />
        </div>
      </IrBriefSection>

      {presenting
        ? createPortal(
            <div ref={overlayRef} tabIndex={-1} style={{ zIndex: 1000 }} className="fixed inset-0 z-50 flex flex-col bg-canvas" role="dialog" aria-modal="true" aria-label={bi("IR 발표 모드", "IR presentation mode")}>
              <div className="flex items-center justify-between gap-3 px-5 py-3 sm:px-8">
                <p className="text-sm font-bold text-fg-2">
                  {sceneTitle(scene)} <span className="text-fg-3">· {scene + 1} / {SCENE_COUNT}</span>
                </p>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={toggleFullscreen} aria-label={bi("전체화면 전환", "Toggle full screen")} className="grid size-11 min-h-11 min-w-11 place-items-center rounded-xl border border-line/70 text-fg-2 transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                    <Maximize size={17} aria-hidden="true" />
                  </button>
                  <button ref={closeButtonRef} type="button" onClick={closePresentation} aria-label={bi("발표 모드 종료", "Exit presentation mode")} className="grid size-11 min-h-11 min-w-11 place-items-center rounded-xl border border-line/70 text-fg-2 transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                    <X size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="h-1 shrink-0 bg-line/50" aria-hidden="true">
                <div className="h-full w-full origin-left bg-accent transition-transform duration-200 motion-reduce:transition-none" style={{ transform: `scaleX(${(scene + 1) / SCENE_COUNT})` }} />
              </div>
              <div className="relative flex-1 overflow-y-auto">
                {scenes[scene]}
                <button type="button" onClick={() => goTo(scene - 1)} disabled={scene === 0} aria-label={bi("이전 씬", "Previous scene")} className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-line/70 bg-card/70 text-fg-2 transition-opacity hover:text-fg disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => goTo(scene + 1)} disabled={scene === SCENE_COUNT - 1} aria-label={bi("다음 씬", "Next scene")} className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-line/70 bg-card/70 text-fg-2 transition-opacity hover:text-fg disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </div>
              <p className="shrink-0 px-5 py-3 text-center text-xs text-fg-3 sm:px-8">
                {bi("←/→ 씬 이동 · Space 재생·정지/다음 · F 전체화면 · Esc 종료", "←/→ scenes · Space play-pause/next · F full screen · Esc exit")}
              </p>
            </div>,
            document.body,
          )
        : null}
      </IrBriefLayout>
    </Container>
  );
}
