import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { LETTER_TYPES, type Letter } from "./lettering";
import { cells, LAYOUTS, PATTERNS, type Photo, type Tone } from "./paint-model";

export const control = "min-h-11 min-w-11 max-w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-accent disabled:opacity-50";
export const grid = "grid min-w-0 gap-2 sm:grid-cols-2";
export function Slider({ label, value, min = 0, max, onValue }: {
  label: string; value: number; min?: number; max: number; onValue: (n: number) => void;
}) {
  return <label className="grid min-w-0 text-sm">{label} · {value}
    <input className="min-h-11 w-full" type="range" min={min} max={max} value={value}
      onChange={e => onValue(e.currentTarget.valueAsNumber)} />
  </label>;
}

export function LetterControls({ letters, current, onSelect, onEdit, onSave, onRead, onAdd }: {
  letters: Letter[]; current: number; onSelect: (n: number) => void; onEdit: (a: Letter[], n: number) => void;
  onSave: () => void; onRead: (f: File) => void; onAdd: () => void;
}) {
  const t = useBilingual("comic.lettering");
  const letter = letters[current];
  const update = (patch: Partial<Letter>) => onEdit(letters.map((item, i) => i === current ? { ...item, ...patch } : item), current);
  const move = (next: number) => {
    const list = [...letters]; list.splice(current, 1); list.splice(next, 0, letter); onEdit(list, next);
  };
  const names = [t("대사", "Speech"), t("생각", "Thought"), t("내레이션", "Narration"), t("효과음", "Sound effect"), t("제목", "Title")];
  return <>
    <div className="flex flex-wrap gap-2">
      {letters.map((item, i) => <button key={i} type="button" className={control + " aria-pressed:border-accent aria-pressed:ring-1"}
        aria-pressed={current === i} onClick={() => onSelect(i)}>{i + 1} · {names[LETTER_TYPES.indexOf(item.kind)]}</button>)}
      <button type="button" className={control} disabled={letters.length === 8} onClick={onAdd}>{t("레이어 추가", "Add layer")}</button>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={control} onClick={() => update({ visible: !letter.visible })}>{letter.visible ? t("숨기기", "Hide") : t("보이기", "Show")}</button>
      <button type="button" className={control} disabled={current === 0} onClick={() => move(current - 1)}>{t("뒤로", "Move back")}</button>
      <button type="button" className={control} disabled={current === letters.length - 1} onClick={() => move(current + 1)}>{t("앞으로", "Move forward")}</button>
      <button type="button" className={control} disabled={letters.length === 1}
        onClick={() => onEdit(letters.filter((_, i) => i !== current), Math.max(current - 1, 0))}>{t("삭제", "Delete")}</button>
    </div>
    <label className="grid gap-1">{t("문구", "Text")}
      <textarea maxLength={500} className={control} rows={3} value={letter.text} onChange={e => update({ text: e.currentTarget.value })} />
    </label>
    <div className={grid}>
      <label className="grid">{t("문자 종류", "Lettering type")}
        <select className={control} value={letter.kind} onChange={e => update({ kind: LETTER_TYPES[e.currentTarget.selectedIndex] })}>
          {LETTER_TYPES.map((kind, i) => <option key={kind} value={kind}>{names[i]}</option>)}
        </select>
      </label>
      {(letter.kind === "speech" || letter.kind === "thought") && <label className="grid">{t("말풍선 모양", "Bubble shape")}
        <select className={control} value={letter.shape} onChange={e => update({ shape: e.currentTarget.value === "ellipse" ? "ellipse" : "rounded" })}>
          <option value="ellipse">{t("타원", "Ellipse")}</option><option value="rounded">{t("둥근 사각형", "Rounded")}</option>
        </select></label>}
      <label>{t("글자색", "Text color")} <input type="color" className="min-h-11 min-w-11" value={letter.ink} onChange={e => update({ ink: e.currentTarget.value })} /></label>
      <label>{t("바탕·외곽선", "Fill or outline")} <input type="color" className="min-h-11 min-w-11" value={letter.paper} onChange={e => update({ paper: e.currentTarget.value })} /></label>
    </div>
    <div className={grid}>
      <button type="button" className={control} onClick={onSave}>{t("문자 레이어 저장", "Save text layers")}</button>
      <label className="grid min-w-0">{t("문자 레이어 열기 · 같은 원본 필요", "Open text layers using the same original")}
        <input type="file" className="min-h-11 min-w-0 max-w-full" accept=".json,application/json" onChange={e => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) onRead(file);
        }} />
      </label>
    </div>
  </>;
}

export function CollageControls({ layout, current, gap, photo, count, onLayout, onSelect, onGap, onPhoto, onUpload }: {
  layout: number; current: number; gap: number; photo: Photo; count: number; onLayout: (n: number) => void;
  onSelect: (n: number) => void; onGap: (n: number) => void; onPhoto: (p: Partial<Photo>) => void; onUpload: (f: File) => void;
}) {
  const t = useBilingual("comic.collage");
  return <div className={grid}>
    <label className="grid min-w-0">{t("분할 배치", "Layout")}
      <select className={control} value={layout} onChange={e => onLayout(e.currentTarget.selectedIndex)}>
        {LAYOUTS.map(({ rows, lean }, i) => <option key={i} value={i}>{i + 1} · {rows.join(" + ")} {lean === 0 ? "▤" : lean > 0 ? "╲" : "╱"}</option>)}
      </select>
    </label>
    <label className="grid min-w-0">{t("편집할 칸", "Panel")}
      <select className={control} value={current} onChange={e => onSelect(e.currentTarget.selectedIndex)}>
        {cells(layout).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
      </select>
    </label>
    <label className="grid min-w-0">{t("선택한 칸의 이미지", "Photo in this panel")}
      <select className={control} value={photo.index} onChange={e => onPhoto({ index: e.currentTarget.selectedIndex })}>
        {Array.from({ length: count }, (_, i) => <option key={i} value={i}>{i ? i + 1 : t("1 · 원본", "1 · Original")}</option>)}
      </select>
    </label>
    <label className="grid min-w-0">{t("선택한 칸에 추가", "Add photo to selected panel")} ({count}/8)
      <input className="min-h-11 min-w-0 max-w-full" type="file" accept="image/jpeg,image/png,image/webp" disabled={count >= 8}
        onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) onUpload(file); }} />
    </label>
    <Slider label={t("칸 사이 간격", "Gap")} value={gap} max={48} onValue={onGap} />
    <Slider label={t("확대율 (%)", "Zoom (%)")} value={Math.round(photo.zoom * 100)} min={100} max={400} onValue={n => onPhoto({ zoom: n / 100 })} />
    <Slider label={t("가로 이동", "Pan X")} value={Math.round(photo.x * 100)} min={-100} max={100} onValue={n => onPhoto({ x: n / 100 })} />
    <Slider label={t("세로 이동", "Pan Y")} value={Math.round(photo.y * 100)} min={-100} max={100} onValue={n => onPhoto({ y: n / 100 })} />
  </div>;
}

export function ToneControls({ tone, onEdit }: { tone: Tone; onEdit: (patch: Partial<Tone>) => void }) {
  const t = useBilingual("comic.tone");
  const names = [t("원형", "Dots"), t("사각형", "Squares"), t("선", "Lines"), t("교차선", "Crosshatch"), t("노이즈", "Noise")];
  return <div className={grid}>
    <label className="grid min-w-0">{t("톤 패턴", "Pattern")}
      <select className={control} value={tone.pattern} onChange={e => onEdit({ pattern: PATTERNS[e.currentTarget.selectedIndex] })}>
        {PATTERNS.map((p, i) => <option key={p} value={p}>{names[i]}</option>)}
      </select>
    </label>
    <Slider label={t("농도", "Density")} value={tone.density} max={100} onValue={density => onEdit({ density })} />
    <Slider label={t("빈도", "Frequency")} value={tone.frequency} min={8} max={64} onValue={frequency => onEdit({ frequency })} />
    <Slider label={t("각도", "Angle")} value={tone.angle} max={90} onValue={angle => onEdit({ angle })} />
  </div>;
}
