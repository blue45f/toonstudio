import { Box, Download, Loader2 } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import type { PlaceReverseProp, ReversePropModel, ReversePropShape, ReversePropSource } from "./reverse-prop-lift";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";

const PropPreview = lazyRetry(
  () => import("../lift3d/StudioLift3dPreview").then((module) => ({ default: module.StudioLift3dPreview })),
  "StudioLift3dPreview",
);
type Engine = typeof import("./reverse-prop-lift");
interface Prepared {
  readonly engine: Engine;
  readonly decoded: StudioLift3dDecodedFile;
}
interface Props extends ReversePropSource {
  readonly name: string;
  readonly onPlaceProp?: PlaceReverseProp;
}

const action = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
const primary = action + " w-full bg-accent text-on-accent hover:bg-accent-2";
const secondary = action + " border border-line bg-card text-fg hover:bg-raised";
const rounded = { heightCm: 40, thicknessPercent: 55, flatBack: false };

export function StudioReversePropLift({ name, sourceDataUrl, sourceFileName, confirmed, extracted, onPlaceProp }: Props) {
  const t = useBilingual("creator.reverseKit.prop");
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [shape, setShape] = useState<ReversePropShape>(rounded);
  const [rights, setRights] = useState<StudioLift3dLibraryRights>("unknown");
  const [commercial, setCommercial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"save" | "download" | null>(null);
  const session = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const request = useMemo(() => ({ prepared, name, shape }), [prepared, name, shape]);
  const [result, setResult] = useState<{ forRequest: typeof request; model: ReversePropModel } | null>(null);
  const model = result?.forRequest === request ? result.model : null;
  const [saved, setSaved] = useState<ReversePropModel | null>(null);
  const done = saved !== null && saved === model;

  useLayoutEffect(() => {
    const controller = new AbortController();
    const owner = useApp.getState();
    session.current = controller;
    const unsubscribe = useApp.subscribe((state) => {
      if (state.userId !== owner.userId || state.authGeneration !== owner.authGeneration) controller.abort();
    });
    return () => {
      session.current = null;
      controller.abort();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const signal = session.current?.signal;
    if (!open || !confirmed || signal?.aborted || !signal) return;
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    signal.addEventListener("abort", abort, { once: true });
    const source = { sourceDataUrl, sourceFileName, confirmed, extracted };
    void import("./reverse-prop-lift").then(async (engine) => {
      const decoded = await engine.prepareReverseProp(source, attempt.signal);
      if (!attempt.signal.aborted) setPrepared({ engine, decoded });
    }).catch((cause: unknown) => {
      if (attempt.signal.aborted) return;
      setOpen(false);
      setError(cause instanceof Error ? cause.message : t("그림을 읽지 못했어요.", "Could not read the image."));
    });
    return () => {
      signal.removeEventListener("abort", abort);
      attempt.abort();
    };
  }, [confirmed, extracted, open, sourceDataUrl, sourceFileName, t]);

  // 조절 중에는 예전 결과를 저장할 수 없다. 손을 멈춘 마지막 값으로 기하와 재질을 함께 만든다.
  useEffect(() => {
    const signal = session.current?.signal;
    const { prepared: input } = request;
    if (!open || !input || !signal) return;
    setError(null);
    const timer = window.setTimeout(() => {
      if (signal.aborted) return;
      try {
        const next = input.engine.buildReverseProp(input.decoded, request.name, request.shape);
        setResult({ forRequest: request, model: next });
        setSaved(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("모양을 바꿔 다시 시도해 주세요.", "Try a different shape."));
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, request, t]);

  const canDownload = rights === "owned" || rights === "public-domain";
  async function commit(kind: "save" | "download") {
    const signal = session.current?.signal;
    if (!prepared || !model || !signal || signal.aborted || pending.current || (done && kind === "save")
      || (kind === "download" && !canDownload)) return;
    pending.current = true;
    setWorking(kind);
    setError(null);
    try {
      if (kind === "download") await prepared.engine.downloadReverseProp(model, { status: rights, commercialUse: commercial }, signal);
      else {
        await prepared.engine.sendReverseProp(model, { status: rights, commercialUse: commercial }, signal, onPlaceProp);
        if (!signal.aborted) setSaved(model);
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : t("저장하지 못했어요.", "Unable to save."));
    } finally {
      pending.current = false;
      if (!signal.aborted) setWorking(null);
    }
  }

  const feedback = error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-2 text-fg">{error}</p>;
  if (!confirmed) return null;
  if (!open) return (
    <div className="space-y-2">
      <button type="button" className={primary} onClick={() => { setError(null); setOpen(true); }}>
        <Box size={16} aria-hidden />
        {extracted ? t("소품 입체화", "Make a 3D prop") : t("투명 PNG로 바로 입체화", "Use transparent PNG directly")}
      </button>
      {feedback}
    </div>
  );

  const styles = [
    { label: t("얇게", "Thin"), thicknessPercent: 9, flatBack: false },
    { label: t("둥글게", "Round"), thicknessPercent: 55, flatBack: false },
    { label: t("평평한 뒤", "Flat back"), thicknessPercent: 32, flatBack: true },
  ];
  const loading = <span role="status" className="inline-flex min-h-11 items-center gap-2 text-fg">
    <Loader2 size={16} className="animate-spin" aria-hidden />{t("모양을 만들고 있어요…", "Shaping your prop…")}</span>;
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-2 text-xs leading-relaxed text-fg"
      disabled={working !== null}>
      <legend className="px-1 font-bold">{t("소품 입체화", "3D prop")}</legend>
      <div aria-busy={!model && !error} className="relative flex h-60 min-w-0 items-center justify-center rounded-lg bg-canvas">
        {result ? (
          <Suspense fallback={loading}>
            <PropPreview viewControls canDownloadGlb={canDownload} buffers={result.model.glb.buffers} material={result.model.glb.material}
              textureUrl={result.model.glb.metrics.textureByteLength > 0 ? extracted?.dataUrl ?? sourceDataUrl : null} />
          </Suspense>
        ) : error ? null : loading}
        {!model && result && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-panel/80">
          {error ? t("모양을 다시 선택해 주세요.", "Choose a different shape.") : loading}</span>}
      </div>
      <div className="grid grid-cols-3 gap-1">
        {styles.map(({ label, thicknessPercent, flatBack }) => (
          <button type="button" key={label} aria-pressed={shape.thicknessPercent === thicknessPercent && shape.flatBack === flatBack}
            onClick={() => setShape({ ...shape, thicknessPercent, flatBack })}
            className={secondary + " aria-pressed:border-accent aria-pressed:bg-accent-soft"}>{label}</button>
        ))}
      </div>
      {([
        ["heightCm", t("높이", "Height"), "cm", 5, 300],
        ["thicknessPercent", t("두께", "Depth"), "%", 3, 100],
      ] as const).map(([key, label, unit, min, max]) => (
        <label key={key} className="flex min-h-11 items-center gap-2">
          <span className="shrink-0 font-semibold">{label}</span>
          <input className="h-11 min-w-0 flex-1 cursor-pointer accent-accent" type="range" min={min} max={max}
            aria-label={label} aria-valuetext={shape[key] + " " + unit}
            value={shape[key]} onChange={(event) => setShape({ ...shape, [key]: event.currentTarget.valueAsNumber })} />
          <span className="min-w-12 text-right tabular-nums">{shape[key]} {unit}</span>
        </label>
      ))}
      <label className="block space-y-1 font-semibold">
        <span>{t("원화 이용 권리", "Artwork rights")}</span>
        <select className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-fg"
          value={rights} disabled={done} onChange={({ currentTarget }) => {
            setRights(currentTarget.value as StudioLift3dLibraryRights);
            setCommercial(false);
          }}>
          <option value="unknown">{t("확인 필요", "Needs review")}</option>
          <option value="owned">{t("내가 만든 원화", "My own artwork")}</option>
          <option value="public-domain">{t("퍼블릭 도메인", "Public domain")}</option>
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-4 shrink-0 accent-accent"
          checked={commercial} disabled={done || rights === "unknown"}
          onChange={({ currentTarget }) => setCommercial(currentTarget.checked)} />
        {t("상업적 이용 가능", "Commercial use allowed")}
      </label>
      {feedback}
      {done && <p role="status" className="font-semibold">{onPlaceProp
        ? t("장면에 놓았어요.", "Placed in your scene.") : t("장면 소품함에 저장했어요.", "Saved to your prop library.")}</p>}
      <button type="button" className={primary} disabled={!model || done} onClick={() => void commit("save")}>
        {working === "save" && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {onPlaceProp ? t("장면에 놓기", "Place in scene") : t("장면 소품함에 저장", "Save to prop library")}
      </button>
      {!canDownload && <p className="text-fg-2">{t("GLB 파일을 반출하려면 원화 이용 권리를 확인해 주세요.", "Confirm artwork rights before downloading the GLB file.")}</p>}
      <div className="flex gap-1">
        <button type="button" className={secondary + " flex-1"} disabled={!model || !canDownload}
          onClick={() => void commit("download")}>
          <Download size={14} aria-hidden />{t("GLB 파일 받기", "Download GLB")}
        </button>
        <button type="button" className={secondary} onClick={() => {
          setOpen(false);
          setResult(null);
          setPrepared(null);
          setSaved(null);
          setError(null);
        }}>{done ? t("닫기", "Close") : t("취소", "Cancel")}</button>
      </div>
    </fieldset>
  );
}
