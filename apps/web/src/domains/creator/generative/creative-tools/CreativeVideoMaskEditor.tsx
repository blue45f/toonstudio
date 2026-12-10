import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CreativeMaskEditor } from "./CreativeMaskEditor";
import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import type { CreativeReference } from "./creative-provider-schema";
import { inspectCreativeVideoMaskSource, planCreativeVideoMask } from "./creative-video-mask-plan";

interface Props {
  readonly source: CreativeReference | null;
  readonly disabled?: boolean;
  readonly onMaskChange: (mask: CreativeReference | null) => void;
}

export function CreativeVideoMaskEditor({ source, ...props }: Props) {
  const t = useBilingual("studio.creative.videoMask");
  if (!source) return <p className="text-sm leading-6 text-fg-2">{t("원본 영상 하나를 추가하면 수정할 구간과 영역을 직접 선택할 수 있어요.", "Add one source video to select an edit interval and region here.")}</p>;
  return <CreativeVideoMaskSession key={source.id} {...props} source={source} />;
}

function CreativeVideoMaskSession({ source, disabled = false, onMaskChange }: Omit<Props, "source"> & { readonly source: CreativeReference }) {
  const t = useBilingual("studio.creative.videoMask"); const id = useId();
  const [frameTime, setFrameTime] = useState(0);
  const [startSec, setStartSec] = useState(0); const [endSec, setEndSec] = useState(source.durationSec ?? 0);
  const [frame, setFrame] = useState<CreativeReference | null>(null);
  const [area, setArea] = useState<CreativeReference | null>(null);
  const [mask, setMask] = useState<CreativeReference | null>(null);
  const [work, setWork] = useState<"frame" | "encode" | null>(null);
  const [progress, setProgress] = useState(0); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null); const video = useRef<HTMLVideoElement>(null);
  const currentSource = useRef(source); currentSource.current = source;
  const callback = useRef(onMaskChange); callback.current = onMaskChange;
  useEffect(() => { callback.current(null); return () => { controller.current?.abort(); }; }, []);
  const invalidate = useCallback(() => {
    controller.current?.abort(); controller.current = null; setWork(null); setMask(null); setError(""); setNotice(""); callback.current(null);
  }, []);
  const updateArea = useCallback((next: CreativeReference | null) => { invalidate(); setArea(next); }, [invalidate]);
  const sourceError = useMemo(() => {
    try { inspectCreativeVideoMaskSource(source); return ""; } catch (cause) { return cause instanceof Error ? cause.message : String(cause); }
  }, [source]);
  const rangeError = useMemo(() => {
    if (sourceError) return "";
    try { planCreativeVideoMask(source, { startSec, endSec }); return ""; } catch (cause) { return cause instanceof Error ? cause.message : String(cause); }
  }, [source, sourceError, startSec, endSec]);
  const locked = disabled || work !== null;

  async function captureFrame() {
    if (locked || sourceError) return;
    video.current?.pause();
    invalidate(); setFrame(null); setArea(null);
    const next = new AbortController(); controller.current = next; setWork("frame");
    try {
      const { captureCreativeVideoMaskFrame } = await import("./creative-video-mask-export");
      if (next.signal.aborted) return;
      const result = await captureCreativeVideoMaskFrame(source, frameTime, next.signal);
      if (next.signal.aborted || controller.current !== next || currentSource.current !== source) return;
      setFrame(result);
    } catch (cause) { if (!next.signal.aborted && controller.current === next) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (controller.current === next) { controller.current = null; setWork(null); } }
  }

  async function generateMask() {
    if (locked || !area || sourceError || rangeError) return;
    invalidate(); const next = new AbortController(); controller.current = next; setWork("encode"); setProgress(0);
    try {
      const { createCreativeVideoMask } = await import("./creative-video-mask-export");
      if (next.signal.aborted) return;
      const result = await createCreativeVideoMask(source, area, { startSec, endSec }, next.signal, (ratio) => {
        if (!next.signal.aborted && controller.current === next) setProgress(ratio);
      });
      if (next.signal.aborted || controller.current !== next || currentSource.current !== source) return;
      setMask(result); callback.current(result); setNotice(t("영상 마스크를 입력에 연결했어요. 유료 생성 전에 아래 미리보기를 확인해 주세요.", "The video mask is attached. Review the preview below before starting a paid generation."));
    } catch (cause) { if (!next.signal.aborted && controller.current === next) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (controller.current === next) { controller.current = null; setWork(null); } }
  }

  return <section aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg">
    <h3 id={`${id}-title`} className="text-base font-semibold">{t("영상 구간·영역 마스크 만들기", "Create a video interval and region mask")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("원본은 그대로 두고 같은 크기·길이의 무음 흑백 마스크를 이 브라우저에서 만들어요. 선택 구간의 흰 영역만 수정하도록 요청하며, 영역 위치는 구간 내내 고정돼요. 움직이는 물체를 자동으로 추적하지 않아요.", "Create a silent black-and-white mask in this browser with the source dimensions and duration. White regions request edits during the selected interval. The region stays fixed; moving objects are not tracked.")}</p>
    {sourceError ? <p role="status" className="text-sm leading-6 text-fg-2">{sourceError}</p> : <>
      <video ref={video} src={source.dataUrl} controls muted playsInline preload="metadata" aria-label={t("영역 선택 원본 영상", "Source video for region selection")} className="max-h-80 w-full rounded-xl bg-black" onTimeUpdate={(event) => {
        const time = event.currentTarget.currentTime;
        if (!locked && Number.isFinite(time)) setFrameTime(Math.min(time, Math.max(0, (source.durationSec ?? 0) - 0.001)));
      }} />
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{t("수정 요청 구간", "Requested edit interval")}</legend>
        <label className="grid gap-1 text-xs text-fg-2">{t("시작 (초)", "Start (seconds)")}<input type="number" min={0} max={source.durationSec} step="any" value={startSec} onChange={(event) => { invalidate(); setStartSec(Number(event.target.value)); }} className={CREATIVE_FIELD} /></label>
        <label className="grid gap-1 text-xs text-fg-2">{t("끝 (초)", "End (seconds)")}<input type="number" min={0} max={source.durationSec} step="any" value={endSec} onChange={(event) => { invalidate(); setEndSec(Number(event.target.value)); }} className={CREATIVE_FIELD} /></label>
      </fieldset>
      {rangeError ? <p role="alert" className="text-sm leading-6 text-fg">{rangeError}</p> : null}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="grid gap-1 text-xs text-fg-2">{t("영역 선택 기준 시각 (초)", "Region reference time (seconds)")}<input type="number" min={0} max={Math.max(0, (source.durationSec ?? 0) - 0.001)} step="any" value={frameTime} disabled={locked} className={CREATIVE_FIELD} onChange={(event) => {
          const next = Number(event.target.value); setFrameTime(next);
          if (video.current && Number.isFinite(next) && next >= 0 && next < (source.durationSec ?? 0)) { video.current.pause(); video.current.currentTime = next; }
        }} /></label>
        <button type="button" className={CREATIVE_BUTTON} disabled={locked} onClick={() => void captureFrame()}>{t("이 프레임에서 영역 선택", "Select a region on this frame")}</button>
      </div>
      {frame ? <CreativeMaskEditor source={frame} onMaskChange={updateArea} disabled={locked} allowRectangle /> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={CREATIVE_BUTTON} disabled={locked || !area || Boolean(rangeError)} onClick={() => void generateMask()}>{t("영상 마스크 만들기", "Create video mask")}</button>
        {work ? <button type="button" className={CREATIVE_BUTTON} onClick={() => { invalidate(); setNotice(t("마스크 만들기를 취소했어요. 원본 영상은 그대로예요.", "Mask creation was cancelled. The source video is unchanged.")); }}>{t("마스크 만들기 취소", "Cancel mask creation")}</button> : null}
      </div>
      {work ? <p role="status" className="text-sm text-fg-2">{work === "frame" ? t("기준 프레임을 읽고 있어요…", "Reading the reference frame…") : t(`영상 마스크를 만들고 있어요… ${Math.round(progress * 100)}%`, `Creating the video mask… ${Math.round(progress * 100)}%`)}</p> : null}
      {mask ? <div className="space-y-2 rounded-xl border border-line p-3">
        <video src={mask.dataUrl} controls muted playsInline preload="metadata" aria-label={t("전송할 흑백 영상 마스크", "Black-and-white video mask to send")} className="max-h-64 w-full rounded-lg bg-black" />
        <p className="text-xs text-fg-2">{mask.width} × {mask.height} · {mask.durationSec?.toFixed(3)}{t("초", "s")}</p>
        <a href={mask.dataUrl} download={mask.name} className={CREATIVE_BUTTON + " inline-flex items-center"}>{t("영상 마스크 다운로드", "Download video mask")}</a>
      </div> : null}
    </>}
    {notice ? <p role="status" className="text-sm leading-6 text-fg-2">{notice}</p> : null}
    {error ? <p role="alert" className="text-sm leading-6 text-fg">{error}</p> : null}
    <p className="text-xs leading-5 text-fg-3">{t("직접 만들기는 20초·207만 픽셀 이내에서 지원돼요. 공급자가 반환한 영상의 마스크 밖 화면과 원본 음성의 보존 여부는 결과에서 확인해야 해요. 브라우저가 지원하지 않으면 같은 크기·길이의 외부 마스크 영상을 참조 파일에 추가할 수 있어요.", "Authoring supports up to 20 seconds and 2.07 megapixels. Review the provider output to check regions outside the mask and the original audio. If this browser cannot encode the mask, add an external mask with the same dimensions and duration as a reference file.")}</p>
  </section>;
}
