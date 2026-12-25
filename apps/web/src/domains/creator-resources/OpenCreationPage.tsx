import { ChevronDown, Database, Download, ExternalLink, Headphones, Link2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import {
  BOARD_LIMIT, BOARD_PREFIX, KIT_FORMATS, OPEN_PROVIDERS, OPEN_TOPICS,
  buildCreationKit, fromExistingResource, openSearchQuery, openSearchUrl,
  parseOpenReferences, readOpenBoard, readOpenCache, saveOpenReference, writeOpenCache,
} from "./open-creation";
import type { KitFormat, OpenProvider, OpenReference } from "./open-creation";
import {
  buildOpenCreationBoardCsv,
  parseKitFormatParam,
  parseOpenProviderParam,
  parseOpenTabParam,
  type OpenCreationTab,
} from "./open-creation-board-csv";
import { readOpenJson } from "./open-creation-transport";
import { ResourceLayout } from "./ResourceLayout";
import "./resource-search.css";
import { TranslatedQueryNotice } from "./TranslatedQueryNotice";
import { useTranslatedResearchQuery } from "./use-translated-research-query";
import { downloadText, useCreatorWorkspace } from "./workspace";

import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { copyText } from "@/shared/lib/copy-text";
import {
  formatI18nTemplate,
  getCurrentUiLocale,
  translateCurrentStaticSourceText,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { MotionEmptyState } from "@/shared/motion-assets";

import { SearchExamples } from "@/shared/components/SearchExamples";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";

const SCOPE = "domains.creator.resources.OpenCreationPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);
const ARCHIVE_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[1];

const PACKS: { title: string; query: string; format: KitFormat; description: string }[] = [
  { title: "한복에서 시작하는 주인공", query: "한복", format: "character", description: "복식의 실루엣·장식에서 캐릭터 단서 찾기" },
  { title: "갑옷 속의 비밀", query: "갑옷", format: "comic", description: "소품 하나로 구성하는 발견과 반전" },
  { title: "도자기가 사는 도시", query: "도자기", format: "world", description: "재질과 형태를 건축·생활양식으로 바꾸기" },
  { title: "작품을 소개하는 15초", query: "풍경", format: "promo", description: "배경·소품·자막을 잇는 홍보 구성안" },
  { title: "하루 한 장 관찰 드로잉", query: "꽃", format: "study", description: "20분 관찰·형태·명암·변형 과제" },
  { title: "작가의 자료 노트", query: "가구", format: "article", description: "비교 포인트와 출처가 있는 큐레이션 초안" },
];

/** 그림 타일에 적는 두세 글자 이름. 긴 제목은 읽어 주는 이름에 남긴다. */
const PACK_LABELS: Readonly<Record<string, string>> = {
  "한복": "한복 주인공",
  "갑옷": "갑옷의 비밀",
  "도자기": "도자기 도시",
  "풍경": "15초 홍보",
  "꽃": "하루 드로잉",
  "가구": "자료 노트",
};

/** 시작 기획별 아트 배정 (디자인 웨이브 7) — 검색어(소재) 기준. 무드 신호일 뿐 자료 데이터가 아니다. */
const FORMAT_SCENE: Readonly<Record<KitFormat, SceneId>> = { comic: "panel", character: "figure", world: "popup", promo: "film", study: "brush", article: "pinboard" };
const PACK_SCENE: Readonly<Record<string, SceneId>> = {
  "한복": "robe",
  "갑옷": "armor",
  "도자기": "teacup",
  "풍경": "filming",
  "꽃": "peony",
  "가구": "note",
};

function ReferenceTile({ item, saved, disabled, toggle, order }: { item: OpenReference; saved: boolean; disabled: boolean; toggle: () => void; order?: number }) {
  const [failed, setFailed] = useState(false);
  return <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
    <div className="relative">
      {item.imageUrl && !failed
        ? <img src={item.imageUrl} alt={item.title} loading="lazy" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="aspect-[4/3] w-full bg-raised object-cover" />
        : <div className="flex aspect-[4/3] items-center justify-center bg-raised px-4 text-center text-sm text-fg-2">{failed ? tx("이미지를 불러오지 못했어요 · 원문에서 확인") : tx("원문 링크로 확인하는 자료")}</div>}
      {order !== undefined ? <span className="absolute left-3 top-3 grid size-8 place-items-center rounded-full bg-accent text-sm font-bold text-on-accent shadow-lg"><span className="sr-only">{tx("보드 순서")} </span>{order}</span> : null}
    </div>
    <div className="flex flex-1 flex-col gap-3 p-4">
      <p className="text-xs font-semibold text-accent">{formatI18nTemplate(tx("{v0} · {v1}"), { v0: OPEN_PROVIDERS.find((provider) => provider.id === item.provider)?.name ?? tx("기존 저장 보드"), v1: item.rights })}</p>
      <h3 className="break-words text-base font-bold">{item.title}</h3>
      <p className="text-xs leading-6 text-fg-2">{item.creator || tx("저작자 원문 확인")}{item.date ? ` · ${item.date}` : ""}</p>
      <details className="break-words text-xs leading-6 text-fg-2"><summary className="flex min-h-11 cursor-pointer items-center py-1 font-medium text-fg">{tx("출처·권리·조회일")}</summary>
        <p>{item.credit || tx("원문의 크레딧을 확인하세요.")}</p><p>{formatI18nTemplate(tx("조회: {v0}"), { v0: item.fetchedAt })}</p>
        <p>{item.rights === "CC0" ? tx("제공처의 공개 이용 표시를 보존해요. 제3자 권리와 최신 원문 조건은 별도 확인하세요.") : tx("참고 링크이며 이미지·본문의 복제 또는 각색 허락을 의미하지 않아요.")}</p>
      </details>
      <div className="mt-auto flex flex-wrap gap-2"><a className={RESOURCE_BUTTON} href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{tx("원문 보기 ↗")}</a><button type="button" className={RESOURCE_BUTTON} disabled={disabled} aria-pressed={saved} onClick={toggle}>{tx(saved ? "보드에서 해제" : "재료 보드에 저장")}</button></div>
    </div>
  </article>;
}

export function OpenCreationPage() {
  const bt = useBilingual("OpenCreationPage");
  const locale = getCurrentUiLocale();
  const isKo = locale.toLowerCase().startsWith("ko");
  const heroCopy = resolveAtelierHorizonHeroLocale("open-creation", locale);
  const [guideAudioOpen, setGuideAudioOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [provider, setProvider] = useState<OpenProvider>(() => parseOpenProviderParam(searchParams.get("provider")));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [submittedQuery, setSubmittedQuery] = useState("");
  // 자체 사전(openSearchQuery)이 1차 변환을 맡고, 공용 계층은 제출된 검색어에
  // 모델 보강·변환어 직접 수정을 얹는다. wikipedia는 한국어 위키라 변환 제외.
  const translated = useTranslatedResearchQuery(submittedQuery, { enabled: provider !== "wikipedia" });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<OpenReference[]>([]);
  const [resultKey, setResultKey] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [searchError, setSearchError] = useState("");
  const [board, setBoard] = useState<OpenReference[]>([]);
  const [boardReady, setBoardReady] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [tab, setTab] = useState<OpenCreationTab>(() => parseOpenTabParam(searchParams.get("tab")));
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<KitFormat>(() => parseKitFormatParam(searchParams.get("format")));
  const [subject, setSubject] = useState("");
  const [notes, setNotes] = useState("");
  const [output, setOutput] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const controller = useRef<AbortController | null>(null);
  const requestNumber = useRef(0);
  const cooldowns = useRef<Partial<Record<OpenProvider, number>>>({});
  const { workspace, ready: existingReady, error: existingError } = useCreatorWorkspace();

  const syncUrlParams = (patch: { provider?: OpenProvider; tab?: OpenCreationTab; format?: KitFormat; q?: string }) => {
    const nextProvider = patch.provider ?? provider;
    const nextTab = patch.tab ?? tab;
    const nextFormat = patch.format ?? format;
    const nextQuery = patch.q ?? query;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextProvider === "artic") next.delete("provider"); else next.set("provider", nextProvider);
      if (nextTab === "results") next.delete("tab"); else next.set("tab", nextTab);
      if (nextFormat === "comic") next.delete("format"); else next.set("format", nextFormat);
      if (nextQuery.trim()) next.set("q", nextQuery.trim()); else next.delete("q");
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    const sync = () => {
      try { setBoard(readOpenBoard(window.localStorage)); setStorageError(""); setBoardReady(true); }
      catch { setStorageError(tx("브라우저 저장소를 읽을 수 없거나 자료가 손상되었어요. 기존 자료를 덮어쓰지 않아요.")); setBoardReady(false); }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(BOARD_PREFIX)) sync(); };
    sync(); window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("storage", onStorage); requestNumber.current += 1; controller.current?.abort(); };
  }, []);

  const invalidateSearch = () => {
    requestNumber.current += 1; controller.current?.abort(); setPending(false); setResult([]); setResultKey(""); setPage(1); setSearchError(""); setSubmittedQuery("");
    setStatus("");
  };
  const search = async (targetPage = 1, rawQuery: string = query) => {
    let url: string; let effectiveQuery: string;
    try { url = openSearchUrl(provider, rawQuery, targetPage); effectiveQuery = openSearchQuery(provider, rawQuery); }
    catch (cause) { setSearchError(cause instanceof Error ? cause.message : tx("검색어를 확인하세요.")); return; }
    setSubmittedQuery(rawQuery);
    syncUrlParams({ q: rawQuery, tab: "results" });
    const key = `${provider}:${effectiveQuery}:${targetPage}`;
    const id = ++requestNumber.current;
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const timeout = window.setTimeout(() => abort.abort(), 15000);
    setPending(true); setSearchError(""); setResult([]); setResultKey(""); setTab("results"); setCopyStatus("");
    let cached: ReturnType<typeof readOpenCache> = null;
    try {
      try { cached = readOpenCache(window.localStorage, key); } catch { /* Search works with storage disabled. */ }
      if (cached && !cached.stale) {
        setResult(cached.items); setResultKey(key); setPage(targetPage);
        setStatus(formatI18nTemplate(tx("저장된 검색 결과 {v0}개 · 24시간 캐시 · 실제 검색어: {v1}"), { v0: cached.items.length, v1: effectiveQuery })); return;
      }
      const until = cooldowns.current[provider] ?? 0;
      if (until > Date.now()) throw new Error(formatI18nTemplate(tx("제공처 보호를 위해 {v0}초 후 다시 검색하세요."), { v0: Math.ceil((until - Date.now()) / 1000) }));
      cooldowns.current[provider] = Date.now() + 1500;
      setStatus(formatI18nTemplate(tx("자료 확인 중 · 실제 검색어: {v0}"), { v0: effectiveQuery }));
      const response = await fetch(url, { signal: abort.signal, credentials: "omit", mode: "cors", redirect: "error", headers: { Accept: "application/json", ...(provider === "commons" ? { "Api-User-Agent": "ToonStudio/1.0 (https://www.toonstudio.cloud/about/crawler)" } : {}) } });
      if (response.status === 429) {
        const retry = response.headers.get("Retry-After") ?? "";
        const seconds = /^\d+$/u.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000;
        cooldowns.current[provider] = Date.now() + Math.max(60, Number.isFinite(seconds) ? seconds : 60) * 1000;
        throw new Error(tx("제공처의 호출 한도에 도달했어요. 자동 재시도나 유료 전환은 하지 않아요."));
      }
      if (!response.ok) throw new Error(formatI18nTemplate(tx("제공처에 연결하지 못했어요 (HTTP {v0})."), { v0: response.status }));
      const payload = await readOpenJson(response, abort.signal);
      const items = parseOpenReferences(provider, payload);
      if (id !== requestNumber.current) return;
      try { writeOpenCache(window.localStorage, key, items); } catch { /* Optional cache. */ }
      setResult(items); setResultKey(key); setPage(targetPage);
      setStatus(formatI18nTemplate(tx("권리·형식 검사를 통과한 자료 {v0}개 · 실제 검색어: {v1} · 한글 사전 치환이며 AI 번역이 아니에요."), { v0: items.length, v1: effectiveQuery }));
    } catch (cause) {
      if (id !== requestNumber.current) return;
      const message = abort.signal.aborted ? tx("검색 시간이 초과되었어요.") : cause instanceof Error ? cause.message : tx("검색하지 못했어요.");
      if (cached) { setResult(cached.items); setResultKey(key); setPage(targetPage); setStatus(formatI18nTemplate(tx("이전에 저장된 결과예요 · 조회 {v0} · 최신 결과가 아니에요."), { v0: new Date(cached.at).toLocaleString("ko-KR") })); }
      else setStatus(tx("저장 보드·브리프 도구는 외부 검색 서버 없이 사용할 수 있어요."));
      setSearchError(formatI18nTemplate(tx("{v0} {v1}"), { v0: message, v1: cached ? tx("기존 캐시를 표시해요.") : tx("공식 제공처 링크 또는 다른 검색어를 이용하세요.") }));
    } finally { window.clearTimeout(timeout); if (id === requestNumber.current) setPending(false); }
  };
  const exportText = (filename: string, value: string, mime?: string) => {
    try { downloadText(filename, value, mime); setCopyStatus(tx("파일 다운로드를 요청했어요. 브라우저 다운로드 목록을 확인하세요.")); }
    catch { setCopyStatus(tx("파일을 내보내지 못했어요. 초안 텍스트를 선택해 복사하세요. 저장 자료는 삭제하지 않았어요.")); }
  };
  const copyWorkspaceLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/research/open-creation${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    toast(ok ? tx("현재 구성 링크를 복사했어요.") : tx("링크 복사를 지원하지 않는 환경이에요."), { tone: ok ? "success" : "error" });
  };
  const toggleBoard = (item: OpenReference) => {
    try {
      const remove = board.some((saved) => saved.id === item.id);
      const next = saveOpenReference(window.localStorage, item, remove);
      setBoard(next); setStorageError("");
      setSelected((ids) => remove ? ids.filter((id) => id !== item.id) : ids.includes(item.id) || ids.length >= 12 ? ids : [...ids, item.id]);
    } catch (cause) { setStorageError(cause instanceof Error ? cause.message : tx("저장하지 못했어요. 브라우저 저장 공간을 확인하세요.")); }
  };
  const existing = workspace.saved.map(fromExistingResource).filter((item): item is OpenReference => item !== null);
  const items = tab === "board" ? board : tab === "existing" ? existing : result;
  const selectedItems = board.filter((item) => selected.includes(item.id)).slice(0, 12);
  const providerInfo = OPEN_PROVIDERS.find((item) => item.id === provider);
  const more: readonly MoreItem[] = [
    { id: "link", label: bt("구성 링크 복사", "Copy setup link"), icon: Link2, onSelect: () => void copyWorkspaceLink() },
    {
      id: "json", label: bt("보드 JSON 백업", "Back up board (JSON)"), icon: Database, disabled: !board.length,
      onSelect: () => exportText("toonstudio-material-board.json", JSON.stringify({ version: 1, items: board }, null, 2), "application/json;charset=utf-8"),
    },
    {
      id: "csv", label: bt("보드 출처 CSV", "Board credits (CSV)"), icon: Download, disabled: !board.length,
      onSelect: () => exportText("toonstudio-material-board-sources.csv", buildOpenCreationBoardCsv(board, selected), "text/csv;charset=utf-8"),
    },
    ...(providerInfo?.url ? [{ id: "official", label: bt("제공처 공식 안내", "Source website"), icon: ExternalLink, href: providerInfo.url }] : []),
  ];
  const starting = tab === "results" && !submittedQuery && !resultKey && !searchError && !pending;
  return <ResourceLayout title={bt("무료 재료", "Free material")} more={more} intro={tx("공개 자료를 찾아 나만의 재료 보드에 모으고, 출처가 있는 콘티·설정집·연습 과제를 만드세요. API 키·유료 AI·추가 서버 없이 동작하는 로컬 제작 도구예요.")}>
    <AtelierPageVisualHero
      {...heroCopy}
      disclosureCount={3}
      testId="open-creation-hero"
      actions={ARCHIVE_AUDIO_GUIDE ? (
        <div className="flex w-full flex-col gap-2">
          <button
            type="button"
            data-testid="open-creation-guide-audio-toggle"
            aria-pressed={guideAudioOpen}
            onClick={() => setGuideAudioOpen((open) => !open)}
            className={`inline-flex min-h-11 min-w-11 w-fit items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
              guideAudioOpen
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
            }`}
          >
            {guideAudioOpen ? <X size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
            <span>{guideAudioOpen ? tx("오디오 브리핑 닫기") : tx("한국어 오디오 브리핑 듣기")}</span>
          </button>
          {guideAudioOpen ? (
            <div className="grid gap-1.5 rounded-xl border border-line bg-panel p-2.5">
              <p className="m-0 text-xs font-semibold text-fg [word-break:keep-all]">
                {isKo ? ARCHIVE_AUDIO_GUIDE.titleKo : ARCHIVE_AUDIO_GUIDE.titleEn}
              </p>
              <audio
                data-testid="open-creation-guide-audio-player"
                controls
                preload="none"
                src={ARCHIVE_AUDIO_GUIDE.src}
                aria-label={isKo ? ARCHIVE_AUDIO_GUIDE.titleKo : ARCHIVE_AUDIO_GUIDE.titleEn}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={ARCHIVE_AUDIO_GUIDE.captionsSrc}
                  srcLang="ko"
                  label={tx("한국어 자막")}
                  default
                />
              </audio>
            </div>
          ) : null}
        </div>
      ) : undefined}
    >
      <p className="m-0 [word-break:keep-all]">{formatI18nTemplate(tx("{v0} · {v1}"), { v0: tx(OPEN_PROVIDERS.find((item) => item.id === provider)?.detail ?? ""), v1: tx("한글 추천어는 공개된 로컬 사전으로 치환하며, 지원하지 않는 단어는 그대로 검색해요.") })}</p>
      <p className="m-0 [word-break:keep-all]">{tx("유료 모델 대신 6종의 구성 규칙을 사용해요. 사실·각색·이미지·영상 자체를 자동 생성하지 않아요. 입력 중인 메모와 초안은 자동 저장되지 않으니 파일로 내보내세요.")}</p>
      <p className="m-0 [word-break:keep-all]">{tx("신규 외부 API 사용료와 생성형 모델 비용은 없어요. 기존 호스팅·도메인·전송량의 비용과 무료 한도는 별도예요. 호출 한도 초과 시 자동 업그레이드·유료 대체·우회 호출을 하지 않아요.")}</p>
    </AtelierPageVisualHero>
    <form role="search" aria-label={tx("무료 자료 검색")} className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void search(); }}>
      <SearchExamples className="open-material-search" filled={query.trim().length > 0} submitLabel={tx("무료 자료 검색")} disabled={pending}
        examples={OPEN_TOPICS.map((topic) => ({ label: tx(topic), onPick: () => { invalidateSearch(); setQuery(topic); syncUrlParams({ q: topic }); } }))}>
        <label className="sr-only" htmlFor="open-material-query">{tx("찾을 소재")}</label>
        <input id="open-material-query" className={RESOURCE_INPUT} type="search" onKeyDown={(event) => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} value={query} required minLength={1} maxLength={80} placeholder={tx("한복, 갑옷, 도자기, architecture…")} onChange={(event) => { invalidateSearch(); setQuery(event.target.value); }} />
      </SearchExamples>
      <details className="resource-refine">
        <summary>{tx(providerInfo?.name ?? "")}<ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="grid gap-3">
          <label className="text-sm font-semibold sm:max-w-xs">{tx("무료 제공처")}<select className={`${RESOURCE_INPUT} mt-2`} value={provider} onChange={(event) => { const nextProvider = event.target.value as OpenProvider; invalidateSearch(); setProvider(nextProvider); syncUrlParams({ provider: nextProvider }); }}>{OPEN_PROVIDERS.map((item) => <option key={item.id} value={item.id}>{tx(item.name)}</option>)}</select></label>
        </div>
      </details>
    </form>
    <PageExtra><p className="m-0 text-sm leading-6 text-fg-2">{tx("검색할 때만 선택한 제공처 한 곳에 연결해요.")}</p></PageExtra>
    <div className="resource-segments" role="group" aria-label={tx("자료 보기")} hidden={starting && !board.length && !existing.length}>
      <button type="button" aria-pressed={tab === "results"} onClick={() => { setTab("results"); syncUrlParams({ tab: "results" }); }}>{bt("찾기", "Find")}</button>
      <button type="button" aria-pressed={tab === "board"} aria-label={formatI18nTemplate(tx("재료 보드 {v0}/{v1}"), { v0: board.length, v1: BOARD_LIMIT })} onClick={() => { setTab("board"); syncUrlParams({ tab: "board" }); }}>{bt("재료 보드", "Board")} <span className="tabular-nums">{board.length}</span></button>
      <button type="button" aria-pressed={tab === "existing"} aria-label={formatI18nTemplate(tx("기존 저장 자료 {v0}"), { v0: existing.length })} onClick={() => { setTab("existing"); syncUrlParams({ tab: "existing" }); }}>{bt("저장 자료", "Saved")} <span className="tabular-nums">{existing.length}</span></button>
    </div>
    {starting ? <PictureGrid label={tx("바로 시작하는 콘텐츠 기획")} min="clamp(9rem, 13vw, 15rem)">{PACKS.map((pack) => <PictureTile
      key={pack.title}
      label={tx(PACK_LABELS[pack.query] ?? pack.query)}
      description={`${tx(pack.title)} · ${tx(pack.description)}`}
      scene={PACK_SCENE[pack.query] ?? "stall"}
      onSelect={() => { invalidateSearch(); setQuery(pack.query); setSubject(pack.title); setFormat(pack.format); setTab("results"); syncUrlParams({ q: pack.query, format: pack.format, tab: "results" }); }}
    />)}</PictureGrid> : null}
    <p role="status" className="text-sm leading-6 text-fg-2 empty:hidden">{status}</p>
    {submittedQuery && provider !== "wikipedia" && (
      <TranslatedQueryNotice
        state={translated}
        onApplyOverride={(value) => { setQuery(value); void search(1, value); }}
      />
    )}
    {searchError && <div className="flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-warn">{searchError}</p><button className={RESOURCE_BUTTON} type="button" disabled={pending} onClick={() => void search(page)}>{tx("다시 검색")}</button></div>}
    {storageError && <p role="alert" className="text-sm text-warn">{formatI18nTemplate(tx("{v0} 성공으로 표시하지 않으며, 검색과 초안 내보내기는 계속 사용할 수 있어요."), { v0: storageError })}</p>}
    {tab === "existing" && <p className="text-sm text-fg-2">{existingError || (!existingReady ? tx("기존 저장 보드를 읽고 있어요…") : tx("기존 Met·도서·지원사업 자료를 재료 보드로 복사할 수 있어요. 원래 보드는 변경하지 않아요."))}</p>}
    {pending && tab === "results" && !items.length && <MotionEmptyState kind="loading" title={tx("선택한 제공처에서 무료 자료를 확인하고 있어요")} description={tx("검색 버튼을 눌렀을 때만 연결하며, 검색어는 선택한 제공처 한 곳으로만 전송돼요.")} />}
    {!pending && !starting && !items.length && !(tab === "results" && searchError) && (tab === "board" ? (
      <div className="rounded-3xl border border-dashed border-line bg-panel p-8 text-center">
        <div aria-hidden="true" className="mx-auto grid max-w-md grid-cols-4 gap-2">
          {Array.from({ length: 8 }, (_, index) => <span key={index} className={`rounded-xl border border-dashed border-line bg-raised/60 ${index % 3 === 0 ? "aspect-[3/4]" : "aspect-square"}`} />)}
        </div>
        <h3 className="mt-6 text-lg font-bold">{tx("아직 담은 재료가 없어요")}</h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2">{tx("검색 결과에서 마음에 드는 재료를 보드에 담아 오세요. 담은 순서가 무드보드의 번호 배지가 돼요.")}</p>
      </div>
    ) : <MotionEmptyState
      kind="search"
      title={tx(tab === "results" ? "표시할 자료가 없어요" : "저장된 자료가 없어요")}
      description={tx(tab === "results" ? "검색어를 입력해 검색하거나 다음 페이지·공식 제공처를 확인하세요." : "검색 결과에서 재료 보드에 저장해 보세요.")}
    />)}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy={pending && tab === "results"}>{items.map((item, index) => <ReferenceTile key={item.id} item={item} order={tab === "board" ? index + 1 : undefined} saved={board.some((saved) => saved.id === item.id)} disabled={!boardReady} toggle={() => toggleBoard(item)} />)}</div>
    {tab === "results" && resultKey && <nav className="flex items-center justify-center gap-3" aria-label={tx("무료 자료 검색 페이지")}><button type="button" className={RESOURCE_BUTTON} disabled={pending || page <= 1} onClick={() => void search(page - 1)}>{tx("이전")}</button><span>{formatI18nTemplate(tx("{v0} / 최대 10페이지"), { v0: page })}</span><button type="button" className={RESOURCE_BUTTON} disabled={pending || page >= 10} onClick={() => void search(page + 1)}>{tx("다음 페이지 확인")}</button></nav>}
    <section aria-labelledby="creation-kit-title" className="grid gap-4 border-t border-line pt-6">
      <h2 id="creation-kit-title" className="break-keep text-xl font-bold">{bt("제작 브리프", "Creation brief")}</h2>
      <div className="flex" title={tx(KIT_FORMATS.find((item) => item.id === format)?.detail ?? "")}><MoreMenu
        label={`${bt("브리프 형식", "Brief format")}: ${tx(KIT_FORMATS.find((item) => item.id === format)?.title ?? "")}`}
        text={tx(KIT_FORMATS.find((item) => item.id === format)?.title ?? "")}
        items={KIT_FORMATS.map((item) => ({ id: item.id, label: tx(item.title), scene: FORMAT_SCENE[item.id], active: format === item.id, onSelect: () => { setFormat(item.id); setCopyStatus(""); syncUrlParams({ format: item.id }); } }))}
      /></div>
      <label className="block text-sm font-semibold">{tx("작품·콘텐츠 주제")}<input className={`${RESOURCE_INPUT} mt-2`} value={subject} maxLength={120} placeholder={tx("예: 잊힌 도자기를 고치는 소녀")} onChange={(event) => setSubject(event.target.value)} /></label>
      <SiteDisclosure title={bt("더 적기", "Add more")} badge={2} bodyClassName="grid gap-4">
      <label className="block text-sm font-semibold">{tx("작가 메모 (외부 전송 안 함)")}<textarea className={`${RESOURCE_INPUT} mt-2 min-h-24`} value={notes} maxLength={2000} placeholder={tx("장르, 주인공의 목표, 넣고 싶은 장면…")} onChange={(event) => setNotes(event.target.value)} /></label>
      <fieldset className="space-y-2 [word-break:keep-all]"><legend className="font-semibold">{formatI18nTemplate(tx("브리프에 쓸 자료 {v0}/12"), { v0: selectedItems.length })}</legend><div className="flex flex-wrap gap-2"><button type="button" className={RESOURCE_BUTTON} disabled={!board.length} onClick={() => setSelected(board.slice(0, 12).map((item) => item.id))}>{tx("앞 12개 선택")}</button><button type="button" className={RESOURCE_BUTTON} disabled={!selected.length} onClick={() => setSelected([])}>{tx("선택 해제")}</button></div>
        <div className="grid gap-2 sm:grid-cols-2">{board.map((item) => <label key={item.id} className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg bg-raised p-3 text-sm"><input type="checkbox" className="mt-1" checked={selected.includes(item.id)} disabled={!selected.includes(item.id) && selectedItems.length >= 12} onChange={(event) => setSelected((ids) => event.target.checked ? [...ids.filter((id) => id !== item.id), item.id].slice(0, 12) : ids.filter((id) => id !== item.id))} /><span className="break-words">{item.title}</span></label>)}</div>
      </fieldset>
      </SiteDisclosure>
      {output && <><label className="block text-sm font-semibold">{tx("제작 브리프 (직접 수정 가능)")}<textarea className={`${RESOURCE_INPUT} mt-2 min-h-96 font-mono text-sm`} value={output} maxLength={60000} onChange={(event) => { setOutput(event.target.value); setCopyStatus(""); }} /></label><p className="text-xs text-fg-2">{tx("Studio에는 자료가 자동 삽입되지 않아요. 내보낸 초안을 참고해 새 작업을 시작하세요.")}</p></>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{formatI18nTemplate(tx("선택한 재료 {v0}개"), { v0: selectedItems.length })}</span>
        <button type="button" className={`${RESOURCE_BUTTON} border-accent text-accent`} onClick={() => { setOutput(buildCreationKit(format, subject, notes, selectedItems)); setCopyStatus(tx("초안을 만들었어요. 원문 사실과 권리를 확인한 뒤 편집하세요.")); }}>{tx("무료 제작 브리프 만들기")}</button>
        {output && <><button type="button" className={RESOURCE_BUTTON} onClick={() => exportText("toonstudio-creation-kit.md", output)}>{tx("출처 포함 Markdown 내보내기")}</button><button type="button" className={RESOURCE_BUTTON} onClick={() => { void navigator.clipboard?.writeText(output).then(() => setCopyStatus(tx("초안을 복사했어요.")), () => setCopyStatus(tx("복사를 허용하지 않는 환경이에요. 텍스트를 선택하거나 파일로 내보내세요."))); if (!navigator.clipboard) setCopyStatus(tx("텍스트를 선택하거나 파일로 내보내세요.")); }}>{tx("초안 복사")}</button><Link className={RESOURCE_BUTTON} to="/studio/new">{tx("Studio에서 새 작업")}</Link></>}
      </div>
      <p role="status" className="text-sm text-fg-2 empty:hidden">{copyStatus}</p>
    </section>
    <SiteDisclosure title={bt("이어지는 자료실", "Related rooms")} badge={10}>
      <div className="grid gap-2 text-sm leading-7 text-fg-2">
        <p>{tx("검색어만 선택한 외부 제공처로 전송해요. 작품·작가 메모는 전송하지 않아요. 저장 자료는 이 브라우저에만 보관되며 계정 동기화가 아니에요.")}</p>
        <p>{tx("저장 메타데이터와 브리프는 페이지가 열린 상태에서 오프라인으로도 사용 가능해요. 외부 이미지와 최초 페이지 로딩까지 오프라인을 보장하지 않아요.")}</p>
        <div className="mt-3 flex flex-wrap gap-2 [word-break:keep-all]"><Link className={RESOURCE_BUTTON} to="/research/packs">{tx("12개 장면 팩으로 연습하기")}</Link><Link className={RESOURCE_BUTTON} to="/insights/resources">{bt("출처·연동 안내", "Sources & integrations")}</Link><Link className={RESOURCE_BUTTON} to="/research/assets">{tx("기존 Met 자료 검색")}</Link><Link className={RESOURCE_BUTTON} to="/research/books">{tx("도서·판본 검색")}</Link><Link className={RESOURCE_BUTTON} to="/research/3d-assets">{bt("무료 3D·조명 배경", "Free 3D & lighting")}</Link><Link className={RESOURCE_BUTTON} to="/research/material-assets">{bt("3D·질감 소재", "3D & texture materials")}</Link><Link className={RESOURCE_BUTTON} to="/research/space-assets">{tx("우주·과학 자료")}</Link><Link className={RESOURCE_BUTTON} to="/research/vam">{tx("복식·디자인 고증")}</Link><Link className={RESOURCE_BUTTON} to="/research/fonts">{tx("폰트 매처")}</Link><Link className={RESOURCE_BUTTON} to="/opportunities">{tx("지원사업 찾기")}</Link></div>
      </div>
    </SiteDisclosure>
  </ResourceLayout>;
}
