import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowDownToLine,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Search,
  Compass,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import Link from "@/shared/navigation/router-link";

import { fetchReferenceResult } from "./reference-api";
import { clearReferenceDraft, readReferenceDrafts } from "./reference-drafts";
import {
  REFERENCE_ERROR_MESSAGE_KEYS, REFERENCE_FIELD_LABEL_KEYS, REFERENCE_GUIDE_SECTIONS, REFERENCE_JOURNEY_STEPS,
  REFERENCE_METADATA_FIELDS, REFERENCE_METADATA_LABEL_KEYS, REFERENCE_NOTICE_KEYS, REFERENCE_VIEW_TAB_KEYS, REFERENCE_VIEWS,
} from "./reference-i18n";
import { mutateReferenceNotes, readReferenceNotes, referenceCitation, referenceNotesBackup, referenceNotesMarkdown, REFERENCE_STORAGE_KEY } from "./reference-storage";
import { ReferenceImport } from "./ReferenceImport";
import { ReferenceNoteEditor } from "./ReferenceNoteEditor";

import type { ReferenceNotice, ReferenceView } from "./reference-i18n";
import type { ReferenceMutation, ReferenceMutationFailure, ReferenceMutationResult, ReferenceNote } from "./reference-storage";
import type { CommitReference } from "./ReferenceNoteEditor";
import type { ReferenceField, ReferenceItem, ReferenceQuery, ReferenceResult, ReferenceErrorCode } from "@/shared/lib/kmas-reference";
import type { FormEvent } from "react";

import { ATELIER_HORIZON_PAGE_HEROES_24 } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { LoadingState } from "@/shared/components/LoadingState";
import { isReferenceField, parseReferenceQuery, ReferenceError, referenceSearchParams } from "@/shared/lib/kmas-reference";
import { apiPath } from "@/platform/api";

import "./reference.css";
import { formatNumber } from "@/shared/lib/format";

const FIELDS: ReferenceField[] = ["title", "illustrator", "writer", "publisher", "platform", "isbn"];
const GUIDE_URL = "https://www.kmas.or.kr/guide/openapi";
const RECENT_REFERENCE_STORAGE_KEY = "toonstudio:reference:recent-queries";
const MAX_RECENT_REFERENCE_QUERIES = 6;
const REFERENCE_HERO = ATELIER_HORIZON_PAGE_HEROES_24["catalog-references"];
type OpenReference = (item: ReferenceItem, trigger: HTMLButtonElement, fromNotes?: boolean) => void;
export type ReferenceNoteSortMode = "recent" | "title" | "publisher";

export interface RecentReferenceSearch {
  readonly field: ReferenceField;
  readonly q: string;
}

function readRecentReferenceSearches(): RecentReferenceSearch[] {
  try {
    const raw = window.sessionStorage.getItem(RECENT_REFERENCE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RecentReferenceSearch =>
          typeof entry === "object"
          && entry !== null
          && isReferenceField((entry as { field?: unknown }).field as string | null)
          && typeof (entry as { q?: unknown }).q === "string"
          && (entry as { q: string }).q.trim().length > 0,
      )
      .slice(0, MAX_RECENT_REFERENCE_QUERIES);
  } catch {
    return [];
  }
}

function writeRecentReferenceSearches(entries: readonly RecentReferenceSearch[]): void {
  try {
    if (entries.length === 0) {
      window.sessionStorage.removeItem(RECENT_REFERENCE_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(RECENT_REFERENCE_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_RECENT_REFERENCE_QUERIES)));
    }
  } catch {
    // sessionStorage 제한 환경에서도 검색 동작을 막지 않는다.
  }
}

function parseNoteSortMode(raw: string | null): ReferenceNoteSortMode {
  return raw === "title" || raw === "publisher" ? raw : "recent";
}

/** 빈 상태 키 비주얼 — AI 생성 일러스트(`/images/empty-*.webp`). 장식용. */
function RefEmptyArt({ art }: { art: "search" | "library" }) {
  return (
    <img
      src={art === "search" ? "/images/empty-search.webp" : "/images/empty-library.webp"}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      className="ref-empty-art"
    />
  );
}

function ErrorNotice({ code, retry }: { code: ReferenceErrorCode; retry?: () => void }) {
  const t = useT();
  return <div className="ref-notice ref-error" role="alert">
    <h3>{t("ref.errorTitle")}</h3><p>{t(REFERENCE_ERROR_MESSAGE_KEYS[code])}</p>
    <div className="ref-actions">
      {retry && code !== "KMAS_NOT_CONFIGURED" && <button type="button" className="ref-button min-h-11" onClick={retry}>{t("ref.retry")}</button>}
      <a className="ref-text-link inline-flex min-h-11 items-center gap-1" href={GUIDE_URL} target="_blank" rel="noopener noreferrer">{t("ref.officialGuide")} <ExternalLink size={14} /></a>
    </div>
  </div>;
}

function SearchForm({
  field,
  q,
  recentSearches,
  onSearch,
  onClearRecent,
}: {
  field: ReferenceField;
  q: string;
  recentSearches: readonly RecentReferenceSearch[];
  onSearch: (field: ReferenceField, q: string) => void;
  onClearRecent: () => void;
}) {
  const t = useT();
  const bt = useBilingual("domains.catalog.references.ReferencePage");
  const [draftField, setDraftField] = useState(field);
  const [draft, setDraft] = useState(q);
  // Keep the controlled draft in sync when popstate / setSearchParams restores q from the URL.
  useEffect(() => {
    setDraftField(field);
    setDraft(q);
  }, [field, q]);
  useEffect(() => {
    // Back can cancel a pending Router transition before q ever changes. In that case the
    // current form stays mounted with the next search's draft, so restore from the popped URL.
    const restoreHistoryDraft = () => {
      const params = new URLSearchParams(window.location.search);
      const restoredField = params.get("field");
      setDraftField(isReferenceField(restoredField) ? restoredField : "title");
      setDraft(params.get("q") ?? "");
    };
    window.addEventListener("popstate", restoreHistoryDraft);
    return () => window.removeEventListener("popstate", restoreHistoryDraft);
  }, []);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSearch(draftField, draft);
  };
  return <section className="ref-search-section" aria-labelledby="ref-search-heading">
    <h2 id="ref-search-heading">{t("ref.searchTitle")}</h2>
    <form className="ref-search-form" onSubmit={submit}>
      <label className="ref-field-select"><span>{t("ref.field")}</span>
        <select value={draftField} onChange={(event) => { if (isReferenceField(event.target.value)) setDraftField(event.target.value); }}>
          {FIELDS.map((value) => <option key={value} value={value}>{t(REFERENCE_FIELD_LABEL_KEYS[value])}</option>)}
        </select>
      </label>
      <label className="ref-search-input"><span>{t("ref.query")}</span>
        <input name="q" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={120} required
          type="search" autoComplete="off" placeholder={t("ref.placeholder")} aria-describedby="ref-search-help" />
      </label>
      <button type="submit" className="ref-button ref-primary min-h-11"><Search size={18} aria-hidden="true" />{t("ref.search")}</button>
    </form>
    <p className="ref-small" id="ref-search-help">{t("ref.searchHelp")}</p>
    <div className="ref-suggestions"><span>{t("ref.suggestion")}</span>
      <button type="button" className="min-h-11" onClick={() => onSearch("title", "원피스")}>{t("ref.suggestionTitle")}</button>
      <button type="button" className="min-h-11" onClick={() => onSearch("publisher", "대원씨아이")}>{t("ref.suggestionPublisher")}</button>
      <button type="button" className="min-h-11" onClick={() => onSearch("platform", "네이버웹툰")}>{t("ref.suggestionPlatform")}</button>
    </div>
    {recentSearches.length > 0 && (
      <div
        data-testid="reference-recent-searches"
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        <span className="inline-flex items-center gap-1 text-xs text-fg-3">
          <Clock size={13} aria-hidden="true" />
          {bt("최근 검색", "Recent searches")}
        </span>
        {recentSearches.map((entry, idx) => (
          <button
            key={`${entry.field}:${entry.q}`}
            type="button"
            data-testid={`reference-recent-chip-${idx}`}
            onClick={() => onSearch(entry.field, entry.q)}
            className="ref-button min-h-11 text-xs"
          >
            {`${entry.q} · ${t(REFERENCE_FIELD_LABEL_KEYS[entry.field])}`}
          </button>
        ))}
        <button
          type="button"
          data-testid="reference-clear-recent-btn"
          onClick={onClearRecent}
          className="ref-button min-h-11 text-xs"
        >
          <Trash2 size={13} aria-hidden="true" />
          {bt("최근 기록 비우기", "Clear recent")}
        </button>
      </div>
    )}
  </section>;
}

function ReferenceCard({ item, index, saved, onSave, onOpen }: {
  item: ReferenceItem; index: number; saved: boolean; onSave: (item: ReferenceItem) => void; onOpen: OpenReference;
}) {
  const t = useT();
  return <article className="ref-card">
    <div className="ref-card-index"><span>{String(index + 1).padStart(2, "0")}</span><span>{item.genre || "KMAS"}</span>
      <button type="button" className="ref-icon-button min-h-11 min-w-11" data-saved={saved || undefined}
        aria-label={`${t(saved ? "ref.detail" : "ref.save")}: ${item.title}`}
        onClick={(event) => saved ? onOpen(item, event.currentTarget) : onSave(item)}>
        <Bookmark size={19} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </div>
    <button type="button" className="ref-card-main" aria-label={`${t("ref.detail")}: ${item.title}`}
      onClick={(event) => onOpen(item, event.currentTarget)}>
      <h3>{item.title}</h3>{item.subtitle && <p className="ref-subtitle">{item.subtitle}</p>}
      <p className="ref-card-creators">{[item.writer, item.illustrator].filter((value, i, all) => value && all.indexOf(value) === i).join(" · ") || t("ref.missing")}</p>
      <span className="ref-card-detail">{t("ref.detail")}<ArrowRight size={16} aria-hidden="true" /></span>
    </button>
    <div className="ref-card-footer"><span>{item.publisher || item.platform || t("ref.missing")}</span>{item.age && <span>{item.age}</span>}</div>
  </article>;
}

type SearchState = { kind: "loading" } | { kind: "error"; code: ReferenceErrorCode } | { kind: "success"; data: ReferenceResult };
function SearchResults({ query, notes, onSave, onOpen, onPage }: {
  query: ReferenceQuery; notes: ReferenceNote[]; onSave: (item: ReferenceItem) => void; onOpen: OpenReference; onPage: (page: number) => void;
}) {
  const t = useT();
  const bt = useBilingual("domains.catalog.references.ReferencePage");
  const [state, setState] = useState<SearchState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const { field, q, page } = query;
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 12_000);
    const run = async () => {
      try {
        const data = await fetchReferenceResult(apiPath("/api/kmas/references"), { field, q, page }, controller.signal);
        if (active) setState({ kind: "success", data });
      } catch (error) {
        if (active) setState({ kind: "error", code: controller.signal.aborted ? "KMAS_TIMEOUT" : error instanceof ReferenceError ? error.code : "KMAS_UNAVAILABLE" });
      } finally {
        clearTimeout(timer);
      }
    };
    void run();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [field, q, page, attempt]);

  if (state.kind === "loading") return <section className="ref-result-section" aria-busy="true" aria-label={t("ref.results")}>
    <LoadingState variant="cards" cardCount={6} label={t("ref.loading")} />
  </section>;
  if (state.kind === "error") return <ErrorNotice code={state.code} retry={() => { setState({ kind: "loading" }); setAttempt((value) => value + 1); }} />;
  const { data } = state;
  const pageText = `${t("ref.page")} ${page}`;
  return <section className="ref-result-section" aria-labelledby="ref-results-heading">
    <header className="ref-results-header"><div><p className="ref-eyebrow">{bt("검색 색인", "SEARCH INDEX")}</p>
      <h2 id="ref-results-heading">{t("ref.results")} <span className="ref-result-count">{data.total === null ? t("ref.totalUnknown") : `${formatNumber(data.total)} ${t("ref.countUnit")}`}</span></h2>
    </div><span className="ref-small">{pageText}</span></header>
    <p className="ref-small">{t("ref.pageScope")}</p>
    <p className="ref-small" role="status">{data.cached ? t("ref.cache") : t("ref.fetched")} · <time dateTime={data.fetchedAt}>{new Date(data.fetchedAt).toLocaleString()}</time></p>
    {data.items.length ? <div className="ref-grid">{data.items.map((item, index) => <ReferenceCard key={item.id} item={item} index={index}
      saved={notes.some((entry) => entry.item.id === item.id)} onSave={onSave} onOpen={onOpen} />)}</div>
      : <div className="ref-empty"><BookOpen size={30} aria-hidden="true" /><RefEmptyArt art="search" /><h3>{t("ref.noResults")}</h3><p>{t("ref.noResultsBody")}</p></div>}
    <nav className="ref-pagination" aria-label={t("ref.page")}>
      <button type="button" className="ref-button min-h-11" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={17} />{t("ref.previous")}</button>
      <span className="ref-small">{pageText}</span>
      <button type="button" className="ref-button min-h-11" disabled={!data.hasNext || page >= 1000} onClick={() => onPage(page + 1)}>{t("ref.next")}<ChevronRight size={17} /></button>
    </nav>
  </section>;
}

function ReferenceGuide() {
  const t = useT();
  const bt = useBilingual("domains.catalog.references.ReferenceGuide");
  return <section className="ref-guide" aria-labelledby="ref-guide-heading"><p className="ref-eyebrow">{bt("출처·안내", "SOURCE & METHOD")}</p>
    <h2 id="ref-guide-heading">{t("ref.guideTitle")}</h2>
    {REFERENCE_GUIDE_SECTIONS.map(({ title, body }, index) => <article key={title}>
      <span className="ref-guide-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <div><h3>{t(title)}</h3><p>{t(body)}</p></div>
    </article>)}
    <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className="ref-text-link inline-flex min-h-11 items-center gap-1">{t("ref.officialGuide")}<ExternalLink size={15} /></a>
  </section>;
}

function ReferenceDetails({ item, fromNotes, note, onCommit, onRemove, onNotice, onDirty, onDraftChange, saving }: {
  item: ReferenceItem; fromNotes: boolean; note?: ReferenceNote; onCommit: CommitReference;
  onRemove: (expected: ReferenceNote) => Promise<void>; onNotice: (notice: ReferenceNotice) => void;
  onDirty: (dirty: boolean) => void; onDraftChange: () => void; saving: boolean;
}) {
  const t = useT();
  const bt = useBilingual("domains.catalog.references.ReferenceDetails");
  const [confirmRemove, setConfirmRemove] = useState<ReferenceNote | null>(null);
  const citation = referenceCitation(item);
  const copy = async () => {
    try { await navigator.clipboard.writeText(citation); onNotice("copied"); }
    catch { onNotice("copyFailed"); }
  };
  return <>
    <p className="ref-eyebrow">{bt("만화규장각 레퍼런스", "KMAS / REFERENCE")}</p><Dialog.Title className="ref-dialog-title">{item.title}</Dialog.Title>
    <Dialog.Description className="ref-small">{t("ref.detailsDescription")}</Dialog.Description>
    <dl className="ref-metadata">{REFERENCE_METADATA_FIELDS.map((key) => <div key={key}><dt>{t(REFERENCE_METADATA_LABEL_KEYS[key])}</dt><dd>{item[key] || t("ref.missing")}</dd></div>)}</dl>
    <section className="ref-synopsis"><h3>{t("ref.outline")}</h3><p>{item.outline || t(fromNotes ? "ref.noStoredOutline" : "ref.noOutline")}</p></section>
    <ReferenceNoteEditor key={item.id} item={item} note={note} onCommit={onCommit} onDirty={onDirty} onDraftChange={onDraftChange} saving={saving} />
    <div className="ref-actions"><button type="button" className="ref-button min-h-11" onClick={() => { void copy(); }}><Copy size={16} />{t("ref.copy")}</button>
      {note && <button type="button" className="ref-button ref-danger min-h-11" disabled={saving} onClick={() => { if (confirmRemove) { void onRemove(confirmRemove); } else if (note) setConfirmRemove(note); }}>{t(confirmRemove ? "ref.confirmRemove" : "ref.remove")}</button>}
      {confirmRemove && <button type="button" className="ref-button min-h-11" onClick={() => setConfirmRemove(null)}>{t("ref.cancel")}</button>}
    </div>
    <p className="ref-citation">{citation}</p>
  </>;
}

export function ReferencePage() {
  const t = useT();
  const bt = useBilingual("domains.catalog.references.ReferencePage");
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [storage, setStorage] = useState(readReferenceNotes);
  const [draftStorage, setDraftStorage] = useState(readReferenceDrafts);
  const [recentSearches, setRecentSearches] = useState<RecentReferenceSearch[]>(() => readRecentReferenceSearches());
  const [urlCopied, setUrlCopied] = useState(false);
  const refreshDrafts = useCallback(() => setDraftStorage(readReferenceDrafts()), []);
  const [notice, setNotice] = useState<ReferenceNotice | null>(null);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<{ item: ReferenceItem; fromNotes: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [pendingWrites, setPendingWrites] = useState(0);
  const saving = pendingWrites > 0;
  const [dirty, setDirty] = useState(false);
  const view = params.get("view") === "notes" ? "notes" : params.get("view") === "guide" ? "guide" : "search";
  const noteSort = parseNoteSortMode(params.get("notesSort"));
  const noteGenre = params.get("notesGenre") ?? "all";
  const field = isReferenceField(params.get("field")) ? params.get("field") as ReferenceField : "title";
  const q = params.get("q") ?? "";
  let query: ReferenceQuery | null = null;
  let invalid = false;
  if (params.has("q")) {
    try { query = parseReferenceQuery({ field: params.get("field") ?? "title", q, page: params.get("page") ?? "1" }); }
    catch { invalid = true; }
  }
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === REFERENCE_STORAGE_KEY || event.key === null) {
        const next = readReferenceNotes();
        setStorage((previous) => next.unavailable ? { ...previous, unavailable: true } : next);
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const search = (nextField: ReferenceField, nextQ: string) => {
    const trimmed = nextQ.trim();
    if (trimmed.length > 0) {
      setRecentSearches((prev) => {
        const deduped = [
          { field: nextField, q: trimmed },
          ...prev.filter((entry) => !(entry.field === nextField && entry.q === trimmed)),
        ].slice(0, MAX_RECENT_REFERENCE_QUERIES);
        writeRecentReferenceSearches(deduped);
        return deduped;
      });
    }
    setParams({ field: nextField, q: trimmed, page: "1" });
  };
  const clearRecentSearches = () => {
    writeRecentReferenceSearches([]);
    setRecentSearches([]);
  };
  const switchView = (nextView: ReferenceView) => {
    const next = new URLSearchParams(params);
    if (nextView === "search") next.delete("view"); else next.set("view", nextView);
    setParams(next);
  };
  const updateNoteSort = (nextSort: ReferenceNoteSortMode) => {
    const next = new URLSearchParams(params);
    if (nextSort === "recent") next.delete("notesSort"); else next.set("notesSort", nextSort);
    setParams(next, { replace: true });
  };
  const updateNoteGenre = (nextGenre: string) => {
    const next = new URLSearchParams(params);
    if (nextGenre === "all") next.delete("notesGenre"); else next.set("notesGenre", nextGenre);
    setParams(next, { replace: true });
  };
  const copyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}`);
      setUrlCopied(true);
      window.setTimeout(() => setUrlCopied(false), 1800);
    } catch {
      setUrlCopied(false);
    }
  };
  useEffect(() => {
    if (!dirty) return;
    const preventLoss = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, [dirty]);

  const runMutation = async (mutation: ReferenceMutation, success: ReferenceNotice): Promise<ReferenceMutationResult> => {
    setPendingWrites((count) => count + 1);
    const result = await mutateReferenceNotes(mutation);
    setPendingWrites((count) => count - 1);
    if (result.ok) {
      const latest = readReferenceNotes();
      setStorage(latest.unavailable ? { notes: result.notes, unavailable: true } : latest);
      setNotice(success);
    } else {
      if (result.notes) setStorage({ notes: result.notes, unavailable: false });
      else if (result.reason === "storage") setStorage((previous) => ({ ...previous, unavailable: true }));
      const message: Record<ReferenceMutationFailure, ReferenceNotice> = {
        conflict: "noteConflict", storage: "storageWriteWarning", limit: "limit", unsupported: "lockUnavailable", invalid: "invalidBackup",
      };
      setNotice(message[result.reason]);
    }
    return result;
  };
  const commit: CommitReference = async (item, text, expected) => {
    const result = await runMutation({ kind: "save", item, note: text, expected }, expected ? "noteSavedNotice" : "savedNotice");
    return result.ok ? result.notes.find((entry) => entry.item.id === item.id) ?? null : null;
  };
  const remove = async (expected: ReferenceNote) => {
    const result = await runMutation({ kind: "remove", id: expected.item.id, expected }, "removedNotice");
    if (result.ok) {
      const cleared = clearReferenceDraft(expected.item.id);
      refreshDrafts();
      if (!cleared.ok) setNotice("draftCleanupFailed");
      setSelected(null); setDirty(false);
    }
  };
  const open: OpenReference = (item, trigger, fromNotes = false) => {
    triggerRef.current = trigger;
    setNotice(null);
    setSelected({ item, fromNotes });
  };
  const exportNotes = (format: "markdown" | "json" = "markdown") => {
    try {
      const content = format === "json" ? referenceNotesBackup(storage.notes) : referenceNotesMarkdown(storage.notes);
      const blob = new Blob([content], { type: format === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `toonstudio-reference-notes-${new Date().toISOString().slice(0, 10)}.${format === "json" ? "json" : "md"}`;
      document.body.append(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setNotice("exportFailed"); }
  };
  const closeDetails = () => {
    // 저장 중 닫기는 조용히 무시하면 고장처럼 보인다 — 왜 안 닫히는지 공지로 남긴다.
    if (saving) {
      setNotice("savingCloseBlocked");
      return;
    }
    if (dirty && !window.confirm(t("ref.unsavedClose"))) return;
    setSelected(null);
    setDirty(false);
  };

  const availableNoteGenres = useMemo(() => {
    const set = new Set<string>();
    for (const entry of storage.notes) {
      const g = (entry.item.genre || "KMAS").trim();
      if (g) set.add(g);
    }
    return Array.from(set);
  }, [storage.notes]);

  const filtered = useMemo(() => {
    const needle = filter.toLocaleLowerCase();
    const matched = storage.notes.filter(({ item, note }) => {
      const itemGenre = (item.genre || "KMAS").trim();
      if (noteGenre !== "all" && itemGenre !== noteGenre) return false;
      return `${item.title} ${item.writer} ${item.illustrator} ${item.publisher} ${note}`
        .toLocaleLowerCase()
        .includes(needle);
    });
    const sorted = [...matched];
    if (noteSort === "title") {
      sorted.sort((a, b) => a.item.title.localeCompare(b.item.title, "ko"));
    } else if (noteSort === "publisher") {
      sorted.sort((a, b) =>
        (a.item.publisher || a.item.platform || "").localeCompare(
          b.item.publisher || b.item.platform || "",
          "ko",
        ),
      );
    } else {
      sorted.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
    }
    return sorted;
  }, [filter, noteGenre, noteSort, storage.notes]);

  const copyAllFilteredCitations = async () => {
    if (filtered.length === 0) return;
    const text = filtered.map((entry) => referenceCitation(entry.item)).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("copied");
    } catch {
      setNotice("copyFailed");
    }
  };

  return <div className="ref-library">
    <header className="ref-hero"><div className="col-span-full">
      <div className="ref-hero-top"><span className="ref-source-badge"><BookOpen size={15} aria-hidden="true" />{t("ref.source")}</span><span className="ref-eyebrow">{t("ref.eyebrow")}</span></div>
      <h1>{t("ref.title")}<br /><span>{t("ref.titleAccent")}</span></h1>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Link href="/studio" className="ref-text-link inline-flex min-h-11 items-center gap-1">{t("ref.studio")}<ArrowRight size={17} aria-hidden="true" /></Link>
        <Link
          href="/studio?tool=fresh-ideas"
          data-testid="reference-fresh-ideas-link"
          className="ref-text-link inline-flex min-h-11 items-center gap-1"
        >
          <Compass size={15} aria-hidden="true" />
          {bt("새 각도 발상실로 연결", "Remix in Fresh Ideas")}
        </Link>
        <button
          type="button"
          data-testid="reference-copy-url-btn"
          onClick={() => { void copyCurrentUrl(); }}
          className="ref-button min-h-11"
        >
          {urlCopied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
          {urlCopied ? bt("주소 복사됨", "Link copied") : bt("현재 주소 복사", "Copy current link")}
        </button>
      </div>
    </div></header>
    <div className="mb-6">
      <AtelierPageVisualHero
        testId="reference-atelier-visual-hero"
        imageSrc={REFERENCE_HERO.src}
        imageAlt={bt(REFERENCE_HERO.altKo, REFERENCE_HERO.altEn)}
        eyebrow={bt(REFERENCE_HERO.eyebrowKo, REFERENCE_HERO.eyebrowEn)}
        title={bt(REFERENCE_HERO.titleKo, REFERENCE_HERO.titleEn)}
        subtitle={bt(REFERENCE_HERO.subtitleKo, REFERENCE_HERO.subtitleEn)}
        chips={REFERENCE_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt(REFERENCE_HERO.disclosureLabelKo, REFERENCE_HERO.disclosureLabelEn)}
        disclosureCount={REFERENCE_JOURNEY_STEPS.length + 1}
      >
        <p className="m-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{t("ref.intro")}</p>
        <aside aria-label={t("ref.journeyTitle")} className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
          <p className="ref-eyebrow m-0 sm:col-span-3">{bt("연구 단계 · 01—03", "FIELD NOTES / 01—03")}</p>
          {REFERENCE_JOURNEY_STEPS.map(({ title, body }, index) => (
            <div key={title} className="flex gap-3">
              <span className="ref-step-number shrink-0" aria-hidden="true">0{index + 1}</span>
              <div className="min-w-0">
                <h3 className="m-0 mb-1 text-xs font-semibold text-fg [word-break:keep-all]">{t(title)}</h3>
                <p className="m-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{t(body)}</p>
              </div>
            </div>
          ))}
        </aside>
      </AtelierPageVisualHero>
    </div>
    <nav className="ref-tabs" aria-label={t("ref.nav")}>
      {REFERENCE_VIEWS.map((key) => <button key={key} type="button" className="min-h-11" aria-current={view === key ? "page" : undefined} onClick={() => switchView(key)}>
        {t(REFERENCE_VIEW_TAB_KEYS[key])}{key === "notes" && <span className="ref-tab-count">{storage.notes.length}</span>}
      </button>)}
    </nav>
    {storage.unavailable && <p className="ref-notice" role="alert">{t("ref.storageWarning")}</p>}
    {notice && !selected && <p className="ref-notice" role="status">{t(REFERENCE_NOTICE_KEYS[notice])}</p>}
    {view === "search" && <>
      <SearchForm
        key={`${field}:${q}`}
        field={field}
        q={q}
        recentSearches={recentSearches}
        onSearch={search}
        onClearRecent={clearRecentSearches}
      />
      {invalid ? <ErrorNotice code="INVALID_QUERY" /> : query ? <SearchResults key={referenceSearchParams(query).toString()} query={query} notes={storage.notes}
        onSave={(item) => { void runMutation({ kind: "bookmark", item }, "savedNotice"); }} onOpen={open} onPage={(page) => { const next = new URLSearchParams(params); next.set("page", String(page)); setParams(next); }} />
        : <section className="ref-empty ref-start"><p className="ref-eyebrow">{t("ref.emptyTag")}</p><BookOpen size={34} aria-hidden="true" /><RefEmptyArt art="search" /><h2>{t("ref.emptyTitle")}</h2><p>{t("ref.emptyBody")}</p></section>}
    </>}
    {view === "notes" && <section className="ref-notebook" aria-labelledby="ref-notes-heading">
      <div className="ref-results-header"><div><p className="ref-eyebrow">{bt("개인 자료 노트", "PERSONAL RESEARCH")}</p><h2 id="ref-notes-heading">{t("ref.notesTitle")}</h2><p className="ref-small">{t("ref.noteHelp")}</p></div>
        <div className="ref-actions">
          <button
            type="button"
            data-testid="reference-copy-all-citations-btn"
            className="ref-button min-h-11"
            disabled={!filtered.length || saving}
            onClick={() => { void copyAllFilteredCitations(); }}
          >
            <Copy size={16} aria-hidden="true" />
            {bt("일괄 출처 복사", "Copy citations")}
          </button>
          <button type="button" className="ref-button min-h-11" disabled={!storage.notes.length || saving} onClick={() => exportNotes()}><ArrowDownToLine size={17} />{t("ref.export")}</button>
          <button type="button" className="ref-button min-h-11" disabled={!storage.notes.length || saving} onClick={() => exportNotes("json")}>{t("ref.backup")}</button>
        </div></div>
      <p className="ref-small">{t("ref.backupHelp")}</p>
      <ReferenceImport current={storage.notes} busy={saving} unavailable={storage.unavailable}
        onImport={(notes) => runMutation({ kind: "import", notes }, "importedNotice")} />
      {draftStorage.drafts.length > 0 && <section className="ref-draft-shelf" aria-labelledby="ref-drafts-heading">
        <h3 id="ref-drafts-heading">{t("ref.draftsTitle")}</h3><p className="ref-small">{t("ref.draftsHelp")}</p>
        <div className="ref-note-list">{draftStorage.drafts.map(({ item, note }) => <article key={item.id}>
          <div><h3>{item.title}</h3><p className="ref-note-preview">{note}</p></div>
          <button type="button" className="ref-button min-h-11" onClick={(event) => open(item, event.currentTarget, true)}
            aria-label={`${t("ref.recoverDraft")}: ${item.title}`}>{t("ref.recoverDraft")}</button>
        </article>)}</div>
      </section>}
      {storage.notes.length > 0 && (
        <div className="space-y-3">
          <label className="ref-notes-filter"><span>{t("ref.notesFilter")}</span><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} maxLength={120} /></label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={bt("연구노트 정렬", "Sort notes")} className="flex flex-wrap items-center gap-1.5">
              {([
                ["recent", bt("최신 저장순", "Latest saved")],
                ["title", bt("제목순", "By title")],
                ["publisher", bt("출판사·플랫폼순", "By publisher")],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`reference-notes-sort-${mode}`}
                  aria-pressed={noteSort === mode}
                  onClick={() => updateNoteSort(mode)}
                  className="ref-button min-h-11 text-xs"
                >
                  {label}
                </button>
              ))}
            </div>
            {availableNoteGenres.length > 1 && (
              <div role="group" aria-label={bt("장르 필터", "Filter by genre")} className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="reference-notes-genre-all"
                  aria-pressed={noteGenre === "all"}
                  onClick={() => updateNoteGenre("all")}
                  className="ref-button min-h-11 text-xs"
                >
                  {bt("전체 장르", "All genres")}
                </button>
                {availableNoteGenres.map((genre) => (
                  <button
                    key={genre}
                    type="button"
                    data-testid={`reference-notes-genre-${genre}`}
                    aria-pressed={noteGenre === genre}
                    onClick={() => updateNoteGenre(genre)}
                    className="ref-button min-h-11 text-xs"
                  >
                    {genre}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {!storage.notes.length ? <div className="ref-empty"><Bookmark size={30} aria-hidden="true" /><RefEmptyArt art="library" /><h3>{t("ref.notesEmpty")}</h3><p>{t("ref.notesEmptyBody")}</p><button className="ref-button min-h-11" type="button" onClick={() => switchView("search")}>{t("ref.searchTab")}<ArrowRight size={16} /></button></div>
        : filtered.length ? <div className="ref-note-list">{filtered.map(({ item, note, savedAt }) => <article key={item.id} data-testid={`reference-note-item-${item.id}`}>
          <div><p className="ref-small">{item.genre || "KMAS"} · <time dateTime={savedAt}>{new Date(savedAt).toLocaleDateString(document.documentElement.lang || undefined)}</time></p><h3>{item.title}</h3><p className="ref-note-preview">{note || t("ref.noNote")}</p></div>
          <button type="button" className="ref-button min-h-11" onClick={(event) => open(item, event.currentTarget, true)} aria-label={`${t("ref.edit")}: ${item.title}`}>{t("ref.edit")}<ArrowRight size={16} /></button>
        </article>)}</div> : <div className="ref-empty"><Search size={30} aria-hidden="true" /><RefEmptyArt art="search" /><h3>{t("ref.notesNoMatch")}</h3><p>{t("ref.notesNoMatchBody")}</p><button className="ref-button min-h-11" type="button" onClick={() => { setFilter(""); updateNoteGenre("all"); }}>{t("ref.clearNotesFilter")}</button></div>}
    </section>}
    {view === "guide" && <ReferenceGuide />}
    <footer className="ref-source-footer"><p>{t("ref.attribution")}</p><a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1">{t("ref.officialGuide")}<ExternalLink size={13} aria-hidden="true" /></a></footer>
    <Dialog.Root open={selected !== null} onOpenChange={(opened) => { if (!opened) closeDetails(); }}>
      <Dialog.Portal><Dialog.Overlay className="ref-dialog-overlay" /><Dialog.Content className="ref-dialog" onCloseAutoFocus={(event) => { event.preventDefault(); (triggerRef.current?.isConnected ? triggerRef.current : document.getElementById("main-content"))?.focus(); }}>
        <Dialog.Close className="ref-icon-button ref-dialog-close min-h-11 min-w-11" aria-label={t("ref.close")}><X size={21} /></Dialog.Close>
        {selected && <ReferenceDetails key={selected.item.id} item={selected.item} fromNotes={selected.fromNotes}
          note={storage.notes.find((entry) => entry.item.id === selected.item.id)} onCommit={commit} onNotice={setNotice} onDirty={setDirty} onDraftChange={refreshDrafts} saving={saving}
          onRemove={remove} />}
        {notice && <p className="ref-notice" role="status" data-reference-status>{t(REFERENCE_NOTICE_KEYS[notice])}</p>}
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
  </div>;
}
