import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Music,
  SearchCheck,
  ShieldAlert,
  Terminal,
  Volume2,
  VolumeX,
  WalletCards,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";

import { getFlowMusicCueById } from "@/shared/audio/flow-music-cue-catalog";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import {
  buildColabNotebookDownload,
  buildDeepResearchComparePrompt,
  buildFlowMusicMoodPrompt,
  buildGdpCreditClaimChecklist,
  buildGeminiCliToonstudioMcpConfig,
  buildNotebookLmStoryBiblePack,
  COLAB_NOTEBOOK_RECIPES,
  FLOW_MUSIC_16_MOODS,
  GOOGLE_ULTRA_HUB_POLICY,
  GOOGLE_ULTRA_WALLETS,
  type ColabRecipeId,
} from "./google-ultra-ecosystem-hub";
import { GoogleAiUltraFlowSuiteStrip } from "./GoogleAiUltraFlowSuiteStrip";

type HubToolTab = "colab" | "notebooklm" | "research" | "flow-music" | "cli-gdp";

const BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-bold text-on-accent [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const LINK_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg underline-offset-4 hover:border-accent/60 hover:text-accent [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function triggerLocalTextDownload(content: string, filename: string, mimeType: string): void {
  if (typeof URL.createObjectURL !== "function") return;
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => {
    if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
  }, 500);
}

/**
 * Google AI Ultra 8개 독립 지갑 안내 및 클라이언트 전용 산출물 생성 허브.
 * 네트워크 요청, 계정 인증, localStorage 쓰기, password 입력, iframe을 포함하지 않는다.
 */
export function GoogleAiUltraEcosystemHub() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const inRouter = useInRouterContext();
  const baseId = useId();

  const [activeTab, setActiveTab] = useState<HubToolTab>("colab");
  const [selectedMoodId, setSelectedMoodId] = useState<string>(FLOW_MUSIC_16_MOODS[0]!.id);
  const [showFlowPreview, setShowFlowPreview] = useState<boolean>(false);
  const [scoreDurationSec, setScoreDurationSec] = useState<number>(45);
  const [voiceoverHeadroom, setVoiceoverHeadroom] = useState<boolean>(true);
  const [storyTitle, setStoryTitle] = useState<string>("");
  const [storyGenre, setStoryGenre] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!statusMessage && !copiedId) return;
    const timer = globalThis.setTimeout(() => {
      if (mountedRef.current) {
        setStatusMessage("");
        setCopiedId(null);
      }
    }, 2600);
    return () => globalThis.clearTimeout(timer);
  }, [statusMessage, copiedId]);

  const storyBiblePack = useMemo(
    () =>
      buildNotebookLmStoryBiblePack({
        projectTitle: storyTitle || (ko ? "나의 웹툰 프로젝트" : "My Webtoon Project"),
        genre: storyGenre || (ko ? "드라마 · 판타지" : "Drama & Fantasy"),
        episodeCount: 12,
      }),
    [storyTitle, storyGenre, ko],
  );
  const deepResearchPrompt = useMemo(() => buildDeepResearchComparePrompt(), []);
  const flowMusicResult = useMemo(
    () => buildFlowMusicMoodPrompt(selectedMoodId, { durationSeconds: scoreDurationSec, voiceoverHeadroom, lang: ko ? "ko" : "en" }),
    [selectedMoodId, scoreDurationSec, voiceoverHeadroom, ko],
  );
  const selectedFlowCue = useMemo(() => getFlowMusicCueById(selectedMoodId), [selectedMoodId]);
  const cliMcpPack = useMemo(() => buildGeminiCliToonstudioMcpConfig(ko ? "ko" : "en"), [ko]);
  const gdpChecklist = useMemo(() => buildGdpCreditClaimChecklist(ko ? "ko" : "en"), [ko]);

  const handleCopy = async (id: string, payload: string, okKo: string, okEn: string) => {
    const ok = await copyText(payload);
    if (!mountedRef.current) return;
    setCopiedId(ok ? id : null);
    setStatusMessage(
      ok
        ? t(okKo, okEn)
        : t("클립보드 복사가 막혀 있어요. 아래 텍스트를 직접 선택해 복사해 주세요.", "Clipboard copy was blocked. Select and copy the text below manually."),
    );
  };

  const handleDownloadColab = (recipeId: ColabRecipeId, format: "ipynb" | "py") => {
    const bundle = buildColabNotebookDownload(recipeId);
    if (format === "ipynb") {
      triggerLocalTextDownload(bundle.jsonText, bundle.filename, "application/x-ipynb+json;charset=utf-8");
      setStatusMessage(t(`${bundle.filename} 노트북을 저장했어요.`, `Saved ${bundle.filename} notebook.`));
    } else {
      triggerLocalTextDownload(bundle.pythonScript, bundle.pythonFilename, "text/x-python;charset=utf-8");
      setStatusMessage(t(`${bundle.pythonFilename} 스크립트를 저장했어요.`, `Saved ${bundle.pythonFilename} script.`));
    }
  };

  const handleDownloadStoryBible = () => {
    triggerLocalTextDownload(storyBiblePack.markdown, storyBiblePack.filename, "text/markdown;charset=utf-8");
    setStatusMessage(t(`${storyBiblePack.filename} 스토리 바이블 소스를 저장했어요.`, `Saved ${storyBiblePack.filename} story bible pack.`));
  };

  const handleDownloadCliSettings = () => {
    triggerLocalTextDownload(cliMcpPack.jsonText, cliMcpPack.filename, "application/json;charset=utf-8");
    setStatusMessage(t(".gemini/settings.json 파일을 저장했어요.", "Saved .gemini/settings.json config file."));
  };

  const tabItems: readonly { id: HubToolTab; labelKo: string; labelEn: string; icon: typeof Cpu }[] = [
    { id: "colab", labelKo: "Colab 노트북 4종", labelEn: "4 Colab Notebooks", icon: Cpu },
    { id: "notebooklm", labelKo: "NotebookLM 바이블", labelEn: "NotebookLM Bible", icon: BookOpen },
    { id: "research", labelKo: "Deep Research 비교", labelEn: "Deep Research Audit", icon: SearchCheck },
    { id: "flow-music", labelKo: "Flow Music 16무드", labelEn: "Flow Music 16 Moods", icon: Music },
    { id: "cli-gdp", labelKo: "Gemini CLI · GDP 설정", labelEn: "Gemini CLI & GDP", icon: Terminal },
  ];

  return (
    <section
      id="google-ultra-hub"
      data-testid="google-ultra-ecosystem-hub"
      data-execution-mode={GOOGLE_ULTRA_HUB_POLICY.executionMode}
      data-account-verified={String(GOOGLE_ULTRA_HUB_POLICY.accountVerified)}
      data-billing-guard-enforced={String(GOOGLE_ULTRA_HUB_POLICY.billingGuardEnforced)}
      aria-labelledby={`${baseId}-heading`}
      className="atelier-surface-card ink-frame mt-8 rounded-2xl border border-line bg-card p-5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
              <WalletCards size={14} aria-hidden="true" />
              {t("Google AI Ultra · 8개 독립 지갑", "Google AI Ultra · 8 Separate Wallets")}
            </span>
            <span data-testid="ultra-hub-policy-badge" className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg-2 tabular-nums">
              <ShieldAlert size={13} aria-hidden="true" />
              {t("계정 미확인 · 계획 전용", "Account unverified · Plan only")}
            </span>
          </div>
          <h2 id={`${baseId}-heading`} className="text-lg font-extrabold tracking-tight text-fg [text-wrap:balance]">
            {t("Google AI Ultra 8개 분리 지갑 & 생성기", "Google AI Ultra 8 Wallets & Local Generators")}
          </h2>
          <p className="m-0 text-sm text-fg-2">
            {t("공개 한도 참고와 로컬 설정·노트북 생성만 지원해요.", "Published limits and local generators only.")}
          </p>
        </div>
        <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-xs text-fg-2 tabular-nums">
          {t(`기준 ${GOOGLE_ULTRA_HUB_POLICY.checkedOn}`, `As of ${GOOGLE_ULTRA_HUB_POLICY.checkedOn}`)}
        </span>
      </div>

      <details className="group mt-3 rounded-xl border border-line bg-panel/40 px-3">
        <summary className={SUMMARY_CLASS}>
          <span>{t("계획 전용 · 과금 분리 원칙 자세히 보기", "Plan-only & billing scope details")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <p className="m-0 pb-3 text-xs leading-relaxed text-fg-2">
          {t(GOOGLE_ULTRA_HUB_POLICY.noteKo, GOOGLE_ULTRA_HUB_POLICY.noteEn)}
        </p>
      </details>

      <ul data-testid="ultra-hub-wallet-grid" aria-label={t("Google AI Ultra 8개 분리 지갑 목록", "Google AI Ultra 8 separate wallets")} className="mt-4 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {GOOGLE_ULTRA_WALLETS.map((wallet) => (
          <li key={wallet.id} data-testid={`ultra-wallet-${wallet.id}`} className="flex flex-col justify-between gap-2.5 rounded-2xl border border-line bg-panel/60 p-3">
            <div className="space-y-2">
              <span
                aria-hidden="true"
                data-wallet-visual={wallet.visualPath}
                className="mb-3 block h-28 w-full rounded-xl bg-raised bg-cover bg-center outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                style={{ backgroundImage: `url(${wallet.visualPath})` }}
              />
              <h3 className="m-0 text-sm font-bold text-fg [text-wrap:balance]">{t(wallet.nameKo, wallet.nameEn)}</h3>
              <p className="m-0 rounded-lg bg-card px-2.5 py-1.5 font-mono text-xs font-semibold text-accent tabular-nums">
                {t(wallet.allowanceBadgeKo, wallet.allowanceBadgeEn)}
              </p>
              <p className="m-0 text-xs font-medium text-fg">{t(wallet.toonstudioUseKo, wallet.toonstudioUseEn)}</p>
            </div>
            <div className="grid gap-2 pt-1">
              <a href={wallet.officialUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={`${LINK_CLASS} w-full`}>
                <span>{t(wallet.ctaKo, wallet.ctaEn)}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
              <details className="group rounded-xl border border-line/70 bg-card/80 px-2.5">
                <summary className={SUMMARY_CLASS}>
                  <span>{t("분리 규칙 · 공식 문서", "Isolation rule & docs")}</span>
                  <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="space-y-2 pb-2.5">
                  <p className="m-0 text-xs leading-relaxed text-fg-2">{t(wallet.isolationRuleKo, wallet.isolationRuleEn)}</p>
                  <a href={wallet.docsUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={`${LINK_CLASS} w-full`}>
                    <span>{t(wallet.docsLabelKo, wallet.docsLabelEn)}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
              </details>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-6 border-t border-line pt-5">
        <div role="group" aria-label={t("로컬 생성 도구 선택", "Select local generator tool")} className="flex flex-wrap gap-2">
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button key={tab.id} type="button" data-testid={`ultra-hub-tab-${tab.id}`} aria-pressed={active} onClick={() => setActiveTab(tab.id)} className={active ? PRIMARY_BTN_CLASS : BTN_CLASS}>
                <Icon size={15} aria-hidden="true" />
                <span>{t(tab.labelKo, tab.labelEn)}</span>
              </button>
            );
          })}
        </div>

        {activeTab === "colab" && (
          <div data-testid="ultra-hub-panel-colab" className="mt-4 grid gap-3 sm:grid-cols-2">
            {COLAB_NOTEBOOK_RECIPES.map((recipe) => (
              <article key={recipe.id} data-testid={`ultra-colab-card-${recipe.id}`} className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-panel/50 p-3.5">
                <div className="space-y-1.5">
                  <h3 className="m-0 text-sm font-bold text-fg [text-wrap:balance]">{t(recipe.titleKo, recipe.titleEn)}</h3>
                  <p className="m-0 text-xs text-fg-2">{t(recipe.summaryKo, recipe.summaryEn)}</p>
                  <p className="m-0 font-mono text-xs text-accent">{t(recipe.runtimeHintKo, recipe.runtimeHintEn)}</p>
                </div>
                <div className="grid gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" data-testid={`ultra-colab-ipynb-${recipe.id}`} onClick={() => handleDownloadColab(recipe.id, "ipynb")} className={PRIMARY_BTN_CLASS}>
                      <Download size={14} aria-hidden="true" />
                      <span>{t(".ipynb 저장", "Save .ipynb")}</span>
                    </button>
                    <button type="button" data-testid={`ultra-colab-py-${recipe.id}`} onClick={() => handleDownloadColab(recipe.id, "py")} className={BTN_CLASS}>
                      <FileCode2 size={14} aria-hidden="true" />
                      <span>{t(".py 저장", "Save .py")}</span>
                    </button>
                  </div>
                  <details className="group rounded-xl border border-line/70 bg-card/70 px-2.5">
                    <summary className={SUMMARY_CLASS}>
                      <span>{t("저장소 경로 보기", "Repository path")}</span>
                      <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <p className="m-0 pb-2.5 font-mono text-xs text-fg-2 [overflow-wrap:anywhere]">{recipe.repoPath}</p>
                  </details>
                </div>
              </article>
            ))}
          </div>
        )}

        {activeTab === "notebooklm" && (
          <div data-testid="ultra-hub-panel-notebooklm" className="mt-4 grid gap-4 rounded-2xl border border-line bg-panel/50 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label htmlFor={`${baseId}-story-title`} className="grid gap-1 text-xs font-semibold text-fg">
                <span>{t("작품 제목 (선택)", "Project title (optional)")}</span>
                <input id={`${baseId}-story-title`} type="text" maxLength={80} value={storyTitle} onChange={(e) => setStoryTitle(e.target.value)} placeholder={t("예: 은하수 레시피", "e.g. Milky Way Recipe")} className="min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg" />
              </label>
              <label htmlFor={`${baseId}-story-genre`} className="grid gap-1 text-xs font-semibold text-fg">
                <span>{t("장르·톤 (선택)", "Genre & tone (optional)")}</span>
                <input id={`${baseId}-story-genre`} type="text" maxLength={60} value={storyGenre} onChange={(e) => setStoryGenre(e.target.value)} placeholder={t("예: 로맨스판타지 · 일상", "e.g. Fantasy Romance")} className="min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="ultra-notebooklm-download-md" onClick={handleDownloadStoryBible} className={PRIMARY_BTN_CLASS}>
                <Download size={14} aria-hidden="true" />
                <span>{t("스토리 바이블 .md 저장", "Save Story Bible .md")}</span>
              </button>
              <button type="button" data-testid="ultra-notebooklm-copy-audio-prompt" onClick={() => void handleCopy("notebooklm-audio", ko ? storyBiblePack.audioOverviewPromptKo : storyBiblePack.audioOverviewPromptEn, "NotebookLM 한국어 Audio Overview 지시문을 복사했어요.", "Copied the NotebookLM Audio Overview prompt.")} className={BTN_CLASS}>
                {copiedId === "notebooklm-audio" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("Audio Overview 프롬프트 복사", "Copy Audio Overview prompt")}</span>
              </button>
              <a href="https://notebooklm.google.com/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                <span>{t("NotebookLM 웹 열기", "Open NotebookLM web")}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
            <details className="group rounded-xl border border-line bg-card px-3">
              <summary className={SUMMARY_CLASS}>
                <span>{t("Audio Overview 프롬프트 미리보기", "Preview Audio Overview prompt")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <pre className="m-0 max-h-48 overflow-auto pb-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                <code>{ko ? storyBiblePack.audioOverviewPromptKo : storyBiblePack.audioOverviewPromptEn}</code>
              </pre>
            </details>
          </div>
        )}

        {activeTab === "research" && (
          <div data-testid="ultra-hub-panel-research" className="mt-4 grid gap-3 rounded-2xl border border-line bg-panel/50 p-4">
            <p className="m-0 text-xs text-fg-2">
              {t("5개 그림 도구 공식 릴리스만 대조하는 프롬프트예요.", "Audits official release notes for 5 drawing tools.")}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="ultra-deep-research-copy" onClick={() => void handleCopy("deep-research", ko ? deepResearchPrompt.promptKo : deepResearchPrompt.promptEn, "Deep Research 비교 감사 프롬프트를 복사했어요.", "Copied the Deep Research comparison audit prompt.")} className={PRIMARY_BTN_CLASS}>
                {copiedId === "deep-research" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("비교 감사 프롬프트 복사", "Copy audit prompt")}</span>
              </button>
              {inRouter ? (
                <Link to="/compare/studio" className={LINK_CLASS}><span>{t("/compare/studio 브리프 보기", "View /compare/studio brief")}</span></Link>
              ) : (
                <a href="/compare/studio" className={LINK_CLASS}><span>{t("/compare/studio 브리프 보기", "View /compare/studio brief")}</span></a>
              )}
              <a href="https://gemini.google.com/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                <span>{t("Gemini Deep Research 이동", "Go to Gemini Deep Research")}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
            <details className="group rounded-xl border border-line bg-card px-3">
              <summary className={SUMMARY_CLASS}>
                <span>{t("비교 감사 프롬프트 전문 보기", "View full audit prompt")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <pre className="m-0 max-h-52 overflow-auto pb-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                <code>{ko ? deepResearchPrompt.promptKo : deepResearchPrompt.promptEn}</code>
              </pre>
            </details>
          </div>
        )}

        {activeTab === "flow-music" && (
          <div data-testid="ultra-hub-panel-flow-music" className="mt-4 grid gap-3.5 rounded-2xl border border-line bg-panel/50 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label htmlFor={`${baseId}-mood`} className="grid gap-1 text-xs font-semibold text-fg sm:col-span-2">
                <span>{t("16종 스튜디오·웹툰 스코어 무드 (Lyria 4)", "16 Studio & Webtoon Score Moods (Lyria 4)")}</span>
                <select id={`${baseId}-mood`} data-testid="ultra-flow-music-mood-select" value={selectedMoodId} onChange={(e) => setSelectedMoodId(e.target.value)} className="min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg">
                  {FLOW_MUSIC_16_MOODS.map((mood) => (
                    <option key={mood.id} value={mood.id}>{t(mood.labelKo, mood.labelEn)} · {mood.bpm} BPM</option>
                  ))}
                </select>
              </label>
              <label htmlFor={`${baseId}-duration`} className="grid gap-1 text-xs font-semibold text-fg tabular-nums">
                <span>{t(`목표 길이 (${scoreDurationSec}초)`, `Target length (${scoreDurationSec}s)`)}</span>
                <input id={`${baseId}-duration`} type="range" min={15} max={180} step={5} value={scoreDurationSec} onChange={(e) => setScoreDurationSec(Number(e.target.value))} className="min-h-11 w-full accent-accent" />
              </label>
            </div>
            <label htmlFor={`${baseId}-headroom`} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
              <input id={`${baseId}-headroom`} type="checkbox" checked={voiceoverHeadroom} onChange={(e) => setVoiceoverHeadroom(e.target.checked)} className="size-4 shrink-0 rounded border-line accent-accent focus:ring-accent" />
              <span>{t("대사 덕킹용 중역대 여백(300Hz-2.5kHz) 유지", "Keep 300Hz-2.5kHz dialogue headroom")}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="ultra-flow-music-preview-toggle"
                aria-pressed={showFlowPreview}
                onClick={() => setShowFlowPreview((open) => !open)}
                className={showFlowPreview ? PRIMARY_BTN_CLASS : BTN_CLASS}
              >
                {showFlowPreview ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                <span>
                  {showFlowPreview
                    ? t("내장 -14 LUFS 트랙 미리듣기 닫기", "Hide built-in -14 LUFS preview")
                    : t("내장 -14 LUFS 트랙 미리듣기", "Preview built-in -14 LUFS track")}
                </span>
              </button>
              <button type="button" data-testid="ultra-flow-music-copy-prompt" onClick={() => void handleCopy("flow-music-prompt", flowMusicResult.clipboardText, "Flow Music(Lyria 4) 프롬프트와 -14 LUFS 명령을 복사했어요.", "Copied the Flow Music (Lyria 4) prompt and -14 LUFS command.")} className={PRIMARY_BTN_CLASS}>
                {copiedId === "flow-music-prompt" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("스코어 프롬프트 + 마스터링 복사", "Copy score prompt + mastering")}</span>
              </button>
              <button type="button" data-testid="ultra-flow-music-copy-ffmpeg" onClick={() => void handleCopy("flow-music-ffmpeg", flowMusicResult.ffmpegTwoPassCommand, "-14 LUFS 2-pass FFmpeg 마스터링 명령을 복사했어요.", "Copied the -14 LUFS 2-pass FFmpeg mastering command.")} className={BTN_CLASS}>
                {copiedId === "flow-music-ffmpeg" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("-14 LUFS FFmpeg 명령만 복사", "Copy -14 LUFS FFmpeg only")}</span>
              </button>
              <a href="https://www.flowmusic.app/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                <span>{t("Flow Music 웹 이동", "Go to Flow Music web")}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
            {showFlowPreview && (
              <div data-testid="ultra-flow-music-preview" className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-fg [word-break:keep-all]">
                      {t(selectedFlowCue.labelKo, selectedFlowCue.labelEn)}
                    </span>
                    <span
                      data-testid="ultra-flow-music-preview-meta"
                      className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums"
                    >
                      {`Lyria 4 · ${selectedFlowCue.lufsTarget} LUFS · ${selectedFlowCue.bpm} BPM`}
                    </span>
                  </div>
                  <a
                    href={selectedFlowCue.src}
                    download={`${selectedFlowCue.id}.mp3`}
                    data-testid="ultra-flow-music-download-mp3"
                    className={LINK_CLASS}
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>{t("MP3 저장", "Save MP3")}</span>
                  </a>
                </div>
                <audio
                  key={selectedFlowCue.id}
                  data-testid="ultra-flow-music-audio"
                  controls
                  preload="none"
                  src={selectedFlowCue.src}
                  aria-label={t(
                    `${selectedFlowCue.labelKo} -14 LUFS 트랙 미리듣기`,
                    `Preview ${selectedFlowCue.labelEn} -14 LUFS track`,
                  )}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src="data:text/vtt;charset=utf-8,WEBVTT"
                    srcLang={ko ? "ko" : "en"}
                    label={t("자막", "Captions")}
                  />
                </audio>
                <p className="m-0 text-xs text-fg-2 [word-break:keep-all]">
                  {t(selectedFlowCue.instrumentsKo, selectedFlowCue.instrumentsEn)}
                </p>
              </div>
            )}
            <details className="group rounded-xl border border-line bg-card px-3">
              <summary className={SUMMARY_CLASS}>
                <span>{t("스코어 프롬프트 · -14 LUFS FFmpeg 미리보기", "Preview score prompt & -14 LUFS FFmpeg")}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="grid gap-2 pb-3">
                <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-panel/50 p-2.5 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <code>{flowMusicResult.promptEn}</code>
                </pre>
                <pre data-testid="ultra-flow-music-ffmpeg-cmd" className="m-0 overflow-x-auto rounded-lg border border-line bg-panel/50 p-2.5 font-mono text-xs leading-relaxed text-fg-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <code>{flowMusicResult.ffmpegTwoPassCommand}</code>
                </pre>
              </div>
            </details>
            <GoogleAiUltraFlowSuiteStrip />
          </div>
        )}

        {activeTab === "cli-gdp" && (
          <div data-testid="ultra-hub-panel-cli-gdp" className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="grid content-between gap-3 rounded-2xl border border-line bg-panel/50 p-4">
              <div className="space-y-2">
                <h3 className="m-0 text-sm font-bold text-fg [text-wrap:balance]">
                  {t("Gemini CLI · Antigravity + MCP 설정", "Gemini CLI · Antigravity + MCP")}
                </h3>
                <p className="m-0 text-xs text-fg-2">
                  {t("로컬 STDIO 연결과 useG1Credits: false 설정을 생성해요.", "Generates local STDIO MCP & useG1Credits: false setup.")}
                </p>
                <details className="group rounded-xl border border-line bg-card px-3">
                  <summary className={SUMMARY_CLASS}>
                    <span>{t(".gemini/settings.json · 적용 안내 보기", "View .gemini/settings.json & setup notes")}</span>
                    <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <div className="grid gap-2 pb-3">
                    <p className="m-0 text-xs leading-relaxed text-fg-2">{cliMcpPack.note}</p>
                    <pre data-testid="ultra-cli-mcp-json" className="m-0 max-h-56 overflow-auto rounded-lg border border-line bg-panel/50 p-2.5 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                      <code>{cliMcpPack.jsonText}</code>
                    </pre>
                    <pre data-testid="ultra-cli-agy-cmd" className="m-0 overflow-x-auto rounded-lg border border-line bg-panel/50 p-2 font-mono text-xs text-fg-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      <code>{cliMcpPack.agyVerifyCommand}</code>
                    </pre>
                  </div>
                </details>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="ultra-cli-mcp-copy"
                  onClick={() => void handleCopy("cli-mcp", cliMcpPack.jsonText, ".gemini/settings.json 설정을 복사했어요.", "Copied .gemini/settings.json configuration.")}
                  className={PRIMARY_BTN_CLASS}
                >
                  {copiedId === "cli-mcp" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>{t(".gemini/settings.json 복사", "Copy .gemini/settings.json")}</span>
                </button>
                <button type="button" data-testid="ultra-cli-mcp-download" onClick={handleDownloadCliSettings} className={BTN_CLASS}>
                  <Download size={14} aria-hidden="true" />
                  <span>{t("settings.json 저장", "Save settings.json")}</span>
                </button>
                <a href="https://antigravity.google/docs/cli/credits/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                  <span>{t("agy 크레딧 문서", "agy credit docs")}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="grid content-between gap-3 rounded-2xl border border-line bg-panel/50 p-4">
              <div className="space-y-2">
                <h3 className="m-0 text-sm font-bold text-fg [text-wrap:balance]">{gdpChecklist.title}</h3>
                <p className="m-0 rounded-lg bg-card px-2.5 py-1.5 font-mono text-xs font-semibold text-accent tabular-nums">
                  {gdpChecklist.tiersSummary}
                </p>
                <details className="group rounded-xl border border-line bg-card px-3">
                  <summary className={SUMMARY_CLASS}>
                    <span>{t("수령 단계 4건 · 주의사항 보기", "View 4 claim steps & notice")}</span>
                    <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <div className="space-y-2 pb-3">
                    <ol className="m-0 grid list-none gap-1.5 p-0 text-xs leading-relaxed text-fg">
                      {gdpChecklist.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <p data-testid="ultra-gdp-warning" className="m-0 rounded-lg border border-line bg-panel/50 px-3 py-2 text-xs leading-relaxed text-fg-2">
                      {gdpChecklist.warning}
                    </p>
                  </div>
                </details>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="ultra-gdp-checklist-copy"
                  onClick={() => void handleCopy("gdp-checklist", gdpChecklist.clipboardText, "GDP 크레딧 수령 체크리스트를 복사했어요.", "Copied the GDP credit claim checklist.")}
                  className={PRIMARY_BTN_CLASS}
                >
                  {copiedId === "gdp-checklist" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>{t("GDP 체크리스트 복사", "Copy GDP checklist")}</span>
                </button>
                <a href="https://developers.google.com/program" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                  <span>{t("GDP 프로필 이동", "Go to GDP profile")}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
                <a href="https://aistudio.google.com/billing" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                  <span>{t("AI Studio 결제 이동", "Go to AI Studio billing")}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        )}

        {statusMessage && (
          <p role="status" aria-live="polite" data-testid="ultra-hub-status" className="mt-3 mb-0 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-accent">
            {statusMessage}
          </p>
        )}
      </div>
    </section>
  );
}
