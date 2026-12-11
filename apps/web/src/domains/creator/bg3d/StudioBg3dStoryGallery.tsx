import { useEffect, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import {
  changeStoryGalleryImage, galleryRevision, hasStoryGalleryAccount, listStoryGallery, subscribeStoryGallery,
  type StoryGalleryEntry, type StoryGalleryView,
} from "../scene-3d/story-image-gallery";

interface Props {
  readonly disabled: boolean;
  readonly onStyle?: (style: string) => void;
}
const button = "min-h-11 min-w-0 rounded-lg border border-line px-2 font-semibold text-fg enabled:hover:bg-raised disabled:opacity-55 aria-pressed:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent";
const pageSize = 4;

export function StudioBg3dStoryGallery(props: Props) {
  const owner = useApp((state) => state.userId);
  const generation = useApp((state) => state.authGeneration);
  const bt = useBilingual("StudioBg3dStoryGallery");
  const [open, setOpen] = useState(false);
  if (!hasStoryGalleryAccount(owner)) return null;
  return <section className="min-w-0 space-y-2">
    <button type="button" className={button + " w-full"} disabled={props.disabled} aria-expanded={open}
      data-testid="bg3d-story-gallery" onClick={() => setOpen(!open)}>
      {bt("이 기기의 컷 보관함", "Cut gallery on this device")}
    </button>
    {open && <GalleryList key={JSON.stringify([owner, generation])} {...props} />}
  </section>;
}

function GalleryList({ disabled, onStyle }: Props) {
  const bt = useBilingual("StudioBg3dStoryGallery");
  const [scope, setScope] = useState<StoryGalleryView>("active");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [change, setChange] = useState<"idle" | "saving" | "error" | "style">("idle");
  const revision = useSyncExternalStore(subscribeStoryGallery, galleryRevision, galleryRevision);
  const [snapshot, setSnapshot] = useState<{ key: string; rows: StoryGalleryEntry[] | null }>();
  const key = JSON.stringify([scope, query, offset, retry, revision]);
  const rows = snapshot?.key === key ? snapshot.rows : undefined;
  const choices = rows?.slice(0, pageSize) ?? [];
  const current = choices.find((item) => item.id === selectedId) ?? choices[0];
  const locked = disabled || change === "saving";
  useEffect(() => {
    // 일괄 생성 중에는 컷이 저장될 때마다 원본을 다시 읽지 않는다.
    if (disabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    void listStoryGallery({ view: scope, query, offset, limit: pageSize + 1, signal })
      .then((result) => { if (!signal.aborted) setSnapshot({ key, rows: result }); })
      .catch(() => { if (!signal.aborted) setSnapshot({ key, rows: null }); });
    return () => controller.abort();
  }, [disabled, scope, query, offset, key]);

  async function mutate(entry: StoryGalleryEntry, field: "favorite" | "trashed") {
    if (locked) return;
    setChange("saving");
    try {
      await changeStoryGalleryImage(entry, field);
      if (offset > 0 && choices.length === 1 && (field === "trashed" || scope === "favorites")) {
        setOffset(offset - pageSize);
      }
      setChange("idle");
    } catch { setChange("error"); }
  }

  const views: readonly [StoryGalleryView, string][] = [
    ["active", bt("전체", "All")], ["favorites", bt("즐겨찾기", "Favorites")], ["trash", bt("휴지통", "Trash")],
  ];
  return <div className="min-w-0 space-y-2 break-keep">
    <div className="flex flex-wrap gap-1">
      {views.map(([view, label]) => <button key={view} type="button" disabled={locked}
        className={button + " flex-auto"} aria-pressed={scope === view}
        onClick={() => { setScope(view); setOffset(0); setChange("idle"); }}>{label}</button>)}
    </div>
    <div className="flex gap-1">
      <input className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-field px-2 text-fg"
        maxLength={160} value={search} type="search" disabled={locked}
        aria-label={bt("보관한 컷 검색", "Search saved cuts")} placeholder={bt("컷 번호·그림체·설명", "Cut, style or prompt")}
        onChange={(event) => setSearch(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault(); setQuery(search); setOffset(0); setChange("idle");
          }
        }} />
      <button type="button" className={button} disabled={locked}
        onClick={() => { setQuery(search); setOffset(0); setChange("idle"); }}>{bt("검색", "Search")}</button>
    </div>
    {!disabled && rows === undefined && <p role="status">{bt("보관함을 여는 중이에요.", "Loading gallery…")}</p>}
    {(rows === null || change === "error") && <div role="alert" className="space-y-1">
      <p>{bt("보관함을 확인할 수 없어요. 최신 목록을 다시 불러오세요.", "Could not read or update the gallery. Reload the list.")}</p>
      <button type="button" disabled={locked} className={button}
        onClick={() => { setChange("idle"); setRetry(retry + 1); }}>{bt("다시 불러오기", "Reload")}</button>
    </div>}
    {rows?.length === 0 && <p>{bt("이 목록에 해당하는 컷이 없어요.", "No matching cuts.")}</p>}
    {current && <>
      <div className="grid grid-cols-2 gap-1">
        {choices.map((item) => <button type="button" key={item.id} aria-pressed={current.id === item.id}
          disabled={locked} className={button + " p-1 aria-pressed:border-accent"}
          onClick={() => { setSelectedId(item.id); setChange("idle"); }}>
          <img alt="" src={item.dataUrl} className="aspect-video w-full object-contain" loading="lazy" />
          {item.favorite ? "★ " : ""}{bt(item.cut + "컷", "Cut " + item.cut)}
          <time className="block text-xs font-normal" dateTime={new Date(item.createdAt).toISOString()}>
            {new Date(item.createdAt).toLocaleString()}
          </time>
        </button>)}
      </div>
      <img alt={bt("선택한 컷", "Selected cut")} className="max-h-72 w-full object-contain" src={current.dataUrl} />
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{bt("생성 설명", "Prompt")}</summary>
        <p>{current.source === "capture" ? bt("3D 장면 캡처", "3D scene capture") : bt("AI 생성 이미지", "AI-generated image")}</p>
        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{current.prompt}</p>
      </details>
      <div className="flex flex-wrap gap-1">
        {!current.trashed && <button type="button" disabled={locked} className={button}
          aria-pressed={current.favorite} onClick={() => { void mutate(current, "favorite"); }}>
          {current.favorite ? bt("즐겨찾기 해제", "Unfavorite") : bt("즐겨찾기 추가", "Favorite")}
        </button>}
        {onStyle && !current.trashed && current.source !== "capture" && <button type="button" disabled={locked} className={button}
          onClick={() => { onStyle(current.style); setChange("style"); }}>
          {current.style ? bt("그림체 적용", "Use style") : bt("기본 그림체 적용", "Use default style")}
        </button>}
        <a href={current.dataUrl} className={button + " inline-flex items-center underline"}
          download={"story-" + current.cut + "-" + current.createdAt + "." + (current.dataUrl.split(";")[0]?.split("/")[1] ?? "png")}>
          {bt("원본 내려받기", "Download original")}
        </a>
        <button type="button" className={button} disabled={locked} onClick={() => { void mutate(current, "trashed"); }}>
          {current.trashed ? bt("컷 복구", "Restore cut") : bt("휴지통으로 이동", "Move to trash")}
        </button>
      </div>
      {change === "style" && <p role="status">{bt("공통 그림체에 적용했어요.", "Shared style updated.")}</p>}
    </>}
    {(offset > 0 || (rows && rows.length > pageSize)) && <div className="flex flex-wrap gap-1">
      <button type="button" className={button} disabled={locked || offset === 0} onClick={() => setOffset(offset - pageSize)}>{bt("이전", "Previous")}</button>
      <button type="button" className={button} disabled={locked || !rows || rows.length <= pageSize} onClick={() => setOffset(offset + pageSize)}>{bt("다음", "Next")}</button>
    </div>}
  </div>;
}
