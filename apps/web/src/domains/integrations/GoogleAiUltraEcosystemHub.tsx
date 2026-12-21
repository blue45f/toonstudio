import {
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Music,
  SearchCheck,
  ShieldAlert,
  Terminal,
  WalletCards,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";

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

type HubToolTab = "colab" | "notebooklm" | "research" | "flow-music" | "cli-gdp";

const BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-bold text-on-accent [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const LINK_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg underline-offset-4 hover:border-accent/60 hover:text-accent [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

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
          <h2 id={`${baseId}-heading`} className="text-lg font-extrabold tracking-tight text-fg">
            {t("Google AI Ultra 생태계 분리 지갑 & 로컬 생성기", "Google AI Ultra Separate Wallets & Local Generators")}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-fg-2">{t(GOOGLE_ULTRA_HUB_POLICY.noteKo, GOOGLE_ULTRA_HUB_POLICY.noteEn)}</p>
        </div>
        <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-xs text-fg-2 tabular-nums">
          {t(`공개 기준 확인: ${GOOGLE_ULTRA_HUB_POLICY.checkedOn}`, `Checked: ${GOOGLE_ULTRA_HUB_POLICY.checkedOn}`)}
        </span>
      </div>

      <ul data-testid="ultra-hub-wallet-grid" aria-label={t("Google AI Ultra 8개 분리 지갑 목록", "Google AI Ultra 8 separate wallets")} className="mt-4 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {GOOGLE_ULTRA_WALLETS.map((wallet) => (
          <li key={wallet.id} data-testid={`ultra-wallet-${wallet.id}`} className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-panel/60 p-3.5">
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-fg">{t(wallet.nameKo, wallet.nameEn)}</h3>
              <p className="m-0 rounded-lg bg-card px-2.5 py-1.5 font-mono text-xs font-semibold text-accent tabular-nums">
                {t(wallet.allowanceBadgeKo, wallet.allowanceBadgeEn)}
              </p>
              <p className="m-0 text-xs leading-relaxed text-fg-2">{t(wallet.isolationRuleKo, wallet.isolationRuleEn)}</p>
              <p className="m-0 text-xs font-medium text-fg">{t(`ToonStudio 활용: ${wallet.toonstudioUseKo}`, `In ToonStudio: ${wallet.toonstudioUseEn}`)}</p>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={wallet.officialUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                <span>{t(wallet.ctaKo, wallet.ctaEn)}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
              <a href={wallet.docsUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={LINK_CLASS}>
                <span>{t(wallet.docsLabelKo, wallet.docsLabelEn)}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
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
              <article key={recipe.id} data-testid={`ultra-colab-card-${recipe.id}`} className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-panel/50 p-3.5">
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-fg">{t(recipe.titleKo, recipe.titleEn)}</h3>
                  <p className="m-0 text-xs leading-relaxed text-fg-2">{t(recipe.summaryKo, recipe.summaryEn)}</p>
                  <p className="m-0 font-mono text-[11px] text-accent">{t(recipe.runtimeHintKo, recipe.runtimeHintEn)}</p>
                  <p className="m-0 font-mono text-[11px] text-fg-2 [overflow-wrap:anywhere]">{recipe.repoPath}</p>
                </div>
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
              </article>
            ))}
          </div>
        )}

        {activeTab === "notebooklm" && (
          <div data-testid="ultra-hub-panel-notebooklm" className="mt-4 grid gap-4 rounded-xl border border-line bg-panel/50 p-4">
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
            <pre className="m-0 max-h-48 overflow-auto rounded-lg border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
              <code>{ko ? storyBiblePack.audioOverviewPromptKo : storyBiblePack.audioOverviewPromptEn}</code>
            </pre>
          </div>
        )}

        {activeTab === "research" && (
          <div data-testid="ultra-hub-panel-research" className="mt-4 grid gap-3 rounded-xl border border-line bg-panel/50 p-4">
            <p className="m-0 text-xs leading-relaxed text-fg-2">
              {t("Clip Studio Paint·Krita·ibisPaint·Photoshop·Procreate의 공식 릴리스 노트만 대조해 /compare/studio 업데이트 브리프를 점검하는 Deep Research 요청문입니다.", "Deep Research prompt to audit official release notes for Clip Studio Paint, Krita, ibisPaint, Photoshop, and Procreate before updating /compare/studio.")}
            </p>
            <pre className="m-0 max-h-52 overflow-auto rounded-lg border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
              <code>{ko ? deepResearchPrompt.promptKo : deepResearchPrompt.promptEn}</code>
            </pre>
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
          </div>
        )}

        {activeTab === "flow-music" && (
          <div data-testid="ultra-hub-panel-flow-music" className="mt-4 grid gap-3.5 rounded-xl border border-line bg-panel/50 p-4">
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
            <label htmlFor={`${baseId}-headroom`} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg">
              <input id={`${baseId}-headroom`} type="checkbox" checked={voiceoverHeadroom} onChange={(e) => setVoiceoverHeadroom(e.target.checked)} />
              <span>{t("한국어 대사·내레이션 덕킹용 중역대 여백(300Hz-2.5kHz) 유지", "Keep 300Hz-2.5kHz voiceover headroom for dialogue ducking")}</span>
            </label>
            <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
              <code>{flowMusicResult.promptEn}</code>
            </pre>
            <pre data-testid="ultra-flow-music-ffmpeg-cmd" className="m-0 overflow-x-auto rounded-lg border border-line bg-card p-3 font-mono text-[11px] leading-relaxed text-fg-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
              <code>{flowMusicResult.ffmpegTwoPassCommand}</code>
            </pre>
            <div className="flex flex-wrap gap-2">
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
          </div>
        )}

        {activeTab === "cli-gdp" && (
          <div data-testid="ultra-hub-panel-cli-gdp" className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="grid gap-3 rounded-xl border border-line bg-panel/50 p-4">
              <div className="space-y-1">
                <h3 className="m-0 text-sm font-bold text-fg">
                  {t("Gemini CLI · Antigravity(agy) + ToonStudio MCP 설정", "Gemini CLI · Antigravity (agy) + ToonStudio MCP")}
                </h3>
                <p className="m-0 text-xs leading-relaxed text-fg-2">{cliMcpPack.note}</p>
              </div>
              <pre data-testid="ultra-cli-mcp-json" className="m-0 max-h-56 overflow-auto rounded-lg border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
                <code>{cliMcpPack.jsonText}</code>
              </pre>
              <pre data-testid="ultra-cli-agy-cmd" className="m-0 overflow-x-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] text-fg-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                <code>{cliMcpPack.agyVerifyCommand}</code>
              </pre>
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

            <div className="grid content-between gap-3 rounded-xl border border-line bg-panel/50 p-4">
              <div className="space-y-2.5">
                <h3 className="m-0 text-sm font-bold text-fg">{gdpChecklist.title}</h3>
                <p className="m-0 rounded-lg bg-card px-2.5 py-1.5 font-mono text-xs font-semibold text-accent tabular-nums">
                  {gdpChecklist.tiersSummary}
                </p>
                <ol className="m-0 grid list-none gap-1.5 p-0 text-xs leading-relaxed text-fg">
                  {gdpChecklist.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <p data-testid="ultra-gdp-warning" className="m-0 rounded-lg border border-line bg-card px-3 py-2 text-xs leading-relaxed text-fg-2">
                  {gdpChecklist.warning}
                </p>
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
