import { useId, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { createStudioReviewSpatialAnchor, validateStudioReviewSpatialAnchor, type ReviewAnchor, type StudioReviewMappedPage, type StudioReviewSpatialAnchor,
  type StudioReviewSpatialSelection } from "@toonstudio/studio-project-model";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioReviewImageViewport } from "./StudioReviewImageViewport";
import { initialPlacement, reviewPlacementPageKey, type StudioReviewPlacementFields, type StudioReviewPlacementMode } from "./studio-review-placement-draft";
import { normalizeStudioReviewPenStroke, serializeStudioReviewPenStrokes, studioReviewPenStrokeBounds,
  studioReviewPenDefaultWidth, STUDIO_REVIEW_PEN_COLORS, STUDIO_REVIEW_PEN_DEFAULT_COLOR, type StudioReviewPenPoint, type StudioReviewPenStroke } from "./studio-review-pen-model";

export interface StudioReviewAnnotationSelection {
  readonly anchor: StudioReviewSpatialAnchor;
  readonly mapping: StudioReviewMappedPage;
  readonly sha256: string;
  readonly expiresAt: number;
  /** C-5: 원고 위 펜 획. region 앵커(바운딩 박스)와 함께 코멘트에 첨부된다. */
  readonly strokes?: readonly StudioReviewPenStroke[];
}
export interface StudioReviewAnnotationControl {
  readonly selected: StudioReviewAnnotationSelection | null;
  readonly onSelect: (selection: StudioReviewAnnotationSelection | null) => void;
  readonly disabled: boolean;
  readonly commentInputId?: string;
  readonly placementDrafts?: ReadonlyMap<string, StudioReviewPlacementFields>;
  readonly onPlacementChange?: (key: string, fields: StudioReviewPlacementFields) => void;
}
export interface StudioReviewAnnotationNote { readonly id: string; readonly body: string; readonly anchor: ReviewAnchor; readonly strokes?: readonly StudioReviewPenStroke[] }
const controlClass = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm disabled:opacity-50";

export function StudioReviewAnnotationLocation({ anchor, mapping }: { readonly anchor: { readonly kind: string; readonly source?: StudioReviewSpatialAnchor["source"]; readonly x?: number; readonly y?: number }; readonly mapping?: StudioReviewMappedPage }) {
  const bt = useBilingual("StudioReviewAnnotationLocation");
  if (!anchor.source) return <span>{anchor.kind === "artifact" ? bt("전체 검수본", "Whole review")
    : bt("기존 의견 위치 · 페이지 연결 미확인", "Legacy note location · page mapping unverified")}</span>;
  const frameIndex = mapping?.page.frames.findIndex((frame) => frame.id === anchor.source?.frameId) ?? -1;
  const elementIndex = mapping?.page.elements.findIndex((element) => element.id === anchor.source?.elementId) ?? -1;
  const objectPositionUnavailable = anchor.kind === "object" && mapping !== undefined && mapping.page.ordinal === anchor.source.pageOrdinal
    && elementIndex >= 0 && !mapping.page.frames.some((frame) => frame.id === anchor.source?.elementId);
  const cutLabel = frameIndex >= 0 ? bt(`컷 ${frameIndex + 1}`, `Cut ${frameIndex + 1}`) : anchor.source.frameId ? bt("선택한 컷", "Selected cut") : null;
  const kind = anchor.kind === "panel" ? (cutLabel ?? bt("선택한 컷", "Selected cut"))
    : anchor.kind === "object" ? elementIndex >= 0 ? bt(`요소 ${elementIndex + 1}`, `Object ${elementIndex + 1}`) : bt("선택한 요소", "Selected object")
    : anchor.kind === "coordinate" ? (cutLabel ? `${cutLabel} · ${bt("지정 위치", "Point")}` : bt("지정 위치", "Point"))
    : anchor.kind === "region" ? (cutLabel ? `${cutLabel} · ${bt("지정 영역", "Region")}` : bt("지정 영역", "Region"))
    : bt("페이지", "Page");
  return <span>{bt(`${anchor.source.pageOrdinal + 1}페이지`, `Page ${anchor.source.pageOrdinal + 1}`)} · {kind}
    {anchor.x !== undefined && anchor.y !== undefined ? ` (${Math.round(anchor.x)}, ${Math.round(anchor.y)} px)` : ""}
    {objectPositionUnavailable ? ` · ${bt("요소 위치 정보 없음 (페이지 범위 표시)", "Exact object position unavailable (page outline only)")}` : ""}</span>;
}

/** All pointer and keyboard placements lower through the same immutable source validator. */
export function StudioReviewSpatialAnnotation({ mapping, sha256, expiresAt, control, children, notes = [], editable = true }: {
  readonly mapping: StudioReviewMappedPage; readonly sha256: string; readonly expiresAt: number;
  readonly control: StudioReviewAnnotationControl; readonly children: ReactNode;
  readonly notes?: readonly StudioReviewAnnotationNote[]; readonly editable?: boolean;
}) {
  const bt = useBilingual("StudioReviewSpatialAnnotation"), id = useId();
  const [localFields, setLocalFields] = useState(initialPlacement);
  const key = reviewPlacementPageKey(mapping, sha256);
  const fields = control.placementDrafts ? control.placementDrafts.get(key) ?? initialPlacement : localFields;
  const { mode, frameId, elementId, numbers } = fields;
  const changeFields = (patch: Partial<StudioReviewPlacementFields>) => {
    clear();
    const next = { ...fields, ...patch };
    if (control.onPlacementChange) control.onPlacementChange(key, next);
    else setLocalFields(next);
  };
  const [start, setStart] = useState<{ x: number; y: number; pointerId: number } | null>(null);
  const [error, setError] = useState("");
  const [highlighted, setHighlighted] = useState<ReviewAnchor | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [strokes, setStrokes] = useState<readonly StudioReviewPenStroke[]>([]);
  const [penColor, setPenColor] = useState<string>(STUDIO_REVIEW_PEN_DEFAULT_COLOR);
  const [penDraft, setPenDraft] = useState<{ pointerId: number; points: readonly StudioReviewPenPoint[] } | null>(null);
  const [panning, setPanning] = useState(false);
  const strokeSeq = useRef(0);
  const { page } = mapping;
  const chosen = control.selected?.sha256 === sha256 && control.selected.anchor.source.pageOrdinal === page.ordinal ? control.selected : null;
  const selected = highlighted ?? chosen?.anchor ?? null;
  const pageNotes = notes.filter((note) => note.anchor && validateStudioReviewSpatialAnchor(mapping, note.anchor));
  const highlightedNote = highlighted ? pageNotes.find((note) => note.anchor === highlighted) : undefined;
  const overlayStrokes = highlightedNote?.strokes?.length ? highlightedNote.strokes : chosen?.strokes ?? [];
  const objectFrame = selected?.kind === "object"
    ? page.frames.find((value) => value.id === selected.source?.elementId)
    : undefined;
  const frame = page.frames.find((value) => value.id === selected?.source?.frameId) ?? objectFrame;
  const element = selected?.kind === "object" && !frame
    ? page.elements.find((value) => value.id === selected.source?.elementId)
    : undefined;
  const highlightedFrame = highlighted?.kind === "panel"
    ? page.frames.find((value) => value.id === highlighted.source?.frameId)
    : highlighted?.kind === "object"
      ? page.frames.find((value) => value.id === highlighted.source?.elementId)
      : undefined;
  const focusBounds = highlightedFrame?.bounds
    ?? (highlighted?.x !== undefined && highlighted.y !== undefined ? highlighted : null);
  const focusPoint = focusBounds && focusBounds.x !== undefined && focusBounds.y !== undefined
    ? { x: (focusBounds.x + (focusBounds.width ?? 0) / 2) / page.width,
      y: (focusBounds.y + (focusBounds.height ?? 0) / 2) / page.height, request: focusRequest } : undefined;
  const clear = () => { setStart(null); setPenDraft(null); setStrokes([]); setError(""); setHighlighted(null); control.onSelect(null); };
  const choose = (selection: StudioReviewSpatialSelection) => {
    if (control.disabled || expiresAt <= Date.now()) return;
    const anchor = createStudioReviewSpatialAnchor(mapping, selection);
    if (!anchor) { control.onSelect(null); setError(bt("페이지와 선택한 컷 안의 위치를 골라 주세요.", "Choose a position inside the page and selected cut.")); return; }
    setError(""); setHighlighted(null); control.onSelect({ anchor, mapping, sha256, expiresAt });
  };
  /** C-5: 펜 획들을 region 앵커(바운딩 박스)로 묶어 스트로크와 함께 선택한다. */
  const choosePen = () => {
    if (control.disabled || expiresAt <= Date.now()) return;
    const serialized = serializeStudioReviewPenStrokes(strokes);
    const bounds = studioReviewPenStrokeBounds(serialized);
    if (!bounds) { setError(bt("펜으로 원고 위에 한 획 이상 그려 주세요.", "Draw at least one pen stroke on the page.")); return; }
    const anchor = createStudioReviewSpatialAnchor(mapping, { kind: "region", ...(frameId ? { frameId } : {}), ...bounds });
    if (!anchor) { control.onSelect(null); setError(bt("펜 획의 위치를 페이지 안에 맞게 다시 그려 주세요.", "Redraw the strokes inside the page.")); return; }
    setError(""); setHighlighted(null); control.onSelect({ anchor, mapping, sha256, expiresAt, strokes: serialized });
  };
  const apply = () => {
    if (mode === "pen") { choosePen(); return; }
    if (mode === "page") choose({ kind: "page" });
    else if (mode === "panel") choose({ kind: "panel", frameId });
    else if (mode === "object") choose({ kind: "object", elementId });
    else {
      const values = Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, value.trim() ? Number(value) : NaN]));
      choose({ kind: mode, ...(frameId ? { frameId } : {}), x: values.x! / 100 * page.width, y: values.y! / 100 * page.height,
        ...(mode === "region" ? { width: values.width! / 100 * page.width, height: values.height! / 100 * page.height } : {}) });
    }
  };
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const image = event.currentTarget.querySelector("img");
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return null;
    return { x: (event.clientX - rect.left) / rect.width * page.width, y: (event.clientY - rect.top) / rect.height * page.height };
  };
  const cancelGesture = () => { setStart(null); setPenDraft(null); };
  return <section className="mt-4 rounded-xl border border-line p-3" aria-label={bt(`${page.ordinal + 1}페이지 의견 위치`, `Page ${page.ordinal + 1} annotation placement`)}>
    <StudioReviewImageViewport renderWidth={page.renderWidth} renderHeight={page.renderHeight}
      label={bt(`${page.ordinal + 1}페이지 원고 이동 영역`, `Page ${page.ordinal + 1} manuscript viewport`)}
      onViewChange={cancelGesture} focusPoint={focusPoint} panning={panning} actions={editable ? <button type="button" aria-pressed={panning} className={controlClass}
        onClick={() => { cancelGesture(); setPanning((value) => !value); }}>
        {panning ? bt("펜·위치 입력으로 돌아가기", "Return to annotation") : bt("원고 이동", "Pan manuscript")}
      </button> : null}>
    <div className="relative" style={{ touchAction: !panning && (mode === "coordinate" || mode === "region" || mode === "pen") ? "none" : "auto" }}
      onDragStart={(event) => {
        if (editable && !control.disabled && !panning && (mode === "coordinate" || mode === "region" || mode === "pen")) event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (control.disabled || panning || event.button !== 0) return;
        if (mode === "pen") {
          const value = point(event); if (!value) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setHighlighted(null);
          setPenDraft({ pointerId: event.pointerId, points: [value] });
          return;
        }
        if (mode !== "coordinate" && mode !== "region") return;
        const value = point(event); if (!value) return;
        event.currentTarget.setPointerCapture?.(event.pointerId); setStart({ ...value, pointerId: event.pointerId });
      }} onPointerMove={(event) => {
        if (panning || mode !== "pen" || !penDraft || penDraft.pointerId !== event.pointerId) return;
        const value = point(event); if (!value) return;
        const last = penDraft.points[penDraft.points.length - 1];
        if (last && Math.hypot(value.x - last.x, value.y - last.y) < 2) return;
        setPenDraft({ pointerId: penDraft.pointerId, points: [...penDraft.points, value] });
      }} onPointerUp={(event) => {
        if (control.disabled || panning) return;
        if (mode === "pen") {
          if (!penDraft || penDraft.pointerId !== event.pointerId) return;
          setPenDraft(null); event.currentTarget.releasePointerCapture?.(event.pointerId);
          strokeSeq.current += 1;
          const stroke = normalizeStudioReviewPenStroke({ id: `pen-${strokeSeq.current}`, points: penDraft.points, color: penColor }, page);
          if (stroke) setStrokes((value) => [...value, stroke]);
          return;
        }
        if (!start || start.pointerId !== event.pointerId) return;
        const end = point(event); setStart(null); event.currentTarget.releasePointerCapture?.(event.pointerId);
        if (!end) { clear(); return; }
        if (mode === "coordinate") choose({ kind: "coordinate", ...(frameId ? { frameId } : {}), x: end.x, y: end.y });
        else if (mode === "region") choose({ kind: "region", ...(frameId ? { frameId } : {}), x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) });
      }} onPointerCancel={() => { if (penDraft) setPenDraft(null); else if (start) clear(); }}>
      {children}
      {(() => {
        const live = overlayStrokes.length ? overlayStrokes : strokes;
        const draft = penDraft && penDraft.points.length >= 2
          ? [{ id: "pen-draft", points: penDraft.points, color: penColor, width: studioReviewPenDefaultWidth(page) }]
          : [];
        const visible = [...live, ...draft];
        if (!visible.length) return null;
        return <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" aria-hidden="true">
          {visible.map((stroke) => <polyline key={stroke.id} points={stroke.points.map((value) => `${value.x},${value.y}`).join(" ")}
            fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}
        </svg>;
      })()}
      {selected ? <svg className="pointer-events-none absolute inset-0 h-full w-full text-accent" viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" aria-hidden="true">
        {selected.kind === "page" ? <rect x="0" y="0" width={page.width} height={page.height} fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth={Math.min(page.width, page.height) * 0.008} />
          : selected.kind === "coordinate" ? <circle cx={selected.x} cy={selected.y} r={Math.min(page.width, page.height) * 0.008} fill="currentColor" stroke="var(--color-card)" strokeWidth={Math.min(page.width, page.height) * 0.002} />
          : selected.kind === "region" ? <rect x={selected.x} y={selected.y} width={selected.width} height={selected.height} fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth={Math.min(page.width, page.height) * 0.004} />
            : frame ? frame.polygon ? <polygon points={frame.polygon.map((value) => `${value.x},${value.y}`).join(" ")} fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth={Math.min(page.width, page.height) * 0.004} />
              : <rect {...frame.bounds} fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth={Math.min(page.width, page.height) * 0.004} />
              : element ? <g data-object-id={element.id}>
                <rect
                  x={Math.min(page.width, page.height) * 0.015}
                  y={Math.min(page.width, page.height) * 0.015}
                  width={Math.max(1, page.width - Math.min(page.width, page.height) * 0.03)}
                  height={Math.max(1, page.height - Math.min(page.width, page.height) * 0.03)}
                  fill="currentColor"
                  fillOpacity="0.08"
                  stroke="currentColor"
                  strokeWidth={Math.min(page.width, page.height) * 0.005}
                  strokeDasharray={`${Math.min(page.width, page.height) * 0.016} ${Math.min(page.width, page.height) * 0.01}`}
                />
              </g> : null}
      </svg> : null}
    </div>
    </StudioReviewImageViewport>
    {editable ? <fieldset disabled={control.disabled} className="mt-3 space-y-3">
      <legend className="font-semibold">{bt("의견을 남길 위치", "Where to leave a note")}</legend>
      <label className="flex flex-wrap items-center gap-2" htmlFor={`${id}-mode`}>{bt("위치 방식", "Placement")}
        <select id={`${id}-mode`} className={controlClass} value={mode} onChange={(event) => { setPanning(false); changeFields({ mode: event.target.value as StudioReviewPlacementMode }); }}>
          <option value="page">{bt("이 페이지", "This page")}</option><option value="panel">{bt("컷", "Cut")}</option>
          <option value="object">{bt("요소", "Object")}</option><option value="coordinate">{bt("점", "Point")}</option><option value="region">{bt("영역", "Region")}</option>
          <option value="pen">{bt("펜(빨간펜)", "Pen (red pen)")}</option>
        </select>
      </label>
      {mode === "panel" || mode === "coordinate" || mode === "region" || mode === "pen" ? <label className="flex flex-wrap items-center gap-2" htmlFor={`${id}-frame`}>{bt("연결할 컷", "Cut to attach")}
        <select id={`${id}-frame`} className={controlClass} value={frameId} onChange={(event) => changeFields({ frameId: event.target.value })}>
          <option value="">{mode === "panel" ? bt("컷을 선택해 주세요", "Choose a cut") : bt("페이지 전체 범위", "Anywhere on this page")}</option>
          {page.frames.map((value, index) => <option key={value.id} value={value.id}>{bt(`컷 ${index + 1}`, `Cut ${index + 1}`)}</option>)}
        </select>
      </label> : null}
      {mode === "object" ? <label className="flex flex-wrap items-center gap-2" htmlFor={`${id}-element`}>{bt("연결할 요소", "Object to attach")}
        <select id={`${id}-element`} className={controlClass} value={elementId} onChange={(event) => changeFields({ elementId: event.target.value })}>
          <option value="">{bt("요소를 선택해 주세요", "Choose an object")}</option>
          {page.elements.map((value, index) => <option key={value.id} value={value.id}>{bt(`요소 ${index + 1}`, `Object ${index + 1}`)}{value.origin === "master" ? bt(" · 공통 요소", " · Master object") : ""}</option>)}
        </select>
      </label> : null}
      {mode === "coordinate" || mode === "region" ? <>
        <p className="text-sm text-fg-2">{mode === "region" ? bt("이미지에서 영역을 드래그하거나 아래 비율을 입력해 주세요.", "Drag a region on the image or enter percentages below.") : bt("이미지의 위치를 누르거나 아래 비율을 입력해 주세요.", "Click a point on the image or enter percentages below.")}</p>
        <div className="flex flex-wrap gap-3">{(["x", "y", ...(mode === "region" ? ["width", "height"] : [])] as const).map((key) => <label key={key} className="text-sm">
          {key === "x" ? bt("가로 위치 (%)", "Horizontal position (%)") : key === "y" ? bt("세로 위치 (%)", "Vertical position (%)") : key === "width" ? bt("너비 (%)", "Width (%)") : bt("높이 (%)", "Height (%)")}
          <input type="number" inputMode="decimal" min="0" max="100" step="0.1" className={`${controlClass} ml-2 w-24`} value={numbers[key as keyof typeof numbers]}
            onChange={(event) => changeFields({ numbers: { ...numbers, [key]: event.target.value } })} />
        </label>)}</div>
      </> : null}
      {mode === "pen" ? <>
        <p className="text-sm text-fg-2">{bt("원고 위를 펜으로 직접 그려 주세요. 그린 획들은 바운딩 영역과 함께 의견에 첨부돼요.", "Draw directly on the page with the pen. The strokes are attached to the note with their bounding region.")}</p>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={bt("펜 색", "Pen color")}>
          {STUDIO_REVIEW_PEN_COLORS.map((entry) => <label key={entry.id} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 text-sm">
            <input type="radio" name={`${id}-pen-color`} value={entry.value} checked={penColor === entry.value}
              onChange={() => setPenColor(entry.value)} className="accent-[var(--color-accent)]" />
            <span className="inline-block h-4 w-4 rounded-full" style={{ backgroundColor: entry.value }} aria-hidden="true" />
            {bt(entry.label, entry.id === "red" ? "Red pen" : entry.id === "black" ? "Black pen" : "Blue pen")}
          </label>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={controlClass} disabled={!strokes.length} onClick={() => setStrokes((value) => value.slice(0, -1))}>{bt("마지막 획 지우기", "Undo last stroke")}</button>
          <button type="button" className={controlClass} disabled={!strokes.length} onClick={() => setStrokes([])}>{bt("펜 획 모두 지우기", "Clear all strokes")}</button>
        </div>
        <p className="text-sm text-fg-2" role="status">{bt(`그린 획 ${strokes.length}개`, `${strokes.length} strokes drawn`)}</p>
      </> : null}
      <button type="button" className={controlClass} disabled={mode === "panel" && !frameId || mode === "object" && !elementId || mode === "pen" && !strokes.length} onClick={apply}>{bt("이 위치에 의견 연결", "Attach note to this location")}</button>
    </fieldset> : null}
    {pageNotes.length ? <ol className="mt-3 space-y-2" aria-label={bt("이 페이지의 위치 의견", "Notes attached to this page")}>{pageNotes.map((note, index) => <li key={note.id} className="rounded-lg border border-line p-2 text-sm">
      <button type="button" className="min-h-11 text-left underline" onClick={() => { cancelGesture(); setHighlighted(note.anchor); setFocusRequest((value) => value + 1); }}>{bt(`의견 ${index + 1} 위치 보기`, `Show note ${index + 1} location`)} · <StudioReviewAnnotationLocation anchor={note.anchor} mapping={mapping} />{note.strokes?.length ? ` · ${bt(`펜 획 ${note.strokes.length}개`, `${note.strokes.length} pen strokes`)}` : ""}</button>
      <p className="whitespace-pre-wrap break-words">{note.body}</p>
    </li>)}</ol> : null}
    {error ? <p role="alert" className="mt-2 text-sm">{error}</p> : null}
    {highlighted ? <p role="status" className="mt-2 text-sm"><StudioReviewAnnotationLocation anchor={highlighted} mapping={mapping} /> · {bt("저장된 의견 위치", "Saved note location")}</p> : null}
    {chosen ? <p role="status" className="mt-2 text-sm"><StudioReviewAnnotationLocation anchor={chosen.anchor} mapping={mapping} />
      {chosen.strokes?.length ? ` · ${bt(`펜 획 ${chosen.strokes.length}개 첨부`, `${chosen.strokes.length} pen strokes attached`)}` : ""} · {control.commentInputId
      ? <a className="inline-flex min-h-11 items-center underline" href={`#${control.commentInputId}`}>{bt("의견 작성으로 이동", "Go to note editor")}</a>
      : bt("아래에 의견을 작성해 주세요.", "Write your note below.")}</p> : null}
  </section>;
}
