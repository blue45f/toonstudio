import { useEffect, useMemo, useRef, useState } from "react";
import { parseStudioEditableFrameSource, type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buildStudioEditableFrame } from "./studio-editable-frame-builder";

export interface StudioEditableFrameSourceEditorProps {
  readonly source: StudioEditableFrameSource;
  readonly onChange: (source: StudioEditableFrameSource) => void;
  readonly onApply: (source: StudioEditableFrameSource) => boolean | Promise<boolean>;
  readonly targetKey: string;
  readonly disabled?: boolean;
}

export function StudioEditableFrameSourceEditor(props: StudioEditableFrameSourceEditorProps) {
  return <FrameEditorSession key={props.targetKey} {...props} />;
}

function FrameEditorSession({ source, onChange, onApply, disabled = false }: StudioEditableFrameSourceEditorProps) {
  const pick = useBilingual("studio.editableFrameSource");
  const [vertexIndex, setVertexIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [inputError, setInputError] = useState("");
  const [status, setStatus] = useState<{ key: string; text: string } | null>(null);
  const generation = useRef(0), mounted = useRef(true);
  const key = JSON.stringify(source);
  const admitted = parseStudioEditableFrameSource(source);
  const selected = Math.max(0, Math.min(vertexIndex, source.vertices.length - 1));
  const vertex = source.vertices[selected];
  const preview = useMemo(() => buildStudioEditableFrame({ id: "frame-preview", source }), [source]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, [disabled]);
  const change = (next: StudioEditableFrameSource) => {
    if (disabled || busy) return;
    if (!parseStudioEditableFrameSource(next)) {
      setInputError(pick("좌표는 -30000~30000, 모서리 반경은 0~8192 사이의 숫자로 입력해 주세요.",
        "Enter finite coordinates between -30000 and 30000, and corner radii between 0 and 8192."));
      return;
    }
    setInputError("");
    setStatus(null);
    onChange(next);
  };
  const apply = async () => {
    if (disabled || busy || !admitted || !preview.ok || inputError) return;
    const request = generation.current;
    setBusy(true);
    setStatus(null);
    try {
      const applied = await onApply(admitted);
      if (generation.current === request) setStatus({ key, text: applied
        ? pick("선택한 컷의 꼭짓점과 모서리를 적용했어요.", "The selected panel's vertices and corners were updated.")
        : pick("원고나 선택이 바뀌어 컷에 적용하지 못했어요.", "The manuscript or selection changed. The panel was not updated.") });
    } catch {
      if (generation.current === request) setStatus({ key, text: pick("컷에 적용하지 못했어요. 다시 시도해 주세요.", "The panel could not be updated. Try again.") });
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return <section data-testid="studio-editable-frame-source-editor" aria-label={pick("컷 프레임 원본 편집", "Edit panel frame source")}
    className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]">
    <h3 className="font-semibold">{pick("컷 꼭짓점과 모서리", "Panel vertices and corners")}</h3>
    <fieldset disabled={disabled || busy || !admitted} className="flex min-w-0 flex-col gap-2 disabled:opacity-60">
      <label className="flex min-w-0 flex-col gap-1">{pick("편집할 꼭짓점", "Vertex to edit")}
        <select className="min-h-11 min-w-0 rounded border border-line bg-field px-2" value={selected}
          onChange={(event) => { setVertexIndex(Number(event.target.value)); setInputError(""); }}>
          {source.vertices.map((_point, index) => <option key={index} value={index}>{pick("꼭짓점", "Vertex")} {index + 1}</option>)}
        </select>
      </label>
      {vertex ? <div className="grid min-w-0 grid-cols-2 gap-2">
        {(["x", "y", "cornerRadius"] as const).map((field) => <label key={field} className="flex min-w-0 flex-col gap-1">
          {field === "x" ? pick("꼭짓점 가로 좌표", "Vertex horizontal coordinate")
            : field === "y" ? pick("꼭짓점 세로 좌표", "Vertex vertical coordinate") : pick("꼭짓점 모서리 반경", "Vertex corner radius")}
          <input type="number" className="min-h-11 min-w-0 rounded border border-line bg-field px-2 tabular-nums"
            min={field === "cornerRadius" ? 0 : -30000} max={field === "cornerRadius" ? 8192 : 30000} step="any"
            value={vertex[field]} onChange={(event) => change({ ...source, vertices: source.vertices.map((point, index) =>
              index === selected ? { ...point, [field]: event.target.valueAsNumber } : point) })} />
        </label>)}
      </div> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={source.vertices.length >= 64} className="min-h-11 rounded border border-line bg-field px-3 disabled:opacity-50"
          onClick={() => {
            const next = source.vertices[(selected + 1) % source.vertices.length];
            if (!vertex || !next || source.vertices.length >= 64) return;
            change({ ...source, vertices: [...source.vertices.slice(0, selected + 1),
              { x: (vertex.x + next.x) / 2, y: (vertex.y + next.y) / 2, cornerRadius: 0 }, ...source.vertices.slice(selected + 1)] });
            setVertexIndex(selected + 1);
          }}>{pick("다음 변에 꼭짓점 추가", "Add vertex on next edge")}</button>
        <button type="button" disabled={source.vertices.length <= 3} className="min-h-11 rounded border border-line bg-field px-3 disabled:opacity-50"
          onClick={() => {
            if (source.vertices.length <= 3) return;
            change({ ...source, vertices: source.vertices.filter((_point, index) => index !== selected) });
          }}>{pick("선택 꼭짓점 삭제", "Delete selected vertex")}</button>
      </div>
    </fieldset>
    {preview.ok ? <svg role="img" aria-label={pick("편집한 컷 프레임 미리보기", "Edited panel frame preview")}
      viewBox={`-4 -4 ${preview.frame.width + 8} ${preview.frame.height + 8}`} className="h-40 max-w-full rounded border border-line bg-canvas">
      <polygon points={preview.frame.points?.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg> : <p role="alert">{preview.reason}</p>}
    {inputError ? <p role="alert">{inputError}</p> : null}
    <button type="button" disabled={disabled || busy || !preview.ok || !admitted || !!inputError} onClick={() => void apply()}
      className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
      {busy ? pick("컷 적용 중…", "Applying panel…") : pick("선택한 컷에 적용", "Apply to selected panel")}
    </button>
    {status?.key === key ? <p role="status" aria-live="polite">{status.text}</p> : null}
  </section>;
}
