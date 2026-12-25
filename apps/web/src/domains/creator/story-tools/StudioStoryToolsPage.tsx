import { BookOpen, Coins, Compass, ImageIcon, PenLine } from "lucide-react";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/container";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getStoryToolDefinition, STORY_TOOL_CATEGORIES, STORY_TOOL_PRESETS } from "./story-tool-catalog";
import { normalizeStoryToolInput, STORY_TOOL_LANGUAGES } from "./story-tool-prompts";
import { createStoryToolRuntime } from "./story-tool-runtime";
import type { StoryToolRunner } from "./story-tool-runner";
import { StudioEpisodeFormatCompilerCard } from "./StudioEpisodeFormatCompilerCard";
import { StoryToolsPacingAudioStrip } from "./StoryToolsPacingAudioStrip";
import { StudioStoryToolFields, STORY_TOOL_CONTROL_CLASS } from "./StudioStoryToolFields";
import { StudioStoryToolResult } from "./StudioStoryToolResult";

export function StudioStoryToolsPage() {
  const bt = useBilingual("StudioStoryToolsPage");
  useDocumentTitle(bt("집필 도구 · ToonStudio", "Writing tools · ToonStudio"));
  const userId = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  const runner = useMemo(() => createStoryToolRuntime({ userId, authGeneration, sessionToken }), [userId, authGeneration, sessionToken]);
  return <StudioStoryToolsWorkspace key={`${userId ?? "guest"}:${authGeneration}`} runner={runner} signedIn={userId !== null} />;
}

export interface InitialStoryTool {
  readonly initialPresetId?: string | undefined;
  readonly initialValues?: Readonly<Record<string, string>> | undefined;
}

/** 입력한 글은 그대로 보관하되 다른 도구의 필드나 숨겨진 값은 요청에 넣지 않는다. */
function initialDrafts({ initialPresetId, initialValues }: InitialStoryTool): Record<string, Record<string, string>> {
  const preset = getStoryToolDefinition(initialPresetId);
  if (!preset || !initialValues) return {};
  const values: Record<string, string> = {};
  for (const field of preset.fields) {
    if (!Object.hasOwn(initialValues, field.id)) continue;
    const value = initialValues[field.id];
    if (typeof value === "string") values[field.id] = value;
  }
  return { [preset.id]: values };
}

export interface StudioStoryToolsWorkspaceProps extends InitialStoryTool {
  readonly runner: StoryToolRunner;
  readonly signedIn: boolean;
  readonly embedded?: boolean;
  readonly disabled?: boolean;
  readonly currentDraftAction?: { readonly disabled: boolean; readonly onPreview: () => void };
}

/** 실제 런타임은 위 계정 경계에서 주입한다. 검증도 같은 양식과 결과 UI를 사용한다. */
export function StudioStoryToolsWorkspace({ runner, signedIn, embedded = false, disabled = false, currentDraftAction,
  initialPresetId, initialValues }: StudioStoryToolsWorkspaceProps) {
  const bt = useBilingual("StudioStoryToolsPage");
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const storyHero = resolveAtelierUltraHeroLocale("story-tools-desk", ko ? "ko" : "en");
  const pickerHeading = useId();
  const historyHeading = useId();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [embeddedToolId, setEmbeddedToolId] = useState<string | null>(initialPresetId ?? null);
  const requestedId = embedded ? embeddedToolId : searchParams.get("tool") ?? initialPresetId;
  const definition = getStoryToolDefinition(requestedId) ?? STORY_TOOL_PRESETS[0]!;
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [language, setLanguage] = useState("ko");
  const [drafts, setDrafts] = useState(() => initialDrafts({ initialPresetId, initialValues }));
  const [historyOpen, setHistoryOpen] = useState(false);
  const state = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot);
  const values = drafts[definition.id] ?? {};
  const busy = disabled || state.phase === "generating" || state.composeSaving;
  useEffect(() => {
    runner.activate();
    void runner.loadHistory();
    void runner.loadLegacyHistory();
    return () => runner.dispose();
  }, [runner]);
  const search = query.trim().toLocaleLowerCase();
  const filtered = STORY_TOOL_PRESETS.filter((preset) => (categoryId === "all" || preset.categoryId === categoryId)
    && (!search || [preset.nameKo, preset.nameEn, preset.descriptionKo, preset.descriptionEn].join(" ").toLocaleLowerCase().includes(search)));
  const selectTool = (id: string) => {
    if (!getStoryToolDefinition(id)) return;
    if (embedded) { setEmbeddedToolId(id); return; }
    const next = new URLSearchParams(searchParams);
    next.set("tool", id);
    setSearchParams(next, { replace: true });
  };
  const restoreHistory = (id: string) => {
    const before = runner.getSnapshot();
    if (disabled || before.phase === "generating" || before.composeSaving) return;
    const entry = before.history.find(item => item.id === id);
    if (!entry) return;
    const input = normalizeStoryToolInput(entry.input.presetId, { values: entry.input.values, language: entry.input.language });
    if (!input.ok) return;
    runner.selectHistory(id);
    const restored = runner.getSnapshot();
    // 인증 세대가 바뀌어 runner가 복원을 거절하면 양식도 이전 계정의 입력으로 바꾸지 않는다.
    if (restored === before || restored.result !== entry || restored.draftText !== entry.content) return;
    selectTool(input.value.presetId);
    setDrafts(previous => ({ ...previous, [input.value.presetId]: { ...input.value.values } }));
    setLanguage(input.value.language);
    setQuery("");
    setCategoryId("all");
  };
  const retryClass = buttonClass({ variant: "outline", className: "h-auto min-h-11 whitespace-normal px-3 py-2" });
  const historyExpanded = historyOpen || Boolean(state.historyError) || state.legacyHistoryStatus === "error";
  const Surface = embedded ? "section" : "main";
  const costLink = <Link href="/studio/ai-settings" aria-label={bt("비용·키, AI 연결과 비용 설정 확인", "Cost and key, check AI connection and cost settings")}
    className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-fg-2 underline underline-offset-4 hover:text-fg">
    <Coins size={16} aria-hidden="true" />{bt("비용·키", "Cost and key")}
  </Link>;
  return <Surface className="min-w-0 [word-break:keep-all] [overflow-wrap:anywhere]" data-story-tools="">
    <Container size="wide" className={embedded ? "space-y-4 py-2" : "space-y-5 pb-10 pt-3 sm:pt-6"}>
      {embedded ? <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0 text-lg font-bold text-fg">{bt("집필 도구", "Writing tools")}</h3>
        {costLink}
      </header> : <>
        <SceneHead
          scene="loom"
          size="strip"
          title={bt("집필 도구", "Writing tools")}
          corner={<SceneSwitch label={bt("이야기 만들기", "Story making")} items={[
            { id: "write", label: bt("글 쓰기", "Write"), icon: PenLine, active: true },
            { id: "comic", label: bt("코믹 제작 열기", "Open comic creator"), icon: BookOpen, to: "/studio/compose/new" },
            { id: "images", label: bt("이미지·페이지 도구", "Image and page tools"), icon: ImageIcon, to: "/studio/compose/new?tools=images" },
          ]} />}
          moreLabel={bt("더보기", "More")}
          more={[
            { id: "ai", label: bt("AI 도우미", "AI helper"), icon: Compass, to: "/studio/ai-lab" },
            { id: "settings", label: bt("AI 연결과 비용 설정 확인", "Check AI connection and cost settings"), icon: Coins, to: "/studio/ai-settings" },
          ]}
        />
        <AtelierPageVisualHero
          {...storyHero}
          testId="story-tools-desk-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={ko}
              heroPreview={{ src: storyHero.imageSrc, alt: storyHero.imageAlt }}
              audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[3]}
              visualCard={NOTEBOOKLM_ATLAS_INFOGRAPHICS_4[3]}
              testIdPrefix="story-tools-media"
            />
          }
        />
      </>}
      {!embedded && <StoryToolsPacingAudioStrip />}
      <div className="grid min-w-0 gap-8 lg:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <section aria-labelledby={pickerHeading} className="space-y-2">
            <h2 id={pickerHeading} className="sr-only">{bt("작성할 도구 선택", "Choose a writing tool")}</h2>
            <label className="block space-y-1.5 text-sm font-semibold text-fg">
              <span>{bt("집필 프리셋", "Writing preset")}</span>
              <select className={STORY_TOOL_CONTROL_CLASS} disabled={busy || !filtered.length}
                value={filtered.some((preset) => preset.id === definition.id) ? definition.id : ""}
                onChange={(event) => selectTool(event.target.value)}>
                <option value="" disabled>{bt("찾은 것 중에서 고르세요", "Choose from the matches")}</option>
                {filtered.map((preset) => <option key={preset.id} value={preset.id}>{bt(preset.nameKo, preset.nameEn)}</option>)}
              </select>
            </label>
            <details className="border-b border-line">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg-2">
                {bt(`${STORY_TOOL_PRESETS.length}가지 중 찾기`, `Find among ${STORY_TOOL_PRESETS.length}`)}
                {filtered.length < STORY_TOOL_PRESETS.length ? ` · ${filtered.length}` : ""}
              </summary>
              <div className="grid gap-3 pb-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm font-semibold text-fg">
                  <span>{bt("도구 검색", "Search tools")}</span>
                  <input className={STORY_TOOL_CONTROL_CLASS} type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
                <label className="block space-y-1.5 text-sm font-semibold text-fg">
                  <span>{bt("작업 분류", "Category")}</span>
                  <select className={STORY_TOOL_CONTROL_CLASS} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                    <option value="all">{bt(`전체 ${STORY_TOOL_PRESETS.length}개`, `All ${STORY_TOOL_PRESETS.length} tools`)}</option>
                    {STORY_TOOL_CATEGORIES.map((category) => <option key={category.id} value={category.id}>
                      {bt(category.nameKo, category.nameEn)} ({STORY_TOOL_PRESETS.filter((preset) => preset.categoryId === category.id).length})
                    </option>)}
                  </select>
                </label>
              </div>
            </details>
            {!filtered.length && <p role="status" className="text-sm text-fg-2">{bt("검색어 또는 분류를 바꿔 주세요.", "Try another search or category.")}</p>}
          </section>
          <form noValidate aria-label={bt(definition.nameKo, definition.nameEn)} className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            void runner.run(definition.id, { values, language });
          }}>
            <PageExtra>
              <p className="m-0 text-sm leading-relaxed text-fg-2">{bt(definition.descriptionKo, definition.descriptionEn)}</p>
            </PageExtra>
            {requestedId && !getStoryToolDefinition(requestedId) && <p role="alert" className="text-sm text-fg">{bt("요청한 도구를 찾지 못했어요. 사용할 도구를 다시 골라 주세요.", "The requested tool was not found. Choose a writing tool.")}</p>}
            <StudioStoryToolFields definition={definition} values={values} disabled={busy} issues={state.issues}
              onChange={(id, value) => setDrafts((previous) => ({ ...previous, [definition.id]: { ...previous[definition.id], [id]: value } }))}>
              <label className="block space-y-1.5 text-sm font-semibold text-fg">
                <span>{bt("출력 언어", "Output language")}</span>
                <select className={STORY_TOOL_CONTROL_CLASS} disabled={busy} value={language} onChange={(event) => setLanguage(event.target.value)}>
                  {STORY_TOOL_LANGUAGES.map((item) => {
                    const label = bt(item.nameKo, item.nameEn);
                    return <option key={item.id} value={item.id}>{label === item.nativeName ? label : `${item.nativeName} · ${label}`}</option>;
                  })}
                </select>
              </label>
            </StudioStoryToolFields>
            {state.issues.some((issue) => !definition.fields.some((field) => field.id === issue.fieldId)) && <div role="alert" className="text-sm text-fg">
              {state.issues.filter((issue) => !definition.fields.some((field) => field.id === issue.fieldId)).map((issue) => <p key={`${issue.code}:${issue.fieldId}`}>{bt(issue.messageKo, issue.messageEn)}</p>)}
            </div>}
            {state.error && <p role="alert" className="text-sm leading-relaxed text-fg">{bt(state.error.ko, state.error.en)}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy} className={buttonClass({ className: "h-auto min-h-11 whitespace-normal px-5 py-2" })}>
                {state.phase === "generating" ? bt("AI가 작성 중…", "AI is writing…") : bt("초안 생성", "Generate draft")}
              </button>
              {state.phase === "generating" && <button type="button" className={retryClass} onClick={() => runner.cancel()}>{bt("생성 취소", "Cancel generation")}</button>}
              {!embedded && costLink}
            </div>
          </form>
        </div>
        <div className="min-w-0 space-y-5">
          <StudioStoryToolResult key={state.result?.id ?? "empty"} state={state} runner={runner} currentDraftAction={currentDraftAction} onOpenComposer={() => {
            void runner.prepareCompose().then((href) => { if (href) navigate(href); });
          }} />
          <div className="border-y border-line">
            <button
              type="button"
              aria-expanded={historyExpanded}
              onClick={() => setHistoryOpen((current) => !current)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 py-2 text-left text-base font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span id={historyHeading}>{bt("최근 쓴 글", "Recent drafts")}</span>
              <span className="text-sm font-semibold tabular-nums text-fg-2">{state.history.length + state.legacyHistory.length}</span>
            </button>
            <div role="group" aria-labelledby={historyHeading} className={historyExpanded ? "space-y-3 pb-4" : "hidden"}>
            <p className="m-0 text-sm text-fg-2">{signedIn ? bt("이 기기에 계정별로 10개까지 남아요.", "Up to 10 per account stay on this device.") : bt("이 기기에 10개까지 남아요.", "Up to 10 stay on this device.")}</p>
            {state.historyError && <div role="alert" className="space-y-2 text-sm leading-relaxed text-fg">
              <p>{bt(state.historyError.ko, state.historyError.en)}</p>
              <div className="flex flex-wrap gap-2">
                {state.result && !state.historySaved && <button type="button" disabled={state.historySaving} className={retryClass} onClick={() => { void runner.retryHistorySave(); }}>{bt("기록 저장만 다시 시도", "Retry saving history only")}</button>}
                <button type="button" disabled={state.historyLoading || state.historySaving} className={retryClass} onClick={() => { void runner.loadHistory(); }}>{bt("기록 읽기 다시 시도", "Retry reading history")}</button>
              </div>
            </div>}
            {state.historyLoading || state.legacyHistoryStatus === "loading" ? <p role="status" className="text-sm text-fg-2">{bt("기기 기록을 읽는 중…", "Reading device history…")}</p>
              : !state.historyError && state.legacyHistoryStatus === "ready" && state.history.length === 0 && state.legacyHistory.length === 0
                && <p className="text-sm text-fg-2">{bt("아직 쓴 글이 없어요.", "No saved generation history yet.")}</p>}
            <ol className="space-y-2">
              {state.history.map((entry) => {
                const tool = getStoryToolDefinition(entry.input.presetId);
                return <li key={entry.id}><button type="button" disabled={busy || !tool} onClick={() => restoreHistory(entry.id)}
                  className="min-h-11 w-full rounded-xl border border-line px-3 py-2 text-left text-sm text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent">
                  <span className="block font-semibold">{tool ? bt(tool.nameKo, tool.nameEn) : entry.input.presetId}</span>
                  <span className="block text-xs leading-relaxed tabular-nums text-fg-2"><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time> · {entry.input.language} · {entry.model}</span>
                </button></li>;
              })}
            </ol>
            {state.legacyHistoryStatus === "error" && <div role="alert" className="space-y-2 text-sm text-fg">
              <p>{bt("이전 집필 기록을 읽지 못했어요.", "Could not read older writing history.")}</p>
              <button type="button" className={retryClass} onClick={() => { void runner.loadLegacyHistory(); }}>
                {bt("이전 기록 읽기 다시 시도", "Retry reading older history")}
              </button>
            </div>}
            {state.legacyHistory.length > 0 && <div className="space-y-2 border-t border-line pt-3">
              <h3 className="text-sm font-semibold text-fg">{bt("이전 집필 기록 · 읽기 전용", "Older writing history · read only")}</h3>
              <ol className="space-y-2">
                {state.legacyHistory.map(entry => <li key={entry.id}>
                  <details className="min-w-0 rounded-xl border border-line">
                    <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-fg focus-visible:ring-2 focus-visible:ring-accent">
                      <span className="font-semibold">{bt(...entry.title)}</span>{" "}
                      <time className="text-xs tabular-nums text-fg-2" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
                    </summary>
                    <pre className="mx-3 mb-3 whitespace-pre-wrap rounded-lg bg-panel p-3 font-sans text-sm leading-relaxed text-fg [overflow-wrap:anywhere]">{entry.content}</pre>
                  </details>
                </li>)}
              </ol>
            </div>}
            </div>
          </div>
          <StudioEpisodeFormatCompilerCard disabled={busy} seedManuscript={state.draftText} />
        </div>
      </div>
    </Container>
  </Surface>;
}
