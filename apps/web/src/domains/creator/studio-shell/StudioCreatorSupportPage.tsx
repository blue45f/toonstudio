import { ArrowLeft, ArrowRight, Check, Copy, Download, FilePlus2, GraduationCap, LifeBuoy, MessageCircle, PlayCircle, Sprout, Trash2 } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { Container } from "@/shared/components/section";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { copyText } from "@/shared/lib/copy-text";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { WorkbenchSheet } from "./WorkbenchSheet";
import { SupportRoutingVisualMap } from "./SupportRoutingVisualMap";

export type SupportCategory =
  | "story"
  | "production"
  | "staffing"
  | "rights"
  | "localization"
  | "environment";

const SUPPORT_CATEGORIES: readonly SupportCategory[] = [
  "story",
  "production",
  "staffing",
  "rights",
  "localization",
  "environment",
];

function isSupportCategory(value: string | null | undefined): value is SupportCategory {
  return Boolean(value && (SUPPORT_CATEGORIES as readonly string[]).includes(value));
}

const REQUEST_KEY = "toonstudio:creator-support-request:v1";

const StudioAiSupportCenterChat = lazyRetry(
  () => import("../support-chat-ai/StudioAiSupportCenterChat"),
  "StudioAiSupportCenterChat",
);

export function StudioCreatorSupportPage() {
  const bt = useBilingual("StudioCreatorSupportPage");
  useDocumentTitle(bt("작가 지원 센터", "Creator support"));
  const location = useLocation();
  const [category, setCategory] = useState<SupportCategory>(() => {
    const fromUrl = new URLSearchParams(location.search).get("category");
    return isSupportCategory(fromUrl) ? fromUrl : "story";
  });
  const [summary, setSummary] = useState("");
  const [contact, setContact] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [markdownCopied, setMarkdownCopied] = useState(false);
  const [markdownCopyFailed, setMarkdownCopyFailed] = useState(false);
  const [sheet, setSheet] = useState<"brief" | "video" | null>(null);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const queryCat = new URLSearchParams(location.search).get("category");
    if (isSupportCategory(queryCat)) {
      setCategory(queryCat);
      setSheet("brief");
    }
  }, [location.search]);

  useEffect(() => {
    const reveal = () => {
      const hash = window.location.hash || location.hash;
      if (hash === "#support-request") setSheet("brief");
      else if (hash === "#product-tour") setSheet("video");
    };
    reveal(); window.addEventListener("hashchange", reveal); return () => window.removeEventListener("hashchange", reveal);
  }, [location.hash]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(REQUEST_KEY);
      if (!raw) return;
      const value = JSON.parse(raw) as { category?: SupportCategory; summary?: string; contact?: string };
      const queryCat = new URLSearchParams(window.location.search).get("category");
      if (!isSupportCategory(queryCat) && isSupportCategory(value.category)) {
        setCategory(value.category);
      }
      setSummary(String(value.summary ?? "").slice(0, 6000));
      setContact(String(value.contact ?? "").slice(0, 500));
    } catch { /* optional draft */ }
  }, []);

  const clearSaveStatus = () => {
    setSaved(false);
    setSaveFailed(false);
    setMarkdownCopied(false);
    setMarkdownCopyFailed(false);
  };

  const categoryTemplates: Record<SupportCategory, string> = {
    story: bt(
      "[작품 장르·로그라인]\n- 현재 회차/분량:\n- 막힌 전개 또는 캐릭터 갈등:\n- 필요한 피드백 범위:",
      "[Genre & Logline]\n- Current episode/volume:\n- Narrative bottleneck:\n- Feedback scope needed:",
    ),
    production: bt(
      "[제작 공정·마감 일정]\n- 주간 마감 요일/컷 수:\n- 병목 단계(선화·채색·배경·식자):\n- 희망 자동화/협업 방식:",
      "[Production Schedule]\n- Weekly deadline & cut count:\n- Bottleneck stage:\n- Desired workflow setup:",
    ),
    staffing: bt(
      "[어시스트·인력 소싱 조건]\n- 모집 역할(선화·채색·3D배경·후보정):\n- 회차당 예산/일정:\n- 레퍼런스 스타일:",
      "[Staffing Requirements]\n- Target role (line/color/3D/post):\n- Budget & timeline per episode:\n- Style reference:",
    ),
    rights: bt(
      "[판권·2차 사업화 준비]\n- 원저작/공동저작 지분 현황:\n- 희망 사업권(영상·출판·게임·굿즈):\n- 검토 필요 조항:",
      "[Rights & Adaptation Prep]\n- Ownership & co-author split:\n- Target media rights:\n- Clauses needing review:",
    ),
    localization: bt(
      "[번역·글로벌 현지화]\n- 목표 언어권/플랫폼:\n- 말풍선·효과음(SFX) 식자 범위:\n- 고유명사 용어집 유무:",
      "[Localization Scope]\n- Target languages & platforms:\n- Balloon & SFX lettering scope:\n- Glossary availability:",
    ),
    environment: bt(
      "[기기·브라우저 환경]\n- OS / 기기 / 브라우저 버전:\n- 증상(펜 압력·화면 표시·기기 저장 등):\n- 재현 단계:",
      "[Device & Browser Setup]\n- OS / Device / Browser:\n- Symptom (pen pressure, graphics, local storage):\n- Steps to reproduce:",
    ),
  };

  const insertCategoryTemplate = () => {
    const snippet = categoryTemplates[category];
    setSummary((prev) => {
      const trimmed = prev.trim();
      const next = trimmed ? `${trimmed}\n\n${snippet}` : snippet;
      return next.slice(0, 6000);
    });
    clearSaveStatus();
  };

  const copyMarkdownBrief = async () => {
    if (!summary.trim()) return;
    const lines = [
      `# ${bt("툰스튜디오 지원 요청 브리프", "ToonStudio Support Request Brief")}`,
      `- ${bt("유형", "Category")}: ${category}`,
      ...(contact.trim() ? [`- ${bt("연락 방법", "Contact")}: ${contact.trim()}`] : []),
      "",
      summary.trim(),
    ];
    const copied = await copyText(lines.join("\n"));
    setMarkdownCopied(copied);
    setMarkdownCopyFailed(!copied);
    if (copied) window.setTimeout(() => setMarkdownCopied(false), 1800);
  };

  const clearStoredDraft = () => {
    try {
      window.localStorage.removeItem(REQUEST_KEY);
    } catch {
      // storage blocked
    }
    setSummary("");
    setContact("");
    clearSaveStatus();
  };

  const saveRequest = () => {
    const payload = { version: 1, category, summary: summary.trim(), contact: contact.trim(), createdAt: new Date().toISOString() };
    let persisted = false;
    try {
      window.localStorage.setItem(REQUEST_KEY, JSON.stringify(payload));
      persisted = true;
    } catch { /* Keep the user-initiated export available when browser storage is blocked. */ }
    setSaved(persisted);
    setSaveFailed(!persisted);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "creator-support-request.json";
    anchor.click();
    URL.revokeObjectURL(href);
  };

  const speakIntro = () => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(bt(
      "작가 지원 센터예요. 스토리 기획, 제작 운영, 어시스트 인력, 판권, 현지화, 사용 환경 지원 경로를 한 곳에서 확인할 수 있어요.",
      "This is the creator support center. Find support paths for story development, production, staffing, rights, localization and environment setup.",
    ));
    utterance.lang = document.documentElement.lang?.startsWith("en") ? "en-US" : "ko-KR";
    window.speechSynthesis.speak(utterance);
  };

  const next: Record<SupportCategory, { readonly to: string; readonly label: string }> = {
    story: { to: "/studio", label: bt("작품 열기", "Open projects") },
    production: { to: "/settings/ai?source=studio", label: bt("AI 설정", "AI settings") },
    staffing: { to: "/studio", label: bt("제작 화면", "Open production") },
    rights: { to: "/studio", label: bt("작품 내보내기", "Open export") },
    localization: { to: "/studio/ecosystem", label: bt("함께 만들기", "Open ecosystem") },
    environment: { to: "/studio/environment", label: bt("기기 진단", "Check this device") },
  };
  const names: Record<SupportCategory, string> = {
    story: bt("이야기", "Story"), production: bt("제작", "Making"), staffing: bt("도와줄 사람", "Helpers"),
    rights: bt("판권", "Rights"), localization: bt("번역", "Translation"), environment: bt("기기", "Device"),
  };

  return (
    <div className="min-h-dvh bg-canvas py-5 sm:py-8">
      <Container size="wide">
        <SceneHead scene="greenhouse" size="strip" title={bt("도움 받기", "Get help")}
          action={{ label: asking ? bt("돌아가기", "Back") : bt("물어보기", "Ask"), icon: asking ? ArrowLeft : MessageCircle, onSelect: () => { setAsking(!asking); setAsked(true); } }}
          moreLabel={bt("더보기", "More")}
          more={[
            { label: bt("요청서 쓰기", "Write a request"), icon: Download, opensPanel: true, onSelect: () => setSheet("brief") },
            { label: bt("제작 영상", "Watch the tour"), icon: PlayCircle, opensPanel: true, onSelect: () => setSheet("video") },
            { label: bt("신인·학생 지원", "New & student creators"), icon: GraduationCap, to: "/creator-support" },
            { label: bt("작가 성장", "Creator growth"), icon: Sprout, to: "/studio/growth-ip" },
            { label: bt("도움말", "Help center"), icon: LifeBuoy, to: "/help" },
          ]} />
        <PageExtra>
          <p className="m-0 text-sm text-fg-2">{bt("작품 화면마다 아래쪽에서 음성 설명을 들을 수 있어요. 저절로 재생되지 않아요.", "Every project screen has a spoken guide at the bottom. It never plays by itself.")}</p>
        </PageExtra>
        {asking ? null : (
          <SupportRoutingVisualMap
            activeCategory={sheet === "brief" ? category : null}
            onSelectCategory={(cat) => { setCategory(cat); clearSaveStatus(); setSheet("brief"); }}
            onSpeakOverview={speakIntro}
          />
        )}
        {/* 나눈 이야기는 그림 칸으로 돌아가도 남는다. */}
        {asked ? (
          <div hidden={!asking}>
            <Suspense fallback={<p role="status" className="mt-5 text-center text-sm text-fg-2">{bt("여는 중…", "Opening…")}</p>}>
              <StudioAiSupportCenterChat
                onApplyToBrief={(payload) => {
                  setCategory(payload.category);
                  setSummary(payload.summary.slice(0, 6000));
                  if (payload.contact) setContact(payload.contact.slice(0, 500));
                  clearSaveStatus();
                  setSheet("brief");
                }}
              />
            </Suspense>
          </div>
        ) : null}

        <WorkbenchSheet wide title={bt("제작 영상", "Workflow tour")} open={sheet === "video"} onClose={() => setSheet(null)}>
          <video className="aspect-video w-full rounded-2xl border border-line bg-panel object-contain" controls preload="metadata" poster="/brand/toonstudio-product-tour-poster.jpg">
            <source src="/brand/toonstudio-product-tour.mp4" type="video/mp4" />
            <track kind="captions" src="/brand/toonstudio-product-tour.ko.vtt" srcLang="ko" label="한국어" default />
            <track kind="captions" src="/brand/toonstudio-product-tour.en.vtt" srcLang="en" label="English" />
          </video>
        </WorkbenchSheet>

        <WorkbenchSheet wide title={bt(`${names[category]} 도움`, `${names[category]} help`)} open={sheet === "brief"} onClose={() => setSheet(null)}>
          <Link to={next[category].to} className={buttonClass({ variant: "outline", className: "mb-4 min-h-12 w-full justify-between gap-2" })}>
            {next[category].label}<ArrowRight size={18} aria-hidden="true" />
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="support-insert-template-btn"
              onClick={insertCategoryTemplate}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5 text-xs" })}
            >
              <FilePlus2 size={14} aria-hidden="true" />
              {bt("질문 틀 채우기", "Insert checklist template")}
            </button>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-[14rem_minmax(0,1fr)]">
            <label className="text-xs font-bold text-fg-2">{bt("지원 유형", "Support type")}<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" value={category} onChange={(event) => { setCategory(event.target.value as SupportCategory); clearSaveStatus(); }}><option value="story">{bt("스토리/시놉시스", "Story / synopsis")}</option><option value="production">{bt("제작 운영", "Production")}</option><option value="staffing">{bt("인력 소싱", "Staffing")}</option><option value="rights">{bt("판권/계약 준비", "Rights / deal prep")}</option><option value="localization">{bt("번역/현지화", "Localization")}</option><option value="environment">{bt("기술/환경", "Technical setup")}</option></select></label>
            <label className="text-xs font-bold text-fg-2">{bt("연락 방법 (선택)", "Contact (optional)")}<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" aria-describedby="support-request-privacy" value={contact} maxLength={500} onChange={(event) => { setContact(event.target.value); clearSaveStatus(); }} placeholder={bt("업무용 이메일/메신저 등", "Business email or messenger")} /></label>
          </div>
          <label className="mt-3 block text-xs font-bold text-fg-2">{bt("도움이 필요한 내용", "What do you need help with?")}<textarea className="mt-1 min-h-28 w-full resize-y rounded-xl border border-line bg-panel px-3 py-2 text-sm leading-6 text-fg" aria-describedby="support-request-hint support-request-count" value={summary} maxLength={6000} onChange={(event) => { setSummary(event.target.value); clearSaveStatus(); }} /></label>
          <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs leading-5 text-fg-2">
            <p id="support-request-hint">{bt("현재 작업, 막힌 부분, 원하는 도움을 적어 주세요.", "Describe your work, what is blocking you and the help you need.")}</p>
            <p id="support-request-count" className="shrink-0 tabular-nums">{summary.length.toLocaleString()} / 6,000{bt("자", " characters")}</p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={!summary.trim()} onClick={saveRequest} className={buttonClass({ className: "min-h-11 gap-2" })}><Download size={16} /> {bt("저장하고 내려받기", "Save & export request")}</button>
            <button
              type="button"
              data-testid="support-copy-markdown-btn"
              disabled={!summary.trim()}
              onClick={() => void copyMarkdownBrief()}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-2" })}
            >
              {markdownCopied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {markdownCopied ? bt("복사했어요", "Markdown copied") : bt("글로 복사", "Copy as Markdown")}
            </button>
            {(summary.trim().length > 0 || contact.trim().length > 0) && (
              <button
                type="button"
                data-testid="support-clear-draft-btn"
                onClick={clearStoredDraft}
                className={buttonClass({ variant: "quiet", className: "min-h-11 gap-1.5" })}
              >
                <Trash2 size={15} aria-hidden="true" />
                {bt("비우기", "Clear local draft")}
              </button>
            )}
            {markdownCopyFailed ? (
              <span role="alert" className="text-xs font-bold text-warning">
                {bt("복사하지 못했어요. 파일로 내려받을 수 있어요.", "Could not copy. You can export the request as a JSON file instead.")}
              </span>
            ) : null}
            {saved ? <span role="status" className="text-xs font-bold text-success">{bt("브라우저에 초안을 저장했어요.", "Draft saved in this browser.")}</span> : null}
            {saveFailed ? <span role="alert" className="text-xs font-bold text-warning">{bt("브라우저에 초안을 저장하지 못했어요. 내보낸 파일을 보관해 주세요.", "Could not save the browser draft. Keep the exported file.")}</span> : null}
          </div>
          <p id="support-request-privacy" className="mb-0 mt-4 text-xs leading-5 text-fg-2">{bt("상담 접수나 전송은 되지 않아요. 이 브라우저와 내려받는 파일에만 남아요. 공용 기기에서는 개인정보를 적지 마세요.", "This does not submit or send a ticket. It stays in this browser and the file you download. Do not enter personal data on a shared device.")}</p>
        </WorkbenchSheet>
      </Container>
    </div>
  );
}
