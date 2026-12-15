import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { decodeStoryImage } from "../planning/story-beats/story-image-raster";
import { listStoryGallery, readStoryGalleryImage, type StoryGalleryEntry } from "../scene-3d/story-image-gallery";
import { dialogueChoices, listSourceStories, sourceIsCurrent, type StorySource } from "./studio-source-stories";
import type { BeginStudioSourceInsert, StudioSourceLayer } from "./studio-source-insertion";

interface Props {
  readonly begin: BeginStudioSourceInsert;
  readonly locked: boolean;
  readonly onDone: () => void;
}
const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg hover:bg-raised disabled:opacity-60 aria-pressed:border-accent aria-pressed:bg-raised";
const field = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 py-2 text-base text-fg";
type Mode = "story" | "gallery" | "favorites";
type BrowserData =
  | { kind: "story"; items: StorySource[]; next?: string | undefined; warnings: number }
  | { kind: "gallery"; items: StoryGalleryEntry[]; next?: string | undefined };

export function StudioProductionAssets(props: Props) {
  const actor = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  const session = useSession();
  const bt = useBilingual("StudioProductionAssets");
  if (!session.ready) return <p role="status">{bt("계정을 확인하고 있어요.", "Checking your account.")}</p>;
  if (!actor || actor === "guest" || actor !== session.data?.user?.id) {
    return <p>{bt("로그인하면 이 기기에 저장한 스토리와 3D 이미지를 볼 수 있어요.", "Sign in to browse stories and 3D images saved on this device.")}</p>;
  }
  return <AccountBrowser key={JSON.stringify([actor, generation])} {...props} actor={actor} />;
}

function AccountBrowser({ actor, begin, locked, onDone }: Props & { actor: string }) {
  const bt = useBilingual("StudioProductionAssets");
  const [mode, setMode] = useState<Mode>("story");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ key: string; data: BrowserData | null }>();
  const insertion = useRef<AbortController | null>(null);
  const cursor = pages.at(-1);
  const key = JSON.stringify([mode, query, cursor, refresh]);
  const data = result?.key === key ? result.data : undefined;

  useEffect(() => {
    let active = true;
    const auth = captureStudioComicAuthScope();
    const current = () => active && auth.userId === actor && studioComicAuthScopeIsCurrent(auth);
    async function load(): Promise<BrowserData> {
      if (mode === "story") return { kind: "story", ...await listSourceStories(actor, query, cursor, current) };
      const offset = Number(cursor ?? 0);
      const rows = await listStoryGallery({ view: mode === "favorites" ? "favorites" : "active", query, offset, limit: 6 });
      return { kind: "gallery", items: rows.slice(0, 5), next: rows.length > 5 ? String(offset + 5) : undefined };
    }
    void load().then(value => { if (current()) setResult({ key, data: value }); },
      () => { if (current()) setResult({ key, data: null }); });
    return () => { active = false; };
  }, [actor, cursor, key, mode, query]);

  useLayoutEffect(() => () => { insertion.current?.abort(); }, [key, locked]);
  async function insert(build: (current: () => boolean, signal: AbortSignal) => Promise<StudioSourceLayer | null>) {
    if (locked || insertion.current) return;
    const auth = captureStudioComicAuthScope();
    const controller = new AbortController();
    insertion.current = controller;
    const current = () => !controller.signal.aborted && auth.userId === actor && studioComicAuthScopeIsCurrent(auth);
    setPending(true);
    setNotice("");
    try {
      const commit = begin();
      const item = await build(current, controller.signal);
      if (!current()) return;
      if (!item || !commit(item)) {
        setNotice(bt("저장본 또는 원고 상태가 바뀌었어요. 새로고침 후 다시 선택해 주세요.", "The source or manuscript changed. Refresh and choose again."));
        return;
      }
      onDone();
    } catch {
      if (current()) setNotice(bt("원본을 열 수 없어요. 저장 상태를 확인해 주세요.", "Could not open the source. Check that it is still saved."));
    } finally {
      if (insertion.current === controller) { insertion.current = null; setPending(false); }
    }
  }
  function insertImage(item: StoryGalleryEntry) {
    void insert(async (current, signal) => {
      const dimensions = await decodeStoryImage(item.dataUrl, signal);
      if (!current()) return null;
      const image = await readStoryGalleryImage(item.id);
      if (!image || image.trashed || image.id !== item.id || image.source !== item.source
        || image.dataUrl !== item.dataUrl || image.createdAt !== item.createdAt) return null;
      return { kind: "image", source: image.source, dataUrl: image.dataUrl, ...dimensions, createdAt: image.createdAt,
        name: bt(`3D 연출 · ${image.cut}컷`, `3D scene · Cut ${image.cut}`) };
    });
  }
  const next = data?.next;
  const modes = [
    ["story", bt("스토리", "Stories")],
    ["gallery", bt("3D 이미지", "3D images")],
    ["favorites", bt("3D 즐겨찾기", "3D favorites")],
  ] as const;
  return <div data-testid="studio-production-assets" className="max-h-[min(68dvh,48rem)] min-w-0 space-y-3 overflow-y-auto p-1 text-fg [word-break:keep-all]">
    <div className="flex flex-wrap gap-1">
      {modes.map(([id, name]) => <button type="button" key={id} className={button} disabled={pending}
        aria-pressed={mode === id} onClick={() => {
          setMode(id); setSearch(""); setQuery(""); setPages([]); setNotice("");
        }}>{name}</button>)}
    </div>
    <div className="flex gap-1">
      <input className={field} type="search" value={search} disabled={pending}
        aria-label={bt("저장한 작품 검색", "Find saved work")} maxLength={100}
        placeholder={mode === "story" ? bt("작품명, 본문, 대사", "Title, text or dialogue") : bt("그림체, 프롬프트, 컷 번호", "Style, prompt or cut")}
        onChange={event => setSearch(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault(); setPages([]); setQuery(search.trim()); setNotice(""); setRefresh(n => n + 1);
          }
        }} />
      <button type="button" className={button + " shrink-0"} disabled={pending}
        onClick={() => { setPages([]); setQuery(search.trim()); setNotice(""); setRefresh(n => n + 1); }}>
        {search.trim() === query ? bt("새로고침", "Refresh") : bt("검색", "Search")}
      </button>
    </div>
    {locked && <p role="status">{bt("원고 잠금을 해제하면 삽입할 수 있어요.", "Unlock the manuscript to insert layers.")}</p>}
    {notice && <p role="alert">{notice}</p>}
    {pending && <p role="status">{bt("원본 확인 중…", "Checking source…")}</p>}
    {!data && (data === null ? <p role="alert">{bt("목록을 열지 못했어요. 새로고침해 주세요.", "Could not load the list. Refresh to retry.")}</p>
      : <p role="status">{bt("저장본을 찾고 있어요.", "Finding saved work.")}</p>)}
    {data?.items.length === 0 && <p>{query ? bt("검색 결과가 없어요.", "No matching results.")
      : mode === "story" ? bt("이 기기에 저장한 스토리가 없어요.", "No stories saved on this device.")
        : bt("이 목록에 저장한 이미지가 없어요.", "No saved images in this list.")}</p>}
    {data?.kind === "story" && data.warnings > 0 && <p role="status">{bt("읽을 수 없는 저장본을 건너뛰었어요.", "Unreadable stories were skipped.")}</p>}
    {data?.kind === "story" && data.items.map(item => <StoryCard key={JSON.stringify([key, item.key, item.revision])}
      item={item} disabled={pending || locked} onUse={layer => {
        void insert(async current => await sourceIsCurrent(actor, item, current) ? layer : null);
      }} />)}
    {data?.kind === "gallery" && <div className="grid grid-cols-2 gap-2">
      {data.items.map(item => <button key={item.id} type="button" disabled={pending || locked}
        className={button + " min-w-0 text-left"} onClick={() => insertImage(item)}>
        <img src={item.dataUrl} alt="" className="aspect-video w-full rounded object-contain" />
        <span className="block truncate">{item.source === "capture" ? bt("장면 캡처", "Scene capture") : item.style}</span>
        {bt(`${item.cut}컷 넣기`, `Insert cut ${item.cut}`)}
      </button>)}
    </div>}
    {(pages.length > 0 || next) && <div className="flex justify-between gap-1">
      <button type="button" className={button} disabled={!pages.length || pending}
        onClick={() => { setNotice(""); setPages(previous => previous.slice(0, -1)); }}>{bt("이전", "Back")}</button>
      <button type="button" className={button} disabled={!next || pending}
        onClick={() => { if (next) { setNotice(""); setPages(previous => [...previous, next]); } }}>{bt("다음", "Next")}</button>
    </div>}
  </div>;
}


function StoryCard({ item, disabled, onUse }: {
  item: StorySource;
  disabled: boolean;
  onUse: (layer: StudioSourceLayer) => void;
}) {
  const bt = useBilingual("StudioProductionAssets");
  const [cut, setCut] = useState(-1);
  const [draft, setDraft] = useState(item.text);
  const selected = item.cuts[cut];
  const lines = selected ? dialogueChoices(selected.description) : [];
  const text = draft.trim();
  return <details className="rounded-xl border border-line bg-card px-3">
    <summary className="min-h-11 cursor-pointer break-words py-3 text-sm font-semibold">
      {item.title || bt("제목 없는 스토리", "Untitled story")} · {bt(`${item.cuts.length}컷`, `${item.cuts.length} cuts`)}
    </summary>
    <div className="space-y-2 pb-3">
      {item.stale && <p className="text-sm">{bt("본문이 바뀌었어요. 스토리에서 다시 분할하면 컷을 불러올 수 있어요.", "The body changed. Split the story again to use its cuts.")}</p>}
      <select className={field} aria-label={bt("본문 또는 컷 선택", "Choose body or cut")} disabled={disabled}
        value={cut} onChange={event => {
          const index = Number(event.target.value);
          setCut(index);
          setDraft(item.cuts[index]?.description ?? item.text);
        }}>
        <option value={-1}>{bt("본문", "Body")}</option>
        {item.cuts.map((entry, index) => <option key={index} value={index}>
          {entry.markerCode} · {entry.description.slice(0, 42)}
        </option>)}
      </select>
      {lines.length > 0 && <select className={field} aria-label={bt("선택 컷 대사", "Selected cut dialogue")} disabled={disabled}
        value="" onChange={event => { if (event.target.value) setDraft(lines[Number(event.target.value)] ?? ""); }}>
        <option value="">{bt("이 컷에서 대사 한 줄 가져오기", "Pick a line from this cut")}</option>
        {lines.map((line, index) => <option value={index} key={index}>{line.slice(0, 80)}</option>)}
      </select>}
      <textarea className={field} aria-label={bt("넣을 내용", "Text to insert")} value={draft}
        disabled={disabled} rows={5} onChange={event => setDraft(event.target.value)} />
      <p className="text-xs text-fg-2">{bt(`${text.length}자 · 말풍선 320자, 글자 3,000자까지. 원본은 유지돼요.`, `${text.length} characters · 320 for speech, 3,000 for text. The original stays intact.`)}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={disabled || !text || text.length > 320}
          onClick={() => onUse({ kind: "bubble", text })}>{bt("말풍선 넣기", "Insert bubble")}</button>
        <button type="button" className={button} disabled={disabled || !text || text.length > 3000}
          onClick={() => onUse({ kind: "text", text })}>{bt("글자 넣기", "Insert text")}</button>
      </div>
    </div>
  </details>;
}
