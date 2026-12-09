import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STORY_COLOR_LABELS, STORY_COLOR_LIMITS, type StoryColorLabel, type StoryColorMark, type StoryColorPalette, type StoryColorSource } from "./story-color-model";
import { useStoryColorBlobUrl } from "./use-story-color-workspace";
import { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";
import { StoryColorLineartControls } from "./StoryColorLineartControls";
import type { StoryColorLineartMethod } from "./story-color-lineart";

export { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";
export function StoryColorImage({ blob, alt, className }: { readonly blob: Blob | undefined; readonly alt: string; readonly className?: string }) {
  const url = useStoryColorBlobUrl(blob);
  return url ? <img src={url} alt={alt} className={className} /> : <span role="status" className="text-xs text-fg-2">{alt}</span>;
}
export function StoryColorSourceEditor({ source, marks, selected, disabled, onSelect, onMarks, onRemove, onExtractLineart }: {
  readonly source: StoryColorSource; readonly marks: readonly StoryColorMark[]; readonly selected: boolean; readonly disabled: boolean;
  readonly onSelect: (selected: boolean) => void; readonly onMarks: (marks: readonly StoryColorMark[]) => void; readonly onRemove: () => void;
  readonly onExtractLineart?: (method: StoryColorLineartMethod, threshold: number) => void;
}) {
  const bt = useBilingual("studio.story.coloring"); const id = useId(); const [letter, setLetter] = useState<StoryColorLabel>("A"); const [x, setX] = useState("50"); const [y, setY] = useState("50");
  const add = (px: number, py: number) => { if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || px > 1 || py < 0 || py > 1 || marks.length >= STORY_COLOR_LIMITS.maxMarks) return; onMarks([...marks, { label: letter, x: px, y: py }]); };
  return <section className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3" aria-label={bt(`${source.name} 마킹`, `Marks for ${source.name}`)}>
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" checked={selected} disabled={disabled} onChange={event => onSelect(event.target.checked)} /><span className="min-w-0 break-words">{source.name}</span></label>
    <p className="text-xs text-fg-2">{source.width}×{source.height}px · {(source.blob.size / 1024 / 1024).toFixed(2)}MiB · {bt("원본 해상도", "Original dimensions")}</p>
    {source.origin?.kind === "clipboard" && <p className="text-xs leading-5 text-fg-2">{bt("클립보드가 제공한 사본의 실제 바이트·해시를 보존해요. 붙여넣기 이전 앱의 재인코딩 여부는 확인할 수 없어요.", "The actual bytes and hash of the clipboard-provided copy are retained. Re-encoding by the source application cannot be established.")}</p>}
    {source.origin?.kind === "device-asset" && <p className="break-words text-xs leading-5 text-fg-2">{bt("기기 공용 에셋 출처", "Shared device asset origin")}: {source.origin.rights.licenseLabel || source.origin.rights.licenseId} · {source.origin.rights.attributionText}</p>}
    <button type="button" className="relative block h-64 w-full overflow-hidden rounded-lg bg-panel p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" disabled={disabled || marks.length >= STORY_COLOR_LIMITS.maxMarks} aria-label={bt(`${source.name}에서 ${letter} 위치 표시. 키보드는 아래 X·Y 입력 사용`, `Mark ${letter} in ${source.name}. Keyboard users can enter X and Y below`)} onClick={event => {
      if (event.detail === 0) { if (x.trim() && y.trim()) add(Number(x) / 100, Number(y) / 100); return; }
      const box = event.currentTarget.getBoundingClientRect(); const scale = Math.min(box.width / source.width, box.height / source.height); const width = source.width * scale, height = source.height * scale;
      add((event.clientX - box.left - (box.width - width) / 2) / width, (event.clientY - box.top - (box.height - height) / 2) / height);
    }}>
      <StoryColorImage blob={source.blob} alt={bt(`${source.name} 채색 원본`, `Coloring original ${source.name}`)} className="block h-full w-full object-contain" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${source.width} ${source.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">{marks.map((mark, index) => {
        const radius = Math.max(source.width, source.height) * .025; return <g key={index} transform={`translate(${mark.x * source.width} ${mark.y * source.height})`}><circle r={radius} fill="var(--color-panel)" stroke="var(--color-fg)" strokeWidth={radius * .12} /><text textAnchor="middle" dominantBaseline="central" fontSize={radius * 1.4} fontWeight="700" fill="var(--color-fg)">{mark.label}</text></g>;
      })}</svg>
    </button>
    <div className="grid grid-cols-3 gap-2">
      <label className="text-xs" htmlFor={`${id}-letter`}>{bt("A–F 마킹", "A–F mark")}<select id={`${id}-letter`} className={STORY_COLOR_FIELD} value={letter} disabled={disabled} onChange={event => { const next = STORY_COLOR_LABELS.find(value => value === event.target.value); if (next) setLetter(next); }}>{STORY_COLOR_LABELS.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="text-xs" htmlFor={`${id}-x`}>X (%)<input id={`${id}-x`} type="number" min={0} max={100} step="0.1" className={STORY_COLOR_FIELD} value={x} disabled={disabled} onChange={event => setX(event.target.value)} /></label>
      <label className="text-xs" htmlFor={`${id}-y`}>Y (%)<input id={`${id}-y`} type="number" min={0} max={100} step="0.1" className={STORY_COLOR_FIELD} value={y} disabled={disabled} onChange={event => setY(event.target.value)} /></label>
    </div>
    <button type="button" className={STORY_COLOR_BUTTON} disabled={disabled || !x.trim() || !y.trim() || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y)) || Number(x) < 0 || Number(x) > 100 || Number(y) < 0 || Number(y) > 100 || marks.length >= STORY_COLOR_LIMITS.maxMarks} onClick={() => add(Number(x) / 100, Number(y) / 100)}>{bt("입력 좌표에 마킹 추가", "Add mark at entered coordinates")}</button>
    <ul className="space-y-1">{marks.map((mark, index) => <li key={index} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{mark.label} · X {(mark.x * 100).toFixed(1)}% · Y {(mark.y * 100).toFixed(1)}%</span><button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} aria-label={bt(`${index + 1}번째 ${mark.label} 마킹 삭제`, `Remove mark ${index + 1} (${mark.label})`)} onClick={() => onMarks(marks.filter((_, at) => at !== index))}>{bt("마킹 삭제", "Remove mark")}</button></li>)}</ul>
    <button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} onClick={onRemove}>{bt("가져온 목록에서 제외", "Remove from the input list")}</button>
    {onExtractLineart && <StoryColorLineartControls disabled={disabled} onExtract={onExtractLineart} />}
  </section>;
}
const hex = (color: readonly [number, number, number]) => "#" + color.map(value => value.toString(16).padStart(2, "0")).join("");
function rgb(value: string): readonly [number, number, number] { return [Number.parseInt(value.slice(1, 3), 16), Number.parseInt(value.slice(3, 5), 16), Number.parseInt(value.slice(5, 7), 16)]; }
export function StoryColorPaletteEditor({ palette, disabled, onChange, onFile }: { readonly palette: StoryColorPalette; readonly disabled: boolean; readonly onChange: (palette: StoryColorPalette) => void; readonly onFile: (file: File) => void }) {
  const bt = useBilingual("studio.story.coloring"); const id = useId();
  return <fieldset disabled={disabled} className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-3"><legend className="px-1 text-sm font-semibold">{bt(`인물 ${palette.label}`, `Character ${palette.label}`)}</legend>
    {palette.reference && <><StoryColorImage blob={palette.reference.blob} alt={bt(`${palette.label} 실제 참조`, `Actual reference ${palette.label}`)} className="h-28 w-full rounded object-contain" /><button type="button" className={STORY_COLOR_BUTTON} onClick={() => onChange({ ...palette, reference: undefined })}>{bt(`${palette.label} 참조 해제`, `Remove reference ${palette.label}`)}</button></>}
    <label className="block min-h-11 text-xs" htmlFor={`${id}-reference`}>{bt(`${palette.label} 참조 이미지`, `Reference image ${palette.label}`)}<input id={`${id}-reference`} type="file" accept="image/png,image/jpeg,image/webp" className="mt-1 min-h-11 w-full min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) onFile(file); }} /></label>
    <div className="grid grid-cols-3 gap-2">{(["baseRgb", "shadowRgb", "highlightRgb"] as const).map((key, index) => <label key={key} htmlFor={`${id}-${key}`} className="min-w-0 text-xs">{[bt("밑색", "Base"), bt("음영", "Shadow"), bt("빛", "Highlight")][index]}<input id={`${id}-${key}`} type="color" className="mt-1 h-11 w-full min-w-11 rounded border border-line bg-panel" value={hex(palette[key])} onChange={event => onChange({ ...palette, [key]: rgb(event.target.value) })} /></label>)}</div>
  </fieldset>;
}
