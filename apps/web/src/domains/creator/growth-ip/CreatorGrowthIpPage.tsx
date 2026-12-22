// 작가 성장·IP 작업대 — 보호(연령 정책) → 발굴·지원 → 제작·협업 → 확장 → 준비 순서의 9단계를 탭으로 나눠
// 한 번에 한 단계만 보여 준다(세로로 9개를 쌓지 않는다). 단계 본문은 sections/*, 탭은 GrowthSectionTabs,
// 주소 해시 동기화는 growth-section-nav, 라벨은 growth-ip-labels에 있다.
import {
  BookOpen,
  Compass,
  GraduationCap,
  HardDrive,
  Headphones,
  Layers,
  Mic2,
  MonitorCheck,
  Scale,
  Share2,
  ShieldCheck,
  Square,
  UserRoundSearch,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { SharePageButton } from "@/shared/components/share-page-button";
import { Container } from "@/shared/components/section";
import { SectionArt } from "@/shared/components/section-art";
import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  choosePreferredDialogueVoice,
  createBrowserDialogueSpeechAdapter,
} from "../lettering/studio-dialogue-read-aloud";
import {
  EMPTY_CREATOR_GROWTH_IP_STATE,
  loadCreatorGrowthIpState,
  saveCreatorGrowthIpState,
  type CreatorGrowthIpState,
} from "./creator-growth-ip-model";
import { AGE_BAND_LABEL, GROWTH_SECTIONS, type GrowthSectionId } from "./growth-ip-labels";
import { bi, biLabel, GROWTH_BUTTON, type GrowthSectionProps } from "./growth-ip-shared";
import { growthPanelId, growthSectionCounts, growthTabId, useGrowthSectionHash } from "./growth-section-nav";
import { GrowthIpVisualHeroStrip } from "./GrowthIpVisualHeroStrip";
import { GrowthIpVisualJourneyBar } from "./GrowthIpVisualJourneyBar";
import { GrowthSectionTabs, GrowthStepFooter } from "./GrowthSectionTabs";
import { AgePolicySection, DiscoverySupportSection } from "./sections/GrowthCareSections";
import { EducationSection, EnvironmentSection, RightsInquirySection, SocialShareSection } from "./sections/GrowthExpansionSections";
import { AssistantSourcingSection, StoryAdaptationSection, VoiceDialogueSection } from "./sections/GrowthProductionSections";

const SECTION_ICON: Record<GrowthSectionId, LucideIcon> = {
  age: ShieldCheck,
  support: UserRoundSearch,
  assistants: UsersRound,
  story: BookOpen,
  voice: Mic2,
  rights: Scale,
  share: Share2,
  environment: MonitorCheck,
  education: GraduationCap,
};

type PageNotice = { readonly section: GrowthSectionId | "page"; readonly message: string };

function loadInitialState(): CreatorGrowthIpState {
  try {
    return loadCreatorGrowthIpState(globalThis.localStorage);
  } catch {
    return structuredClone(EMPTY_CREATOR_GROWTH_IP_STATE);
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function playGrowthGuideCue(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [440, 554.37, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function CreatorGrowthIpPage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("작가 성장·IP 확장", "Creator growth & IP"));
  const [state, setState] = useState<CreatorGrowthIpState>(loadInitialState);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [guideSpeaking, setGuideSpeaking] = useState(false);
  const [guidePulseKey, setGuidePulseKey] = useState(0);
  const speechAdapter = useMemo(() => createBrowserDialogueSpeechAdapter(), []);
  const panelsRef = useRef<HTMLDivElement>(null);

  // 본문 안 "연령 정책으로 이동" 같은 해시 링크로 단계가 바뀌면, 새 단계가 열린 뒤 패널 영역 머리로 화면을 옮긴다.
  const followHashNavigation = useCallback(() => {
    requestAnimationFrame(() => {
      panelsRef.current?.scrollIntoView?.({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    });
  }, []);
  const { active, select } = useGrowthSectionHash("age", followHashNavigation);
  /** 머리말의 바로가기처럼 탭 줄에서 떨어진 곳에서 단계를 열 때는, 열린 단계의 머리까지 화면을 옮긴다. */
  const openSection = useCallback((id: GrowthSectionId) => {
    select(id);
    followHashNavigation();
  }, [select, followHashNavigation]);
  const counts = useMemo(() => growthSectionCounts(state), [state]);

  useEffect(() => {
    try {
      saveCreatorGrowthIpState(globalThis.localStorage, state);
      setSaveError(null);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : bi("이 브라우저에 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.", "Could not save in this browser."));
    }
  }, [state]);

  useEffect(() => () => {
    speechAdapter.cancel();
  }, [speechAdapter]);

  const update = useCallback((recipe: (current: CreatorGrowthIpState) => CreatorGrowthIpState) => {
    setState(recipe);
  }, []);

  const notifyIn = (section: PageNotice["section"]) => (message: string) => setNotice({ section, message });
  const noticeIn = (section: GrowthSectionId): string | null => (notice?.section === section ? notice.message : null);
  const sectionProps = (section: GrowthSectionId): GrowthSectionProps => ({ state, update, notify: notifyIn(section), notice: noticeIn(section) });

  const speakGuide = () => {
    if (guideSpeaking) {
      speechAdapter.cancel();
      setGuideSpeaking(false);
      setNotice({ section: "page", message: bi("음성 안내를 중지했어요.", "Stopped voice guidance.") });
      return;
    }
    playGrowthGuideCue();
    setGuidePulseKey((prev) => prev + 1);
    const copy = bi(
      "이 작업대에서는 연령 정책, 신인 지원, 어시스트 소싱, 각색·음성 대사, 판권·공유, 환경·교육 9단계를 관리하며 계약·결제는 자동 실행하지 않아요.",
      "Manage all 9 steps from age policy and support to adaptation, voice, IP rights, sharing, environment and education; contracts and payments never run automatically.",
    );
    const locale = bi("ko-KR", "en-US");
    const voice = choosePreferredDialogueVoice(speechAdapter.getVoices(), { lang: locale }, locale);
    const started = speechAdapter.speak({ text: copy, rate: 1, voice, onEnd: () => setGuideSpeaking(false), onError: () => setGuideSpeaking(false) });
    setGuideSpeaking(started);
    if (!started) setNotice({ section: "page", message: bi("이 브라우저에서는 음성 안내를 사용할 수 없어요.", "Browser voice guidance is unavailable.") });
  };

  const renderSection = (id: GrowthSectionId): ReactNode => {
    switch (id) {
      case "age": return <AgePolicySection {...sectionProps("age")} />;
      case "support": return <DiscoverySupportSection {...sectionProps("support")} />;
      case "assistants": return <AssistantSourcingSection {...sectionProps("assistants")} />;
      case "story": return <StoryAdaptationSection {...sectionProps("story")} />;
      case "voice": return <VoiceDialogueSection {...sectionProps("voice")} speechAdapter={speechAdapter} />;
      case "rights": return <RightsInquirySection {...sectionProps("rights")} />;
      case "share": return <SocialShareSection state={state} update={update} notify={notifyIn("share")} notice={noticeIn("share")} />;
      case "environment": return <EnvironmentSection notify={notifyIn("environment")} notice={noticeIn("environment")} />;
      case "education": return <EducationSection {...sectionProps("education")} />;
    }
  };

  const ageLimited = state.ageBand !== "18-plus";
  const pageNotice = notice?.section === "page" ? notice.message : null;

  return (
    <Container size="wide" className="py-5 sm:py-10">
      <header className="break-keep [overflow-wrap:break-word] rounded-2xl border border-line bg-card p-4 sm:p-6">
        <div className="flex gap-6">
          <div className="min-w-0 flex-1">
        <p className="eyebrow text-accent">CREATOR GROWTH · STORY · IP</p>
        <h1 className="mt-2 max-w-4xl text-balance break-keep text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-fg sm:text-4xl lg:text-5xl">
          {bi("신인 발굴부터 연재·협업·판권 확장까지", "From creator discovery to publishing, collaboration and IP expansion")}
        </h1>
        <p className="mt-2 max-w-3xl text-pretty break-keep text-sm leading-[1.65] tracking-[-0.01em] text-fg-2 sm:text-base">
          {bi("필요한 단계만 골라 진행하세요 (연령 보호 → 발굴 → 제작 → 판권 → 환경·교육).", "Jump straight to any stage across protection, support, production, IP rights, and learning.")}
        </p>
        <div className="mt-4 flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          <button type="button" className={`${GROWTH_BUTTON} shrink-0 whitespace-nowrap`} aria-pressed={guideSpeaking} onClick={speakGuide}>
            {guideSpeaking ? <Square size={15} strokeWidth={1.5} aria-hidden /> : <Headphones size={16} strokeWidth={1.5} aria-hidden />}
            {guideSpeaking ? bi("음성 안내 중지", "Stop voice guide") : bi("음성으로 안내 듣기", "Listen to the guide")}
          </button>
          <SharePageButton
            path="/studio/growth-ip"
            text={bi("작가 성장·IP 확장 작업대", "Creator growth & IP workspace")}
            description={bi("신인작가 지원, 웹소설→웹툰 각색, 판권·교육·협업 기능", "Creator support, adaptation, rights, education and collaboration")}
            label={bi("공유", "Share")}
            className="min-h-11 shrink-0 whitespace-nowrap rounded-xl px-4 text-sm"
          />
          <Link to="/studio/ecosystem" className={`${GROWTH_BUTTON} shrink-0 whitespace-nowrap`}><Layers size={16} strokeWidth={1.5} aria-hidden />{bi("창작 생태계 보기", "Creator ecosystem")}</Link>
          <Link to="/studio/growth" className={`${GROWTH_BUTTON} shrink-0 whitespace-nowrap`}>{bi("성장 실험·퍼널", "Growth experiments")}</Link>
          <Link to="/creator/revenue" className={`${GROWTH_BUTTON} shrink-0 whitespace-nowrap`}>{bi("창작자 수익·멤버십", "Creator revenue")}</Link>
          <Link to="/studio/support" className={`${GROWTH_BUTTON} shrink-0 whitespace-nowrap`}>{bi("작가 지원 센터", "Creator support")}</Link>
        </div>
        <GrowthIpVisualJourneyBar
          activeSection={active}
          counts={counts}
          guideSpeaking={guideSpeaking}
          pulseKey={guidePulseKey}
          onSelectSection={openSection}
        />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-xs leading-[1.6] tracking-[-0.01em] text-fg-2 sm:text-sm sm:leading-6">
          <span className="inline-flex items-start gap-1.5">
            <HardDrive size={14} strokeWidth={1.5} aria-hidden className="mt-1 shrink-0 text-accent" />
            {bi("브라우저 로컬 저장 · 공개·계약·결제는 직접 승인 전 실행되지 않아요.", "Saved locally in browser · publishing, contracts and payments require explicit confirmation.")}
          </span>
          <button
            type="button"
            onClick={() => openSection("age")}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-semibold text-fg transition-colors duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Compass size={14} strokeWidth={1.5} aria-hidden className="text-accent" />
            {bi("연령대", "Age band")}: {biLabel(AGE_BAND_LABEL[state.ageBand])}
            {ageLimited ? <span className="font-medium text-fg-2">· {bi("일부 기능 제한", "some features limited")}</span> : null}
          </button>
        </div>
          </div>
          <div className="hidden w-60 shrink-0 self-center lg:block xl:w-72" aria-hidden="true">
            <SectionArt image="studio-lobby" className="aspect-[16/10] w-full rounded-2xl border border-line object-cover" />
          </div>
        </div>
      </header>

      <div className="mt-5">
        <GrowthIpVisualHeroStrip variant="growth-ip" />
      </div>

      {saveError ? (
        <p role="alert" className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm leading-6 text-fg">{saveError}</p>
      ) : null}
      <p role="status" className={pageNotice ? "mt-4 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-6 text-fg-2" : "sr-only"}>
        {pageNotice ?? ""}
      </p>

      <div>
        <h2 id="growth-ip-steps-title" className="sr-only">{bi("성장·IP 작업 단계", "Growth & IP workbench steps")}</h2>
        <GrowthSectionTabs active={active} icons={SECTION_ICON} counts={counts} onSelect={select} />

      {/*
        9개 단계를 모두 그려 두고 선택한 단계만 보여 준다(hidden). 단계를 오가도 쓰던 입력 초안이 사라지지 않는다.
        단계마다 패널이 하나씩 있어 탭 ↔ 패널 연결(aria-controls·aria-labelledby)이 정확하다.
      */}
      <div ref={panelsRef} className="scroll-mt-[calc(var(--site-header-sticky-offset,5rem)+4.5rem)] pb-12">
        {GROWTH_SECTIONS.map(({ id }) => (
          <div key={id} role="tabpanel" id={growthPanelId(id)} aria-labelledby={growthTabId(id)} hidden={active !== id}>
            {renderSection(id)}
          </div>
        ))}
        <GrowthStepFooter active={active} onSelect={select} />
      </div>
      </div>
    </Container>
  );
}
