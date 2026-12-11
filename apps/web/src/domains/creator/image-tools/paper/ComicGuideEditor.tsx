import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readComicImage } from "../comic-image-io";
import {
  addStroke, center, grid, HEIGHT, JOINTS, mapPointer, moveJoint, PAGE_SIZES, PAGE_WIDTH, POSES, record, step,
  type Frame, type Panel, type Point, type UndoList,
} from "./guide-geometry";
import { extractFrames, makeDrawing, paintGuide, paintNumbers, type Drawing } from "./guide-raster";

interface Props {
  mode: "pose" | "page"; action?: boolean; disabled: boolean;
  onGuide: (dataUrl: string | undefined) => void;
  onPanels: (panels: Panel[]) => void;
  onPrompt: (prompt: string) => void;
}
interface Drag {
  id: number; origin: Point; drawing: Drawing; index: number; line: Point[]; pen: boolean;
}
const control = "min-h-11 min-w-11 max-w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const row = "flex min-w-0 flex-wrap items-center gap-2";

function editPoint(model: Drawing, page: boolean, index: number, p: Point): Drawing {
  if (!page) return { ...model, joints: moveJoint(model.joints, index, p) };
  const x = Math.max(30, Math.min(PAGE_WIDTH - 30, p.x)); const y = Math.max(30, Math.min(HEIGHT - 30, p.y));
  return { ...model, marks: model.marks.map((mark, i) => i === index ? { x, y } : mark) };
}

export default function ComicGuideEditor(props: Props) {
  return <Editor key={props.mode + String(props.action)} {...props} />;
}

function Editor({ mode, disabled, action, onGuide, onPanels, onPrompt }: Props) {
  const bt = useBilingual("ComicGuideEditor");
  const page = mode === "page";
  const width = page ? PAGE_WIDTH : HEIGHT;
  const [history, setHistory] = useState<UndoList<Drawing>>(() => ({ before: [], current: makeDrawing(action ? 5 : 0), after: [] }));
  const [selection, select] = useState(0);
  const [pen, setPen] = useState(true);
  const [details, setDetails] = useState(() => Array.from({ length: 8 }, () => ({ description: "", dialogue: "" })));
  const [image, setImage] = useState<HTMLImageElement>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [output, setOutput] = useState<{ model: Drawing; png: string; frames: Frame[] | null }>();
  const [revision, setRevision] = useState(0);
  const [pressed, setPressed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<Drag | null>(null);
  const ticket = useRef(0);
  const model = history.current;
  const free = page && model.source !== "grid";
  const drawable = free && pen;
  const selected = page ? Math.min(model.count - 1, selection) : selection;
  const point = (page ? model.marks : model.joints)[selected];
  const locked = disabled || loading;
  const result = !locked && !pressed && output?.model === model ? output : undefined;
  const publish = useEffectEvent((url?: string) => onGuide(url));

  useEffect(() => () => { ticket.current++; }, []);
  useLayoutEffect(() => {
    if (disabled && active.current) {
      active.current = null;
      queueMicrotask(() => setPressed(false));
    }
  }, [disabled]);
  useLayoutEffect(() => {
    if (pressed || loading) return;
    const node = canvas.current;
    const id = requestAnimationFrame(() => {
      try {
        const ctx = node?.getContext("2d");
        if (!node || !ctx) throw Error();
        paintGuide(ctx, page, model, image);
        const frames = !page ? null : free
          ? extractFrames(ctx.getImageData(0, 0, width, HEIGHT), model.marks)
          : grid(model.count);
        if (page) paintNumbers(ctx, model.marks);
        if (model.source === "upload" && !image) return;
        if (model.source === "draw" && !model.strokes.length) return;
        const png = node.toDataURL("image/png");
        if (!png.startsWith("data:image/png;base64,")) throw Error();
        setOutput({ model, png, frames });
        publish(png);
      } catch {
        publish(undefined);
        setOutput(undefined); setError(bt("참조 이미지를 만들 수 없어요.", "Could not render the guide."));
      }
    });
    return () => cancelAnimationFrame(id);
  }, [page, width, model, free, image, pressed, loading, revision, bt]);

  function clearResult() {
    onGuide(undefined); setOutput(undefined); setError("");
  }
  function change(next: Drawing) {
    if (locked || active.current || model === next) return;
    clearResult(); setHistory(record(history, next));
  }
  function position(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return mapPointer({ x: box.left, y: box.top, width: box.width, height: box.height },
      { x: event.clientX, y: event.clientY }, width);
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (locked || active.current || event.button !== 0 || (page && !free)) return;
    const p = position(event); if (!p) return;
    let index = selected;
    let nearest = Infinity;
    const items = page ? model.marks : model.joints;
    const hit = 22 * width / event.currentTarget.getBoundingClientRect().width;
    if (!drawable) {
      items.forEach((item, i) => {
        const distance = Math.hypot(p.x - item.x, p.y - item.y);
        if (distance < nearest && distance <= hit) { index = i; nearest = distance; }
      });
      select(index);
    }
    event.preventDefault(); event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    active.current = { id: event.pointerId, origin: nearest === Infinity ? items[index] : p,
      drawing: model, index, line: [p], pen: drawable };
    clearResult(); setPressed(true);
  }
  function update(event: PointerEvent<HTMLCanvasElement>, finish = false, cancel = false) {
    const drag = active.current;
    if (!drag || drag.id !== event.pointerId) return;
    const p = position(event);
    if (disabled || cancel || !p || drag.drawing !== model) {
      active.current = null; setPressed(false); setRevision(n => n + 1); return;
    }
    const item = (page ? model.marks : model.joints)[drag.index];
    const next = drag.pen ? model : editPoint(model, page, drag.index,
      { x: item.x + p.x - drag.origin.x, y: item.y + p.y - drag.origin.y });
    const last = drag.line[drag.line.length - 1];
    if (drag.pen && (p.x !== last.x || p.y !== last.y)) drag.line.push(p);
    if (drag.line.length > 1000) finish = true;
    if (!finish) {
      const ctx = event.currentTarget.getContext("2d");
      if (ctx) {
        paintGuide(ctx, page, next, image, drag.pen ? drag.line : undefined);
        if (page) paintNumbers(ctx, next.marks);
      }
      return;
    }
    active.current = null; setPressed(false); setRevision(n => n + 1);
    if (!drag.pen) { change(next); return; }
    if (drag.line.length < 2) return;
    const strokes = addStroke(model.strokes, drag.line);
    if (strokes) change({ ...model, strokes });
    else setError(bt("획 제한을 넘어 마지막 선은 추가하지 않았어요.", "Stroke limit reached. The last line was discarded."));
  }
  async function upload(file: File) {
    const request = ++ticket.current;
    setLoading(true); clearResult();
    try {
      const source = await readComicImage(file);
      if (request !== ticket.current) return;
      const next = new Image(); next.src = source; await next.decode();
      if (request === ticket.current) setImage(next);
    } catch {
      if (request === ticket.current) setError(bt("스케치를 읽지 못했어요. 파일을 확인해 주세요.", "Unable to read this sketch. Check the file."));
    } finally {
      if (request === ticket.current) setLoading(false);
    }
  }
  const panels = details.slice(0, model.count);
  const ready = panels.every(p => p.description.trim() || p.dialogue.trim());
  const selectedMark = free && !pen;
  return <section className="grid min-w-0 gap-3 text-sm [word-break:keep-all] [overflow-wrap:anywhere]" aria-label={bt("그림 참조 편집", "Edit image guide")}>
    <fieldset className="grid min-w-0 gap-3" disabled={locked || pressed}>
      {page ? <div className={row}>
        <select className={control} aria-label={bt("컷 수", "Panel count")} value={model.count} onChange={event => {
          const count = Number(event.target.value);
          change({ ...model, count, marks: grid(count).map(center) });
        }}>{PAGE_SIZES.map(n => <option key={n} value={n}>{n}{bt("컷", " panels")}</option>)}</select>
        <select className={control} aria-label={bt("페이지 형식", "Page layout")} value={model.source}
          onChange={event => {
            const source = event.target.value;
            if (source === "draw" || source === "grid" || source === "upload") change({ ...model, source });
          }}>
          <option value="grid">{bt("격자", "Grid")}</option>
          <option value="draw">{bt("직접 그리기", "Sketch")}</option>
          <option value="upload">{bt("스케치 파일", "Upload sketch")}</option>
        </select>
        {free && <button type="button" className={control} onClick={() => setPen(!pen)}>
          {pen ? bt("번호 옮기기", "Move numbers") : bt("경계 그리기", "Draw borders")}
        </button>}
        {model.source === "upload" && <input type="file" accept="image/png,image/webp,image/jpeg" className={control}
          aria-label={bt("스케치 가져오기", "Choose sketch")} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file);
          }} />}
      </div> : <label>{bt("자세", "Pose")} <select className={control} value={model.preset}
        onChange={event => change(makeDrawing(Number(event.target.value)))}>
        {POSES.map((pose, i) => <option key={i} value={i}>{bt(...pose.name)}</option>)}
      </select></label>}
      <div className={row}>
        {[true, false].map(back => <button type="button" className={control} key={String(back)}
          disabled={!(back ? history.before : history.after).length}
          onClick={() => { clearResult(); setHistory(step(history, back)); }}>
          {back ? bt("되돌리기", "Undo") : bt("다시 실행", "Redo")}
        </button>)}
        <button type="button" className={control} onClick={() => change(page
          ? { ...model, strokes: [], marks: grid(model.count).map(center) } : makeDrawing(model.preset))}>
          {page ? bt("선·번호 초기화", "Reset borders and numbers") : bt("자세 초기화", "Reset pose")}
        </button>
      </div>
    </fieldset>
    {free && <p>{pen ? bt("번호를 감싸는 닫힌 선을 그려 주세요.", "Draw closed borders around the numbers.")
      : bt("번호를 끌거나 옮길 곳을 누르세요.", "Drag a number or tap its destination.")}</p>}
    <div className="relative mx-auto w-full max-w-sm overflow-hidden rounded-xl border border-line">
      <canvas width={width} height={HEIGHT} ref={canvas} className="block h-auto w-full focus-visible:outline-2 focus-visible:outline-accent"
        style={{ touchAction: page && !free ? "auto" : "none" }} tabIndex={locked || (page && !free) ? -1 : 0}
        aria-label={page ? bt("페이지 참조 그림", "Page guide") : bt("포즈 참조 그림", "Pose guide")}
        onPointerDown={begin} onPointerMove={event => update(event)} onPointerUp={event => update(event, true)}
        onPointerCancel={event => update(event, true, true)} onLostPointerCapture={event => update(event, true, true)}
        onKeyDown={event => {
          if (locked || pressed || (page && !selectedMark)) return;
          const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
          const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
          if (!dx && !dy) return;
          event.preventDefault();
          const unit = event.shiftKey ? 1 : 10;
          change(editPoint(model, page, selected, { x: point.x + dx * unit, y: point.y + dy * unit }));
        }} />
      {!pressed && (!page || selectedMark) && <span aria-hidden="true" className="pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent"
        style={{ left: point.x * 100 / width + "%", top: point.y / 10 + "%" }} />}
    </div>
    {loading && <p role="status">{bt("스케치를 여는 중…", "Opening sketch…")}</p>}
    {error && <p role="alert">{error} <button type="button" disabled={locked} className={control} onClick={() => { clearResult(); setRevision(n => n + 1); }}>{bt("다시 그리기", "Redraw")}</button></p>}
    <fieldset disabled={locked || pressed} className="grid min-w-0 gap-3">
      {(!page || selectedMark) && <div className={row}>
        <select className={control} aria-label={bt("이동할 지점", "Active point")} value={selected}
          onChange={event => select(Number(event.target.value))}>
          {page ? model.marks.map((_, i) => <option value={i} key={i}>{i + 1}{bt("번", " • panel")}</option>)
            : JOINTS.map(([, ko, en], i) => <option value={i} key={i}>{bt(ko, en)}</option>)}
        </select>
        {(["x", "y"] as const).map(axis => <label key={axis} className="flex min-h-11 min-w-0 items-center gap-2">
          {axis.toUpperCase()} {point[axis]}
          <input type="range" min={page ? 30 : 24} max={(axis === "x" ? width : HEIGHT) - (page ? 30 : 24)}
            className="min-h-11 min-w-0" value={point[axis]}
            onChange={event => change(editPoint(model, page, selected, { ...point, [axis]: Number(event.target.value) }))} />
        </label>)}
      </div>}
      {result && <a href={result.png} download={page ? "page-guide.png" : "pose-guide.png"} className={control + " inline-flex items-center justify-center"}>
        {bt("참조 PNG 저장", "Save guide PNG")}
      </a>}
      {page && <>
        {free && <p className="text-fg-2">{result?.frames
          ? bt("번호 순서대로 닫힌 영역을 감지했어요. 원고에는 사각형으로 옮겨요.", "Closed areas detected. The manuscript uses rectangular bounds in number order.")
          : bt("편집할 컷은 번호마다 겹치지 않는 경계를 닫아 주세요. 감지되지 않으면 격자 배치를 사용해요.", "Close a separate border around each number. Undetected layouts use the grid.")}</p>}
        {panels.map((item, i) => <div key={i} className="grid min-w-0 gap-2 sm:grid-cols-2">
          <label>{i + 1}{bt("컷 장면", " • scene")}<textarea className={control + " block w-full"} rows={2} maxLength={500} value={item.description}
            onChange={event => setDetails(details.map((p, j) => i === j ? { ...p, description: event.target.value } : p))} /></label>
          <label>{i + 1}{bt("컷 대사", " • dialogue")}<textarea className={control + " block w-full"} rows={2} maxLength={500} value={item.dialogue}
            onChange={event => setDetails(details.map((p, j) => i === j ? { ...p, dialogue: event.target.value } : p))} /></label>
        </div>)}
        <div className={row}>
          <button type="button" className={control} disabled={!ready}
            onClick={() => onPrompt(panels.map((p, i) => (i + 1) + ". " + p.description + (p.dialogue ? "\n“" + p.dialogue + "”" : "")).join("\n"))}>
            {bt("장면·대사를 지시문에 넣기", "Use scenes and dialogue in prompt")}</button>
          <button type="button" className={control} disabled={!ready}
            onClick={() => {
              const frames = result?.frames ?? grid(model.count);
              onPanels(panels.map((p, i) => ({ ...p, frame: frames[i] })));
            }}>{free && !result?.frames ? bt("격자 컷으로 추가", "Add as grid panels") : bt("원고에 컷 추가", "Append panels")}</button>
        </div>
      </>}
    </fieldset>
  </section>;
}
