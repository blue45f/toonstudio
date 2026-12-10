import { useEffect, useRef, useState } from "react";
import { parseStudioProceduralSvgSource, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioProceduralBubbleControls } from "./StudioProceduralBubbleControls";
import { StudioSmartCharacterComposer } from "./StudioSmartCharacterComposer";
import { buildStudioProceduralSvgAsset } from "./studio-procedural-svg-render";
import type { StudioSmartEditorAsset } from "./studio-smart-editor-insertion";
import type { EdSmartCharacterPartSlot } from "./studio-smart-editor-magic-suite";

export interface StudioProceduralSvgSourceEditorProps {
  readonly source: StudioProceduralSvgSource;
  readonly onChange: (source: StudioProceduralSvgSource) => void;
  readonly onApply: (source: StudioProceduralSvgSource) => boolean | Promise<boolean>;
  readonly disabled?: boolean;
  /** 요소·원고가 바뀌면 이전 미리보기와 완료 안내를 함께 폐기한다. */
  readonly targetKey: string;
}

export function StudioProceduralSvgSourceEditor(props: StudioProceduralSvgSourceEditorProps) {
  return <SourceEditorSession key={props.targetKey} {...props} />;
}

function SourceEditorSession({ source, onChange, onApply, disabled = false }: StudioProceduralSvgSourceEditorProps) {
  const pick = useBilingual("studio.proceduralSvgSource");
  const [partIndex, setPartIndex] = useState(0);
  const [characterPart, setCharacterPart] = useState<EdSmartCharacterPartSlot>("front_hair");
  const [preview, setPreview] = useState<{ key: string; asset?: StudioSmartEditorAsset; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [status, setStatus] = useState<{ key: string; text: string } | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const key = JSON.stringify(source);
  const admitted = parseStudioProceduralSvgSource(source);
  const previewFailure = pick("미리보기를 만들지 못했어요.", "The preview could not be created.");
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, [disabled]);
  useEffect(() => {
    let active = true;
    void buildStudioProceduralSvgAsset(source).then((asset) => {
      if (active) setPreview({ key, asset });
    }, (error: unknown) => {
      if (active) setPreview({ key, error: error instanceof Error ? error.message : previewFailure });
    });
    return () => { active = false; };
  }, [source, key, previewFailure, previewAttempt]);
  const current = preview?.key === key ? preview : null;
  const selectedPart = source.kind === "merged-bubble" ? Math.min(partIndex, source.parts.length - 1) : 0;
  const params = source.kind === "bubble" ? source.params : source.kind === "merged-bubble" ? source.parts[selectedPart]?.params : null;
  const apply = async () => {
    if (busy || disabled || !admitted || !current?.asset) return;
    const request = generation.current;
    setBusy(true);
    setStatus(null);
    try {
      const applied = await onApply(admitted);
      if (generation.current === request) setStatus({ key, text: applied
        ? pick("선택한 요소의 편집 원본을 적용했어요.", "The selected element was updated.")
        : pick("원고나 선택이 바뀌어 적용하지 못했어요. 현재 요소를 확인해 주세요.", "The manuscript or selection changed. Check the current element.") });
    } catch {
      if (generation.current === request) setStatus({ key, text: pick("원본을 적용하지 못했어요. 다시 시도해 주세요.", "The source could not be applied. Try again.") });
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return <section aria-label={pick("SVG 생성 원본 편집", "Edit SVG source settings")} data-testid="studio-procedural-svg-source-editor"
    className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]">
    <h3 className="font-semibold">{pick("선택한 벡터의 생성 설정", "Selected vector settings")}</h3>
    <fieldset disabled={disabled || busy || !admitted} className="flex min-w-0 flex-col gap-2 disabled:opacity-60">
      {source.kind === "merged-bubble" ? <label className="flex min-w-0 flex-col gap-1">{pick("연결 말풍선 구성 요소", "Joined bubble component")}
        <select value={selectedPart} className="min-h-11 rounded border border-line bg-field px-2"
          onChange={(event) => setPartIndex(Number(event.target.value))}>
          {source.parts.map((_part, index) => <option key={index} value={index}>{pick("말풍선", "Bubble")} {index + 1}</option>)}
        </select>
      </label> : null}
      {admitted && params ? <StudioProceduralBubbleControls params={params} onChange={(next) => {
        if (source.kind === "bubble") onChange({ ...source, params: next });
        else if (source.kind === "merged-bubble") onChange({ ...source,
          parts: source.parts.map((part, index) => index === selectedPart ? { ...part, params: next } : part) });
      }} /> : null}
      {admitted && source.kind === "character" ? <StudioSmartCharacterComposer state={source.state}
        onChange={(state) => onChange({ ...source, state })} selectedPart={characterPart} onSelectPart={setCharacterPart} disabled={disabled || busy} /> : null}
    </fieldset>
    {current?.asset ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(current.asset.svg)}`}
      width={current.asset.width} height={current.asset.height} alt={pick("편집한 벡터 미리보기", "Edited vector preview")}
      className="max-h-48 max-w-full self-center object-contain" />
      : <p role="status">{current?.error ?? pick("미리보기를 만드는 중…", "Creating preview…")}</p>}
    {current?.error ? <button type="button" disabled={disabled || busy} className="min-h-11 rounded border border-line bg-field px-3 disabled:opacity-50"
      onClick={() => { setPreview(null); setPreviewAttempt((attempt) => attempt + 1); }}>
      {pick("미리보기 다시 만들기", "Retry preview")}
    </button> : null}
    <button type="button" disabled={disabled || busy || !current?.asset || !admitted} onClick={() => void apply()}
      className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
      {busy ? pick("원본 적용 중…", "Applying settings…") : pick("선택한 요소에 적용", "Apply to selected element")}
    </button>
    {status?.key === key ? <p role="status" aria-live="polite">{status.text}</p> : null}
  </section>;
}
