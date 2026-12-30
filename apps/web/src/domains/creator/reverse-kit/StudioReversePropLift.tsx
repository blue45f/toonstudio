import { Box, Download, FlipHorizontal2, Loader2, SunMedium } from "lucide-react";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import { canExportStudioArtwork } from "../lift3d/studio-lift3d-prop-file";
import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import type { PlaceReverseProp, ReversePropGrip, ReversePropModel, ReversePropShape, ReversePropSource } from "./reverse-prop-lift";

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
  readonly isolate: Awaited<ReturnType<Engine["prepareReverseProp"]>>["isolate"];
  readonly askPlate?: boolean;
}
interface Props extends ReversePropSource {
  readonly name: string;
  readonly onPlaceProp?: PlaceReverseProp;
}

const action = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
const primary = action + " w-full bg-accent text-on-accent hover:bg-accent-2";
const secondary = action + " border border-line bg-card text-fg hover:bg-raised";
const rounded = { heightCm: 40, thicknessPercent: 55, flatBack: false };

function PropSizeHint({ model, grip }: { model: ReversePropModel; grip: ReversePropGrip | undefined }) {
  const t = useBilingual("creator.reverseKit.prop");
  const { widthMeters, heightMeters, depthMeters } = model;
  const mm = (meters: number) => Math.round(meters * 10_000) / 10;
  function hint() {
    switch (grip) {
      case "height":
        return t("손 소품은 높이 9~25cm의 얇은 판이나 둥근 통으로 시도해 보세요.",
          "For a handheld prop, try a flat or cylindrical shape 9–25 cm tall.");
      case "shape":
        return widthMeters > 0.118 || widthMeters < 0.05
          ? t("높이를 조절해 너비를 7cm 안팎으로 맞춰 보세요.",
            "Adjust the height until the prop is about 7 cm wide.")
          : t("이 모양은 쥐기 어려워요. 구멍 없이 폭이 고른 그림에 ‘얇게’나 ‘둥글게’를 써 보세요.",
            "Hard to grip. Try Thin or Round on an even shape without holes.");
      case "phone":
      case "cup":
        return (grip === "phone" ? t("얇은 판 모양이에요.", "Flat shape.") : t("둥근 통 모양이에요.", "Round shape."))
          + " " + t("‘손에 소품 들기’에서 인물의 크기와 자세에 맞는지 확인하세요.",
            "Use Hold a prop to check the fit for your character’s size and pose.");
      case "unavailable":
        return t("손에 맞는 모양인지 확인하지 못했어요.", "Could not check the grip for this shape.");
      default:
        return t("손에 맞는 모양인지 확인 중이에요…", "Checking the shape for a grip…");
    }
  }
  return <div role="status" aria-atomic="true" className="space-y-1 text-fg-2 [word-break:keep-all]">
    <p className="tabular-nums">{t("완성 크기 (약)", "Approx. size")} · {t("너비", "Width")} {mm(widthMeters)} mm
      {" · "}{t("높이", "Height")} {mm(heightMeters)} mm{" · "}{t("두께", "Depth")} {mm(depthMeters)} mm</p>
    <p>{hint()}</p>
  </div>;
}

export function StudioReversePropLift({ name, sourceDataUrl, sourceFileName, confirmed, extracted, onPlaceProp }: Props) {
  const t = useBilingual("creator.reverseKit.prop");
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [largest, setLargest] = useState(false);
  const [isolated, setIsolated] = useState<{ input: Prepared; body: StudioLift3dDecodedFile; url: string } | null>(null);
  const [shape, setShape] = useState<ReversePropShape>(rounded);
  const [rights, setRights] = useState<StudioLift3dLibraryRights>("unknown");
  const [commercial, setCommercial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"save" | "download" | null>(null);
  const session = useRef<AbortController | null>(null);
  const pending = useRef<AbortSignal | null>(null);
  const body = isolated?.input === prepared ? isolated : null;
  const decoded = prepared?.askPlate ? undefined : largest ? body?.body : prepared?.decoded;
  const request = useMemo(() => ({ prepared, decoded, name, shape }), [prepared, decoded, name, shape]);
  const [result, setResult] = useState<{ forRequest: typeof request; model: ReversePropModel; grip?: ReversePropGrip } | null>(null);
  const model = result?.forRequest === request ? result.model : null;
  const [saved, setSaved] = useState<ReversePropModel | null>(null);
  const done = saved !== null && saved === model;

  const resetBody = useCallback(() => {
    setIsolated(null);
    setResult(null);
    setSaved(null);
    setError(null);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    setPrepared(null);
    setLargest(false);
    resetBody();
  }, [resetBody]);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const owner = useApp.getState();
    session.current = controller;
    pending.current = null;
    setWorking(null);
    setRights("unknown");
    setCommercial(false);
    close();
    const unsubscribe = useApp.subscribe((state) => {
      if (state.userId !== owner.userId || state.authGeneration !== owner.authGeneration) controller.abort();
    });
    return () => {
      session.current = null;
      controller.abort();
      unsubscribe();
    };
  }, [close, confirmed, extracted, sourceDataUrl, sourceFileName]);

  useEffect(() => {
    const signal = session.current?.signal;
    if (!open || !confirmed || signal?.aborted || !signal) return;
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    signal.addEventListener("abort", abort, { once: true });
    const source = { sourceDataUrl, sourceFileName, confirmed, extracted };
    void import("./reverse-prop-lift").then(async (engine) => {
      try {
        const input = await engine.prepareReverseProp(source, attempt.signal);
        if (!attempt.signal.aborted) setPrepared({ engine, ...input });
      } catch (cause) {
        const plate = engine.reversePropPlateCandidate(cause);
        if (!plate) throw cause;
        if (!attempt.signal.aborted) setPrepared({ engine, decoded: plate, isolate: null, askPlate: true });
      }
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

  // 조각 선택을 바꿀 때만 PNG를 새로 만든다. 크기·조명 조절에는 같은 텍스처를 쓴다.
  useEffect(() => {
    const signal = session.current?.signal;
    if (!largest || !prepared?.isolate || !signal || signal.aborted) return;
    const task = new AbortController();
    const abort = () => task.abort();
    signal.addEventListener("abort", abort, { once: true });
    let url: string | undefined;
    void prepared.isolate(task.signal).then(({ body, preview }) => {
      if (task.signal.aborted) return;
      url = URL.createObjectURL(preview);
      setIsolated({ input: prepared, body, url });
    }).catch(() => {
      if (!task.signal.aborted) setError(t("조각을 분리하지 못했어요. 전체를 다시 보거나 더 작은 그림으로 시도해 주세요.",
        "Could not separate the pieces. Restore all pieces or try a smaller drawing."));
    });
    return () => {
      signal.removeEventListener("abort", abort);
      task.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [largest, prepared, t]);

  // 조절 중에는 예전 결과를 저장할 수 없다. 손을 멈춘 마지막 값으로 기하와 재질을 함께 만든다.
  useEffect(() => {
    const signal = session.current?.signal;
    const { prepared: input, decoded } = request;
    if (!open || !input || !decoded || !signal) return;
    const check = new AbortController();
    const abort = () => check.abort();
    signal.addEventListener("abort", abort, { once: true });
    setError(null);
    const timer = window.setTimeout(() => {
      if (signal.aborted) return;
      try {
        const next = input.engine.buildReverseProp(decoded, request.name, request.shape);
        setResult({ forRequest: request, model: next });
        setSaved(null);
        // 손 모양 안내가 늦어져도 일반 배치·저장은 막지 않는다.
        const show = (grip: ReversePropGrip) => {
          if (!check.signal.aborted) setResult(current => current?.model === next ? { ...current, grip } : current);
        };
        void input.engine.checkReversePropGrip(next, check.signal).then(show, () => show("unavailable"));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("모양을 바꿔 다시 시도해 주세요.", "Try a different shape."));
      }
    }, 120);
    return () => {
      signal.removeEventListener("abort", abort);
      check.abort();
      window.clearTimeout(timer);
    };
  }, [open, request, t]);

  const canDownload = canExportStudioArtwork(rights);
  async function commit(kind: "save" | "download") {
    const signal = session.current?.signal;
    if (!prepared || !model || !signal || signal.aborted || pending.current || (done && kind === "save")
      || (kind === "download" && !canDownload)) return;
    pending.current = signal;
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
      if (pending.current === signal) pending.current = null;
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
      {!extracted && !error && <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {t("여백이 없는 카드도 다음 단계에서 얇은 판으로 만들 수 있어요.",
          "You can also turn a card without a transparent margin into a thin plate in the next step.")}
      </p>}
      {feedback}
    </div>
  );

  const styles = [
    { label: t("얇게", "Thin"), thicknessPercent: 9, flatBack: false },
    { label: t("둥글게", "Round"), thicknessPercent: 55, flatBack: false },
    { label: t("평평한 뒤", "Flat back"), thicknessPercent: 32, flatBack: true },
  ];
  const surfaceToggle = secondary + " aria-pressed:border-accent aria-pressed:bg-accent-soft";
  const loading = <span role="status" className="inline-flex min-h-11 items-center gap-2 text-fg">
    <Loader2 size={16} className="animate-spin" aria-hidden />{t("모양을 만들고 있어요…", "Shaping your prop…")}</span>;
  if (!prepared || prepared.askPlate) return (
    <div className="space-y-2 rounded-xl border border-line bg-panel p-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
      {prepared ? <>
        <p role="status">{t("투명한 여백이 없어요. 카드나 표지판이라면 배경까지 그림 전체를 써요. 물체만 쓰려면 위 그림에서 눌러 주세요.",
          "There’s no transparent margin. Use the entire drawing, including the background, for a card or sign. To isolate an object, tap it above.")}</p>
        <button type="button" className={primary} onClick={() => {
          setShape({ ...shape, thicknessPercent: 9, flatBack: false });
          setPrepared({ ...prepared, askPlate: false });
        }}>{t("그림 전체를 얇은 판으로 만들기", "Make a thin plate from the whole drawing")}</button>
      </> : loading}
      <button type="button" className={secondary + " w-full"} onClick={close}>{t("취소", "Cancel")}</button>
    </div>
  );
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-2 text-xs leading-relaxed text-fg"
      disabled={working !== null}>
      <legend className="px-1 font-bold">{t("소품 입체화", "3D prop")}</legend>
      <div aria-busy={!model && !error} className="relative flex h-60 min-w-0 items-center justify-center rounded-lg bg-canvas">
        {result ? (
          <Suspense fallback={loading}>
            <PropPreview viewControls canDownloadGlb={canDownload} buffers={result.model.glb.buffers} material={result.model.glb.material}
              textureUrl={largest ? body?.url ?? null : extracted?.dataUrl ?? sourceDataUrl} />
          </Suspense>
        ) : error ? null : loading}
        {!model && result && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-panel/80">
          {error ? t("모양을 다시 선택해 주세요.", "Choose a different shape.") : loading}</span>}
      </div>
      {prepared.isolate && (
        <div className="space-y-1 [word-break:keep-all]">
          <p className="text-fg-2">{largest
            ? t("가장 큰 부분만 남겨요. 다른 조각은 소품 파일에서도 빠져요.", "Only the largest piece is included in the model and its texture.")
            : t("서로 떨어진 조각이 있어요. 본체만 남기거나 모두 쓸 수 있어요.", "There are separate pieces. Keep the main piece or use them all.")}</p>
          <button type="button" className={secondary + " w-full"} onClick={() => {
            resetBody();
            setLargest(!largest);
          }}>{largest ? t("모든 조각 다시 쓰기", "Restore all pieces") : t("가장 큰 부분만 쓰기", "Keep the largest piece")}</button>
        </div>
      )}
      <div className="grid grid-cols-3 gap-1">
        {styles.map(({ label, thicknessPercent, flatBack }) => (
          <button type="button" key={label} aria-pressed={shape.thicknessPercent === thicknessPercent && shape.flatBack === flatBack}
            onClick={() => setShape({ ...shape, thicknessPercent, flatBack })}
            className={surfaceToggle}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" className={surfaceToggle} aria-pressed={Boolean(shape.mirrorX)}
          onClick={() => setShape({ ...shape, mirrorX: !shape.mirrorX })}>
          <FlipHorizontal2 size={15} aria-hidden />{t("좌우 반전", "Mirror")}
        </button>
        <button type="button" className={surfaceToggle} aria-pressed={Boolean(shape.sceneLighting)}
          onClick={() => setShape({ ...shape, sceneLighting: !shape.sceneLighting })}>
          <SunMedium size={15} aria-hidden />{t("장면 조명", "Scene light")}
        </button>
      </div>
      <p className="text-fg-2 [word-break:keep-all]">{shape.sceneLighting
        ? t("장면의 빛에 따라 명암이 달라져요.", "Shading follows the scene lights.")
        : t("그림의 색과 명암을 그대로 써요.", "Keeps the colors and shading of your drawing.")}</p>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("소품 크기 선택", "Prop size presets")}>
        {[
          { heightCm: 14, label: t("손 소품 14cm", "Handheld 14 cm") },
          { heightCm: rounded.heightCm, label: t("기본 40cm", "Default 40 cm") },
        ].map(({ heightCm, label }) => (
          <button type="button" className={surfaceToggle} key={heightCm} aria-pressed={shape.heightCm === heightCm}
            onClick={() => { if (shape.heightCm !== heightCm) setShape({ ...shape, heightCm }); }}>
            {label}
          </button>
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
      {model && <PropSizeHint model={model} grip={result?.grip} />}
      <label className="block space-y-1 font-semibold">
        <span>{t("원화 이용 권리", "Artwork rights")}</span>
        <select className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-fg"
          value={rights} disabled={done} onChange={({ currentTarget }) => {
            setRights(canExportStudioArtwork(currentTarget.value) ? currentTarget.value : "unknown");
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
      {!canDownload && <p className="text-fg-2 [word-break:keep-all]">{done
        ? t("이 소품은 권리 확인이 필요해 장면 안에서만 쓸 수 있어요.", "This prop needs a rights review and can only be used in your scene.")
        : t("GLB 파일을 받으려면 저장하기 전에 원화 이용 권리를 선택하세요. 확인 전에도 장면에서 쓸 수 있어요.",
          "Select the artwork rights before saving to download a GLB. You can still use it in a scene.")}</p>}
      {canDownload && !extracted && <p className="text-fg-2 [word-break:keep-all]">
        {t("GLB에 그림이 포함돼요. 원본 파일 정보와 완전히 투명한 부분의 색은 제외해요.",
          "The GLB includes your drawing without the original file metadata or colors under fully transparent pixels.")}
      </p>}
      <div className="flex gap-1">
        <button type="button" className={secondary + " flex-1"} disabled={!model || !canDownload}
          onClick={() => void commit("download")}>
          <Download size={14} aria-hidden />{t("GLB 파일 받기", "Download GLB")}
        </button>
        <button type="button" className={secondary} onClick={close}>{done ? t("닫기", "Close") : t("취소", "Cancel")}</button>
      </div>
    </fieldset>
  );
}
