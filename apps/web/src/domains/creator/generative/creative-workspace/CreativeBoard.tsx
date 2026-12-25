import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { CreativeSelect } from "../CreativeSelect";
import { AlignCenter, AlignLeft, AlignStartVertical, ArrowDown, ArrowUp, ChevronDown, ChevronUp, Circle, Frame, MessageSquare, Plus, Square, StickyNote, Trash2, X } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { alignCreativeItems, createCreativeBoardItem, type CreativeBoardItem, type CreativeWorkspace } from "./creative-workspace-model";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg";
const searchText = (text: string) => text.normalize("NFC").toLowerCase();

// 보드 색은 검증된 6자리 sRGB다. 밝기를 선형화한 뒤 대비가 더 큰 흑백을 선택한다.
function boardTextColor(hex: string) {
  const channel = (offset: number) => {
    const s = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return (luminance + 0.05) ** 2 >= 0.0525 ? "#000000" : "#ffffff";
}

function revealRow(list: HTMLUListElement | null, index: number) {
  const row = list?.children[index];
  if (!list || !row) return;
  const bounds = list.getBoundingClientRect();
  const target = row.getBoundingClientRect();
  if (target.top < bounds.top || target.bottom > bounds.bottom) list.scrollTop += target.top - bounds.top;
}

interface Props { value: CreativeWorkspace; busy: boolean; onChange: (next: CreativeWorkspace) => Promise<void> }
export function CreativeBoard({ value, busy, onChange }: Props) {
  const bt = useBilingual("CreativeBoard"); const formId = useId();
  const viewport = useRef<HTMLDivElement>(null); const [viewportWidth, setViewportWidth] = useState(640); const [zoom, setZoom] = useState(1);
  const [selection, setSelection] = useState<string[]>([]); const [commentDrafts, setCommentDrafts] = useState<ReadonlyMap<string, string>>(() => new Map()); const [error, setError] = useState("");
  const [textDrafts, setTextDrafts] = useState<ReadonlyMap<string, string>>(() => new Map()); const textSaves = useRef(new Set<string>());
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; x: number; y: number; dx: number; dy: number } | null>(null);
  const dragRef = useRef(drag);
  function trackDrag(next: typeof drag) { dragRef.current = next; setDrag(next); }
  const scale = Math.min(1, viewportWidth / 1200) * zoom;
  const selected = value.items.find((item) => selection.includes(item.id));
  const comment = selected ? commentDrafts.get(selected.id) ?? "" : "";
  const search = useRef<HTMLInputElement>(null);
  const itemList = useRef<HTMLUListElement>(null);
  const commentList = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const term = searchText(query.trim());
  const shape = bt("도형", "Shape");
  // 검색은 저장된 본문과 댓글만 읽고, 작성 중인 초안과 보드 배치는 그대로 둔다.
  const matches = useMemo(() => {
    const commentsByItem = new Map<string, Set<string>>();
    let commentCount = 0;
    if (term) for (const item of value.items) {
      const comments = new Set(item.comments.filter((entry) => searchText(entry.text).includes(term)).map((entry) => entry.id));
      if (comments.size || searchText(item.text || shape).includes(term)) {
        commentsByItem.set(item.id, comments);
        commentCount += comments.size;
      }
    }
    return { commentsByItem, commentCount, ids: [...commentsByItem.keys()] };
  }, [term, value.items, shape]);
  // 정렬·삭제에 포함될 선택 항목이 필터 뒤에 숨지 않게 한다.
  const rows = term ? value.items.filter((item) => matches.commentsByItem.has(item.id) || selection.includes(item.id)) : value.items;
  const current = selected ? matches.ids.indexOf(selected.id) : -1;
  const currentRow = current < 0 ? -1 : rows.findIndex((item) => item.id === selected?.id);
  const matchedComments = selected && matches.commentsByItem.get(selected.id);
  const firstComment = selected?.comments.findIndex((entry) => matchedComments?.has(entry.id)) ?? -1;
  useEffect(() => {
    if (currentRow >= 0) revealRow(itemList.current, currentRow);
    if (firstComment >= 0) revealRow(commentList.current, firstComment);
  }, [currentRow, firstComment, selected?.id, term]);
  function goToMatch(direction: number) {
    const count = matches.ids.length;
    if (busy || !count) return;
    const index = current < 0 ? (direction > 0 ? 0 : count - 1) : (current + direction + count) % count;
    const item = value.items.find((entry) => entry.id === matches.ids[index]);
    if (!item) return;
    setSelection([item.id]);
    const canvas = viewport.current;
    if (canvas) {
      canvas.scrollLeft = Math.max(0, (item.x + item.width / 2) * scale - canvas.clientWidth / 2);
      canvas.scrollTop = Math.max(0, (item.y + item.height / 2) * scale - canvas.clientHeight / 2);
    }
  }
  function clearSearch() { setQuery(""); search.current?.focus(); }
  useEffect(() => {
    const element = viewport.current; if (!element) return;
    const measure = () => setViewportWidth(Math.max(240, element.clientWidth));
    measure(); const observer = new ResizeObserver(measure); observer.observe(element); return () => observer.disconnect();
  }, []);
  async function commit(next: CreativeWorkspace) {
    setError(""); try { await onChange(next); return true; } catch (cause) { setError(cause instanceof Error ? cause.message : bt("보드를 저장하지 못했어요.", "The board could not be saved.")); return false; }
  }
  async function update(item: CreativeBoardItem, patch: Partial<CreativeBoardItem>) {
    const next = { ...item, ...patch };
    next.width = Math.max(44, Math.min(1200, next.width)); next.height = Math.max(44, Math.min(800, next.height));
    next.x = Math.max(0, Math.min(1200 - next.width, next.x)); next.y = Math.max(0, Math.min(800 - next.height, next.y));
    return commit({ ...value, items: value.items.map((current) => current.id === item.id ? next : current) });
  }
  async function saveText(item: CreativeBoardItem, submitted: string) {
    if (busy || textSaves.current.has(item.id)) return;
    textSaves.current.add(item.id);
    try {
      const saved = submitted === item.text || await update(item, { text: submitted });
      if (saved) setTextDrafts((current) => {
        if (current.get(item.id) !== submitted) return current;
        const next = new Map(current); next.delete(item.id); return next;
      });
    } finally { textSaves.current.delete(item.id); }
  }
  function add(kind: CreativeBoardItem["kind"]) {
    const item = createCreativeBoardItem(kind); setSelection([item.id]); void commit({ ...value, items: [...value.items, item] });
  }
  function startDrag(event: PointerEvent<HTMLDivElement>, item: CreativeBoardItem) {
    if (busy || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId); setSelection([item.id]);
    trackDrag({ id: item.id, startX: event.clientX, startY: event.clientY, x: item.x, y: item.y, dx: 0, dy: 0 });
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>, item: CreativeBoardItem) {
    const current = dragRef.current; if (!current || current.id !== item.id) return;
    trackDrag({ ...current, dx: Math.max(-current.x, Math.min(1200 - item.width - current.x, (event.clientX - current.startX) / scale)),
      dy: Math.max(-current.y, Math.min(800 - item.height - current.y, (event.clientY - current.startY) / scale)) });
  }
  function finishDrag(item: CreativeBoardItem) {
    const current = dragRef.current; trackDrag(null);
    if (current?.id === item.id && (current.dx || current.dy)) update(item, { x: current.x + current.dx, y: current.y + current.dy });
  }
  function order(front: boolean) {
    const chosen = value.items.filter((item) => selection.includes(item.id)); const others = value.items.filter((item) => !selection.includes(item.id));
    void commit({ ...value, items: front ? [...others, ...chosen] : [...chosen, ...others] });
  }
  return <section aria-label={bt("창작 보드", "Creative board")} className="min-w-0 space-y-4 break-keep">
    <div className="flex flex-wrap gap-2">
      <button className={BUTTON} disabled={busy} onClick={() => add("note")}><StickyNote size={16} aria-hidden="true" />{bt("메모", "Note")}</button>
      <button className={BUTTON} disabled={busy} onClick={() => add("rectangle")}><Square size={16} aria-hidden="true" />{bt("사각형", "Rectangle")}</button>
      <button className={BUTTON} disabled={busy} onClick={() => add("ellipse")}><Circle size={16} aria-hidden="true" />{bt("원", "Ellipse")}</button>
      <button className={BUTTON} disabled={busy} onClick={() => add("frame")}><Frame size={16} aria-hidden="true" />{bt("아트보드", "Artboard")}</button>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg" htmlFor={formId + "-zoom"}>
        <span className="shrink-0 whitespace-nowrap">{bt("확대", "Zoom")}</span>
        <CreativeSelect id={formId + "-zoom"} aria-label={bt("확대", "Zoom")} className={INPUT} value={zoom} onChange={(event) => setZoom(Number(event.target.value))}><option value={1}>{bt("화면 맞춤", "Fit")}</option><option value={1.5}>150%</option><option value={2}>200%</option></CreativeSelect>
      </label>
    </div>
    {error ? <p role="alert" className="rounded-xl bg-bad/10 p-3 text-sm text-fg">{error}</p> : null}
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 이름 있는 스크롤 영역의 키보드 접근을 보장한다(WCAG 2.1.1). 실제 Tab 진입과 확대 후 방향키 스크롤을 브라우저 회귀로 확인한다. */}
    <div ref={viewport} role="region" aria-label={bt("보드 캔버스", "Board canvas")} aria-describedby={formId + "-canvas-description"} tabIndex={0}
      className="max-w-full overflow-auto rounded-2xl border border-line bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <div style={{ width: 1200 * scale, height: 800 * scale, position: "relative", overflow: "hidden" }}>
        <div data-creative-board-surface aria-hidden="true" style={{ width: 1200, height: 800, scale, transformOrigin: "top left", position: "relative",
          backgroundImage: "radial-gradient(#94a3b8 1px, transparent 1px)", backgroundSize: "24px 24px" }}>
          {value.items.map((item) => {
            const asset = value.assets.find((candidate) => candidate.id === item.assetId); const offset = drag?.id === item.id ? drag : null;
            return <div key={item.id} data-board-item={item.id} onPointerDown={(event) => startDrag(event, item)} onPointerMove={(event) => moveDrag(event, item)}
              onPointerUp={() => finishDrag(item)} onPointerCancel={() => trackDrag(null)}
              style={{ position: "absolute", left: item.x + (offset?.dx ?? 0), top: item.y + (offset?.dy ?? 0), width: item.width, height: item.height,
                touchAction: "none", userSelect: "none", cursor: busy ? "wait" : "move", overflow: "hidden",
                background: item.kind === "image" ? "#ffffff" : item.kind === "frame" ? "transparent" : item.color,
                borderRadius: item.kind === "ellipse" ? "50%" : 8,
                border: item.kind === "frame" ? "3px dashed " + item.color : "1px solid #64748b",
                outline: selection.includes(item.id) ? "4px solid #2563eb" : undefined }}>
              {asset ? <img alt="" src={asset.dataUrl} draggable={false} className="h-full w-full object-contain" /> : item.text ?
                <p className="w-fit max-w-full whitespace-pre-wrap break-words p-4 text-base font-semibold"
                  style={{ backgroundColor: item.color, color: boardTextColor(item.color) }}>{item.text}</p> : null}
            </div>;
          })}
        </div>
      </div>
    </div>
    <p id={formId + "-canvas-description"} className="text-xs leading-5 text-fg-2">{bt("이미지를 결과 보관함에서 추가하세요. 드래그 또는 항목 선택 후 방향키로 이동할 수 있어요. Shift를 누르면 여러 항목을 선택해요.", "Add images from the result library. Drag items, or select one below and use arrow keys. Hold Shift to select multiple items.")}</p>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-2">
        <h3 className="font-semibold text-fg">{bt("항목", "Items")}</h3>
        <div className="min-w-0 space-y-2">
          <label className="block text-sm font-semibold text-fg" htmlFor={formId + "-search"}>{bt("보드 항목과 댓글 검색", "Search board items and comments")}</label>
          <div className="flex min-w-0 gap-2">
            <input type="search" ref={search} id={formId + "-search"} className={INPUT} value={query}
              aria-controls={formId + "-items"} maxLength={2000} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") { event.preventDefault(); goToMatch(event.shiftKey ? -1 : 1); }
                if (event.key === "Escape" && query) { event.preventDefault(); clearSearch(); }
              }} />
            <button type="button" className={BUTTON} aria-label={bt("보드 검색어 지우기", "Clear board search")} disabled={!query} onClick={clearSearch}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="flex-1 text-sm text-fg-2">
              {term ? matches.ids.length ? <>
                {bt("일치하는 항목", "Matching items")} {current >= 0 ? (current + 1) + "/" : ""}{matches.ids.length}
                {" · "}{bt("댓글", "Comments")} {matches.commentCount}
              </> : bt("일치하는 항목이나 댓글이 없어요.", "No matching items or comments.") : null}
            </p>
            {term ? <>
              <button type="button" className={BUTTON} aria-label={bt("이전 검색 결과", "Previous search result")} disabled={busy || !matches.ids.length} onClick={() => goToMatch(-1)}>
                <ChevronUp size={18} aria-hidden="true" />
              </button>
              <button type="button" className={BUTTON} aria-label={bt("다음 검색 결과", "Next search result")} disabled={busy || !matches.ids.length} onClick={() => goToMatch(1)}>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
            </> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={BUTTON} disabled={busy || selection.length < 2} onClick={() => void commit({ ...value, items: alignCreativeItems(value.items, selection, "left") })}><AlignLeft size={16} />{bt("왼쪽", "Left")}</button>
          <button className={BUTTON} disabled={busy || selection.length < 2} onClick={() => void commit({ ...value, items: alignCreativeItems(value.items, selection, "top") })}><AlignStartVertical size={16} />{bt("위쪽", "Top")}</button>
          <button className={BUTTON} disabled={busy || selection.length < 2} onClick={() => void commit({ ...value, items: alignCreativeItems(value.items, selection, "center") })}><AlignCenter size={16} />{bt("가운데", "Center")}</button>
          <button className={BUTTON} disabled={busy || !selection.length} onClick={() => order(true)}><ArrowUp size={16} />{bt("맨 앞", "Front")}</button>
          <button className={BUTTON} disabled={busy || !selection.length} onClick={() => order(false)}><ArrowDown size={16} />{bt("맨 뒤", "Back")}</button>
          <button className={BUTTON} disabled={busy || !selection.length} onClick={() => void commit({ ...value, items: value.items.filter((item) => !selection.includes(item.id)) })}><Trash2 size={16} />{bt("보드에서 빼기", "Remove from board")}</button>
        </div>
        <ul ref={itemList} id={formId + "-items"} className="grid max-h-72 gap-2 overflow-y-auto">
          {rows.map((item) => <li key={item.id} className="min-w-0"><button type="button" aria-pressed={selection.includes(item.id)} disabled={busy}
            className={BUTTON + " w-full flex-wrap justify-start break-words text-left aria-pressed:border-accent aria-pressed:bg-accent-soft"} onClick={(event) => setSelection(event.shiftKey ? selection.includes(item.id) ? selection.filter((id) => id !== item.id) : [...selection, item.id] : [item.id])}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault(); const step = event.shiftKey ? 10 : 1;
              update(item, { x: item.x + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0), y: item.y + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0) });
            }}>
            <span className="min-w-0 [overflow-wrap:anywhere]">{item.text || shape}{item.comments.length ? " · " + item.comments.length : ""}</span>
            {term && !matches.commentsByItem.has(item.id) ? <span className="text-xs">{bt("검색 밖의 선택 항목", "Selected outside search")}</span> : null}
            {matches.commentsByItem.get(item.id)?.size ? <span className="text-xs">{bt("일치하는 댓글", "Matching comments")} {matches.commentsByItem.get(item.id)?.size}</span> : null}
          </button></li>)}
        </ul>
        {!value.items.length ? <p className="rounded-xl border border-dashed border-line p-5 text-sm text-fg-2">{bt("메모와 이미지를 모아 첫 보드를 만들어 보세요.", "Collect notes and images to start your board.")}</p> : null}
      </div>
      {selected ? <div className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4">
        <div className="grid gap-1 text-sm text-fg">
          <label htmlFor={formId + "-text"}>{bt("내용", "Content")}</label>
          <textarea id={formId + "-text"} className={INPUT} rows={3} value={textDrafts.get(selected.id) ?? selected.text} maxLength={2000} disabled={busy}
            onChange={(event) => { const next = event.target.value; setTextDrafts((current) => new Map(current).set(selected.id, next)); }}
            onBlur={(event) => { void saveText(selected, event.target.value); }} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(["x", "y", "width", "height"] as const).map((field) => <label className="grid gap-1 text-xs text-fg-2" key={field} htmlFor={formId + "-" + field}>{field === "width" ? bt("너비", "Width") : field === "height" ? bt("높이", "Height") : field.toUpperCase()}
            <input id={formId + "-" + field} key={selected.id + field + selected[field]} className={INPUT} type="number" min={field === "x" || field === "y" ? 0 : 44} max={field === "x" || field === "width" ? 1200 : 800}
              defaultValue={Math.round(selected[field])} disabled={busy} onBlur={(event) => { const number = Number(event.target.value); if (Number.isFinite(number) && number !== selected[field]) update(selected, { [field]: number }); }} />
          </label>)}
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm text-fg" htmlFor={formId + "-color"}>{bt("색", "Color")}<input className="h-11 w-16" id={formId + "-color"} type="color" value={selected.color} disabled={busy} onChange={(event) => update(selected, { color: event.target.value })} /></label>
        <h4 className="flex items-center gap-2 text-sm font-semibold text-fg"><MessageSquare size={16} aria-hidden="true" />{bt("로컬 메모", "Local comments")}</h4>
        <ul ref={commentList} className="max-h-40 space-y-2 overflow-y-auto text-sm text-fg-2">{selected.comments.map((entry) => <li className="whitespace-pre-wrap break-words" key={entry.id}>
          {matchedComments?.has(entry.id) ? <mark className="rounded bg-accent-soft text-fg">{entry.text}</mark> : entry.text}
        </li>)}</ul>
        <form className="flex min-w-0 gap-2" onSubmit={(event) => {
          event.preventDefault(); if (!comment.trim() || busy) return;
          const submitted = comment; const submittedId = selected.id;
          void update(selected, { comments: [...selected.comments, { id: crypto.randomUUID(), text: submitted.trim(), createdAt: new Date().toISOString() }] }).then((saved) => {
            if (saved) setCommentDrafts((current) => {
              if (current.get(submittedId) !== submitted) return current;
              const next = new Map(current); next.delete(submittedId); return next;
            });
          });
        }}>
          <input className={INPUT} value={comment} maxLength={1000} aria-label={bt("메모 작성", "Write a comment")} onChange={(event) => {
            const next = event.target.value; setCommentDrafts((current) => new Map(current).set(selected.id, next));
          }} />
          <button className={BUTTON} disabled={busy || !comment.trim() || selected.comments.length >= 40} aria-label={bt("메모 추가", "Add comment")}><Plus size={18} /></button>
        </form>
      </div> : null}
    </div>
  </section>;
}

