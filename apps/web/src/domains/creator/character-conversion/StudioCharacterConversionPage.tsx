import { Box, Brush, Coins, Cpu, Download, Layers, Link2, PenTool } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { Container } from "@/shared/components/container";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { formatStudio3dByteLimit, resolveStudio3dUploadLimitPolicy } from "../import-safety/studio-3d-upload-limit-policy";
import { Studio3dIllustration } from "../scene-3d/viewport-ui/Studio3dIllustration";
import "../scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";
import { resolveStudioBg3dGlbErrorFromCause } from "../status-i18n/studio-producer-error-i18n-glb";
import {
  buildCharacterConversionManifestCsv,
  downloadCharacterConversionCsv,
  parseConversionKindParam,
  parseConversionQualityParam,
  parseShapeEngineParam,
  type ConversionDirection,
} from "./character-conversion-csv";
import {
  CharacterCameraOrbitCompass,
  CharacterPassVisualDot,
} from "./CharacterConversionVisuals";
import { downloadConversion, prepareCharacterImage } from "./conversion-browser";
import {
  CHARACTER_VIEWS,
  CONVERSION_STYLES,
  DEFAULT_CONVERSION_SETTINGS,
  PASS_LABELS,
  QUALITY_PROFILES,
  VIEW_LABELS,
  validateReferenceSet,
  type CharacterRender,
  type CharacterView,
  type ConversionSettings,
  type PreparedCharacterImage,
  type RenderPass,
  type ShapeEngine,
} from "./conversion-contract";
import { buildCharacterKit } from "./conversion-kit";
import { CharacterConvertVisualStrip } from "./CharacterConvertVisualStrip";
import { ConversionFilePicker } from "./ConversionFilePicker";

const VIEW_LABELS_EN: Record<CharacterView, string> = { front: "Front", left: "Left", back: "Back", right: "Right" };
const PASS_LABELS_EN: Record<RenderPass, string> = {
  beauty: "Base color",
  cel: "Cel shading",
  depth: "Depth",
  normal: "Normals",
  lineart: "Line art",
  mask: "Silhouette",
};
const CONVERSION_STYLE_LABELS_EN: Record<keyof typeof CONVERSION_STYLES, string> = {
  webtoon: "Color webtoon",
  anime: "Anime cel",
  ink: "Black & white manga",
  watercolor: "Watercolor illustration",
};
const QUALITY_PROFILE_LABELS_EN: Record<keyof typeof QUALITY_PROFILES, string> = {
  draft: "Draft",
  balanced: "Balanced",
  detail: "Detailed",
};

const BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-raised px-4 py-2 text-sm font-semibold hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
const FIELD = "mt-1 block min-h-11 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SUMMARY = "flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY = "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg bg-accent px-6 text-base font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
function PreviewPng({ bytes, label }: { bytes: Uint8Array; label: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const next = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" })); setUrl(next); return () => URL.revokeObjectURL(next); }, [bytes]);
  return url ? <img src={url} alt={label} className="aspect-square w-full rounded-xl bg-bg object-contain" /> : null;
}
export function StudioCharacterConversionPage() {
  const bt = useBilingual("StudioCharacterConversionPage");
  const local3dLimitLabel = formatStudio3dByteLimit(resolveStudio3dUploadLimitPolicy().maxLocalModelBytes);
  useDocumentTitle(bt("캐릭터 2D ↔ 3D", "Character 2D ↔ 3D"));
  const [searchParams, setSearchParams] = useSearchParams();
  const [kind, setKind] = useState<ConversionDirection>(() => parseConversionKindParam(searchParams.get("kind")));
  const [engine, setEngine] = useState<ShapeEngine>(() => parseShapeEngineParam(searchParams.get("engine")));
  const [files, setFiles] = useState<Partial<Record<CharacterView, File>>>({});
  const [model, setModel] = useState<File>();
  const [settings, setSettings] = useState<ConversionSettings>(() => ({
    ...DEFAULT_CONVERSION_SETTINGS,
    quality: parseConversionQualityParam(searchParams.get("quality")),
  }));
  const [crop, setCrop] = useState(true); const [fourViews, setFourViews] = useState(false);
  const [camera, setCamera] = useState({ yaw: 0, pitch: 0, animationTime: 0 });
  const [images, setImages] = useState<PreparedCharacterImage[]>([]);
  const [renders, setRenders] = useState<CharacterRender[]>([]); const [modelSha, setModelSha] = useState<string>();
  const [pass, setPass] = useState<RenderPass>("beauty");
  const [copiedLink, setCopiedLink] = useState(false);
  const [busy, setBusy] = useState(false); const [status, setStatus] = useState(""); const [error, setError] = useState<string>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { const previous = active.current; active.current = null; previous?.abort(); }, []);

  function syncUrlParams(patch: {
    kind?: ConversionDirection;
    engine?: ShapeEngine;
    quality?: ConversionSettings["quality"];
  }) {
    const nextKind = patch.kind ?? kind;
    const nextEngine = patch.engine ?? engine;
    const nextQuality = patch.quality ?? settings.quality;
    setCopiedLink(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextKind === "shape") next.delete("kind"); else next.set("kind", nextKind);
      if (nextEngine === "triposr") next.delete("engine"); else next.set("engine", nextEngine);
      if (nextQuality === "balanced") next.delete("quality"); else next.set("quality", nextQuality);
      return next;
    }, { replace: true });
  }

  function reset() { setImages([]); setRenders([]); setModelSha(undefined); setError(undefined); setStatus(bt("설정을 확인하고 준비를 실행해 주세요.", "Check the settings and run the preparation.")); }
  function updateSettings(patch: Partial<ConversionSettings>) {
    if (patch.quality && patch.quality !== settings.quality) {
      reset();
      syncUrlParams({ quality: patch.quality });
    }
    setSettings((previous) => ({ ...previous, ...patch }));
  }
  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; setBusy(true); setError(undefined);
    try { await action(controller.signal); }
    catch (cause) { if (active.current === controller) { if (controller.signal.aborted) setStatus(bt("취소했어요. 원본 파일은 변경하지 않았어요.", "Cancelled. The original files were not changed.")); else setError(resolveStudioBg3dGlbErrorFromCause(cause) ?? (cause instanceof Error ? cause.message : bt("작업을 완료하지 못했어요. 원본 파일은 그대로 있으니 다시 시도해 주세요.", "Couldn't finish the task."))); } }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }
  async function prepare(signal: AbortSignal) {
    if (kind === "shape") {
      if (!files.front) throw new Error(bt("정면 원화를 먼저 선택해 주세요.", "Select the front artwork first."));
      const selected = engine === "triposr" ? ["front" as const] : CHARACTER_VIEWS;
      const result: PreparedCharacterImage[] = [];
      for (const view of selected) {
        const file = files[view]; if (!file) continue;
        setStatus(bt(`${VIEW_LABELS[view]} 원화의 비율·여백을 준비하고 있어요.`, `Preparing the aspect ratio and margins of the ${VIEW_LABELS_EN[view]} artwork…`));
        result.push(await prepareCharacterImage(file, view, QUALITY_PROFILES[settings.quality].size, signal, crop));
      }
      signal.throwIfAborted(); validateReferenceSet(engine, result); setImages(result);
    } else {
      if (!model) throw new Error(bt("캐릭터 GLB를 먼저 선택해 주세요.", "Select a character GLB first."));
      setStatus(bt("3D 파일을 확인하고 있어요.", "Checking GLB integrity and the memory budget…"));
      const { renderCharacterGlb } = await import("./conversion-renderer"); signal.throwIfAborted();
      const result = await renderCharacterGlb(model, QUALITY_PROFILES[settings.quality].size, fourViews ? CHARACTER_VIEWS : ["front"], camera, signal, (view) => setStatus(bt(`${VIEW_LABELS[view]} 그림을 뽑고 있어요.`, `Building the ${VIEW_LABELS_EN[view]} render passes…`)));
      signal.throwIfAborted(); setRenders(result.renders); setModelSha(result.sha256);
    }
    setStatus(bt("준비됐어요. AI는 아직 돌리지 않았어요.", "Ready — AI inference has not run yet."));
  }
  async function exportKit(signal: AbortSignal) {
    setStatus(bt("원화, 렌더, 설정, 실행기를 키트 하나로 묶고 있어요.", "Packing artwork, renders, settings, and the runner into one kit…"));
    const bytes = await buildCharacterKit({ kind, engine, settings, images, renders, modelSha256: modelSha, camera: kind === "image" ? camera : undefined }, signal);
    signal.throwIfAborted(); downloadConversion(bytes, "toonstudio-character-ai-kit.zip", "application/zip");
    setStatus(bt("AI 실행 키트 저장 완료 · README의 사전 검사 후 내 컴퓨터에서 AI를 돌려 주세요.", "AI kit saved — run inference locally after the README pre-checks."));
  }
  const ready = kind === "shape" ? images.length > 0 : renders.length > 0;
  const copyConversionLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/character-convert${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
    toast(ok ? bt("링크를 복사했어요", "Link copied") : bt("링크를 복사하지 못했어요", "Couldn't copy the link"), { tone: ok ? "success" : "error" });
  };
  const exportManifestCsv = () => {
    const preparedViews = (Object.keys(files) as CharacterView[]).filter((v) => Boolean(files[v]));
    const csv = buildCharacterConversionManifestCsv({
      kind,
      engine,
      settings,
      preparedViews,
      activePass: pass,
      ready,
    });
    downloadCharacterConversionCsv("toonstudio-character-conversion-manifest.csv", csv);
  };
  const step = ready ? 2 : (kind === "shape" ? files.front : model) ? 1 : 0;
  const steps = [bt("고르기", "Pick"), bt("준비", "Prepare"), bt("저장", "Save")];
  const fineSummary = kind === "shape"
    ? `${bt(QUALITY_PROFILES[settings.quality].label, QUALITY_PROFILE_LABELS_EN[settings.quality])} · ${engine === "triposr" ? "TripoSR" : "TRELLIS"}`
    : `${bt(QUALITY_PROFILES[settings.quality].label, QUALITY_PROFILE_LABELS_EN[settings.quality])} · ${bt(CONVERSION_STYLES[settings.style].label, CONVERSION_STYLE_LABELS_EN[settings.style])}`;
  const hasAdvancedConfig = Boolean(settings.prompt.trim() || settings.negative.trim() || settings.controlNet.trim());
  const switchKind = (next: ConversionDirection) => {
    if (busy || next === kind) return;
    setKind(next); syncUrlParams({ kind: next }); reset();
  };
  return <section aria-label={bt("캐릭터 2D ↔ 3D", "Character 2D ↔ 3D")} className="studio-character-conversion min-h-dvh bg-bg text-fg [word-break:keep-all]">
    <Container size="wide" className="space-y-5 pb-10 pt-3 sm:pt-6">
      <SceneHead
        scene="puppets"
        size="strip"
        title={bt("캐릭터 2D ↔ 3D", "Character 2D ↔ 3D")}
        corner={<SceneSwitch label={bt("변환 방향", "Conversion direction")} items={[
          { id: "shape", label: bt("그림을 3D로", "Art to 3D"), icon: Box, active: kind === "shape", disabled: busy, onSelect: () => switchKind("shape") },
          { id: "image", label: bt("3D를 그림으로", "3D to art"), icon: Brush, active: kind === "image", disabled: busy, onSelect: () => switchKind("image") },
        ]} />}
        moreLabel={bt("더보기", "More")}
        more={[
          { id: "lift", label: bt("설치 없이 입체로 만들기", "Lift 2D to 3D, no install"), icon: Layers, to: "/studio/lift3d" },
          { id: "studio", label: bt("스튜디오로", "To Studio"), icon: PenTool, to: "/studio" },
          { id: "copy", label: copiedLink ? bt("설정 링크 복사됨", "Copied link") : bt("설정 링크 복사", "Copy config link"), icon: Link2, onSelect: () => void copyConversionLink() },
          { id: "csv", label: bt("변환 설정표 CSV", "Export manifest CSV"), icon: Download, onSelect: exportManifestCsv },
        ]}
      />
      <CharacterConvertVisualStrip kind={kind} engine={engine} qualitySizePx={QUALITY_PROFILES[settings.quality].size} />
      <PageExtra>
        <p className="m-0 text-sm text-fg-2">{bt("원화 실루엣과 3D 렌더 패스를 브라우저에서 준비하고 로컬 AI 키트로 내보내요.", "Prepare 2D silhouettes and 3D render passes locally, then export a local AI kit.")}</p>
        <Studio3dIllustration compact />
      </PageExtra>

      <div className="grid gap-8 lg:grid-cols-2">
        <div className="space-y-4">
          <ol aria-label={bt("변환 순서", "Conversion steps")} className="m-0 grid list-none grid-cols-3 gap-1 p-0">
            {steps.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined}
              className={cn("border-t-4 pt-1.5 text-sm font-bold", index <= step ? "border-accent text-fg" : "border-line text-fg-2")}>{label}</li>)}
          </ol>
          <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-fg-2">
            <span className="inline-flex items-center gap-1.5"><Coins size={16} aria-hidden="true" />{bt("무료", "Free")}</span>
            <span className="inline-flex items-center gap-1.5"><Cpu size={16} aria-hidden="true" />{bt("AI는 내 컴퓨터에서", "AI on my computer")}</span>
          </p>
          <fieldset disabled={busy} className="space-y-4"><legend className="sr-only">{bt("변환 입력과 설정", "Conversion input and settings")}</legend>
            {kind === "shape" ? <div className="space-y-4">
              {(engine === "triposr" ? ["front" as const] : CHARACTER_VIEWS).map((view) => <ConversionFilePicker key={view}
                label={`${bt(VIEW_LABELS[view], VIEW_LABELS_EN[view])} ${bt("원화", "artwork")} ${view === "front" ? bt("(필수)", "(required)") : bt("(선택)", "(optional)")}`}
                accept="image/png,image/jpeg,image/webp" fileName={files[view]?.name}
                hint={bt("PNG · JPEG · WebP / 최대 16MiB", "PNG · JPEG · WebP / up to 16MiB")}
                onFile={(file) => { setFiles((previous) => ({ ...previous, [view]: file })); reset(); }} />)}
            </div> : 
              <ConversionFilePicker label={bt("캐릭터 GLB", "Character GLB")} accept=".glb,model/gltf-binary" fileName={model?.name}
                hint={bt(`로컬 최대 ${local3dLimitLabel} · 내장 텍스처 GLB 2.0`, `Up to ${local3dLimitLabel} locally · embedded-texture GLB 2.0`)}
                onFile={(file) => { setModel(file); reset(); }} />
            }
            <details className="border-y border-line">
              <summary className={SUMMARY}>
                <span>{bt("세부 조절", "Fine controls")}</span>
                <span className="rounded-md bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-3">{fineSummary}</span>
              </summary>
              <div className="space-y-4 pb-4">
              {kind === "shape" ? <>
              <label className="block text-sm">{bt("AI 종류", "AI engine")}<select className={FIELD} value={engine} onChange={(event) => { const nextEng = event.target.value as ShapeEngine; setEngine(nextEng); syncUrlParams({ engine: nextEng }); reset(); }}><option value="triposr">{bt("TripoSR · 정면 1장 · MIT", "TripoSR · front view only · MIT")}</option><option value="trellis">{bt("TRELLIS · 1~4장 · MIT · CUDA 필요", "TRELLIS · 1–4 views · MIT · CUDA required")}</option></select></label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={crop} onChange={(event) => { setCrop(event.target.checked); reset(); }} />{bt("투명 영역을 정리하고 10% 여백 보존", "Trim transparent areas and keep a 10% margin")}</label>
              </> : <>
              <CharacterCameraOrbitCompass yaw={camera.yaw} pitch={camera.pitch} fourViews={fourViews} />
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={fourViews} onChange={(event) => { setFourViews(event.target.checked); reset(); }} />{bt("정면·좌·후면·우 4방향 만들기", "Build front, left, back, and right views")}</label>
              <label className="block text-sm tabular-nums">{bt("기준 회전", "Base rotation")} {camera.yaw}°<input className="mt-2 min-h-11 w-full" type="range" min={-180} max={180} step={5} value={camera.yaw} onChange={(event) => { setCamera({ ...camera, yaw: Number(event.target.value) }); reset(); }} /></label>
              <label className="block text-sm tabular-nums">{bt("카메라 높이", "Camera height")} {camera.pitch}°<input className="mt-2 min-h-11 w-full" type="range" min={-60} max={60} step={5} value={camera.pitch} onChange={(event) => { setCamera({ ...camera, pitch: Number(event.target.value) }); reset(); }} /></label>
              <label className="block text-sm">{bt("첫 애니메이션 시점 (초, 0은 기본 포즈)", "First animation frame (seconds, 0 = default pose)")}<input className={FIELD} type="number" min={0} max={60} step={0.1} value={camera.animationTime} onChange={(event) => { setCamera({ ...camera, animationTime: Number(event.target.value) }); reset(); }} /></label>
              </>}
            <label className="block text-sm">{bt("품질", "Quality")}<select className={FIELD} value={settings.quality} onChange={(event) => updateSettings({ quality: event.target.value as ConversionSettings["quality"] })}>{Object.entries(QUALITY_PROFILES).map(([key, value]) => <option key={key} value={key}>{bt(value.label, QUALITY_PROFILE_LABELS_EN[key as keyof typeof QUALITY_PROFILE_LABELS_EN])} · {value.size}px</option>)}</select></label>
            <label className="block text-sm">{bt("같은 결과 번호", "Fixed seed")}<input className={FIELD} type="number" min={0} max={2147483647} step={1} value={settings.seed} onChange={(event) => updateSettings({ seed: Number(event.target.value) })} /></label>
            {kind === "image" ? <>
              <label className="block text-sm">{bt("AI 그림 스타일", "AI illustration style")}<select className={FIELD} value={settings.style} onChange={(event) => updateSettings({ style: event.target.value as ConversionSettings["style"] })}>{Object.entries(CONVERSION_STYLES).map(([key, value]) => <option key={key} value={key}>{bt(value.label, CONVERSION_STYLE_LABELS_EN[key as keyof typeof CONVERSION_STYLE_LABELS_EN])}</option>)}</select></label>
              <label className="block text-sm tabular-nums">{bt("바꾸는 정도", "Reinterpretation strength")} {settings.strength.toFixed(2)}<input type="range" min={0.15} max={0.75} step={0.05} className="mt-2 min-h-11 w-full" value={settings.strength} onChange={(event) => updateSettings({ strength: Number(event.target.value) })} /></label>
            </> : null}
              </div>
            </details>
            {kind === "image" ? <details className="border-b border-line">
              <summary className={SUMMARY}>
                <span>{bt("로컬 AI 고급 설정 · 모델 경로", "Local AI advanced settings · model paths")}</span>
                {hasAdvancedConfig ? <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{bt("지정됨", "Custom")}</span> : null}
              </summary>
              <div className="space-y-3 pb-4 pt-1">
                <label className="block text-sm">{bt("추가 지시", "Extra instructions")}<textarea className={FIELD} rows={3} maxLength={1200} value={settings.prompt} onChange={(event) => updateSettings({ prompt: event.target.value })} /></label>
                <label className="block text-sm">{bt("제외할 요소", "Elements to exclude")}<textarea className={FIELD} rows={2} maxLength={800} value={settings.negative} onChange={(event) => updateSettings({ negative: event.target.value })} /></label>
                <label className="block text-sm">{bt("로컬 그림 모델 파일 (SDXL)", "Local illustration model file (SDXL)")}<input className={FIELD} value={settings.checkpoint} onChange={(event) => updateSettings({ checkpoint: event.target.value })} spellCheck={false} /></label>
                <label className="block text-sm">{bt("깊이 가이드 모델 파일 (선택)", "Depth guide model file (optional)")}<input className={FIELD} value={settings.controlNet} onChange={(event) => updateSettings({ controlNet: event.target.value })} placeholder={bt("설치한 .safetensors 파일 이름", "Installed .safetensors file name")} spellCheck={false} /></label>
                {settings.controlNet ? <label className="block text-sm tabular-nums">{bt("깊이 제어", "Depth control")} {settings.controlStrength.toFixed(1)}<input className="mt-2 min-h-11 w-full" type="range" min={0} max={1.5} step={0.1} value={settings.controlStrength} onChange={(event) => updateSettings({ controlStrength: Number(event.target.value) })} /></label> : null}
              </div>
            </details> : null}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={ready ? BUTTON : PRIMARY} disabled={busy} onClick={() => { void perform(prepare); }}>{kind === "shape" ? bt("원화 준비", "Prepare artwork") : bt("그림으로 뽑기", "Render to art")}</button>
            {ready ? <button type="button" className={PRIMARY} disabled={busy || Boolean(error)} onClick={() => { void perform(exportKit); }}>{bt("AI 실행 키트 저장", "Save AI kit")}</button> : null}
            {busy ? <button type="button" className={BUTTON} onClick={() => { active.current?.abort(); setStatus(bt("안전하게 취소하고 있어요.", "Cancelling safely…")); }}>{bt("취소", "Cancel")}</button> : null}
          </div>
          <p role="status" aria-live="polite" className="m-0 text-sm text-fg-2">{status}</p>
          {error ? <p role="alert" className="m-0 border-l-4 border-bad pl-3 text-sm">{error}</p> : null}
          <details className="border-y border-line" aria-labelledby="character-local-ai-guide">
            <summary id="character-local-ai-guide" className={SUMMARY}>{bt("키트 쓰는 법", "How to use the kit")}</summary>
            <p className="mt-1 text-sm leading-relaxed text-fg-2">{bt("원화·모델은 서버로 업로드되지 않아요. 키트 압축 해제 후 사전 검사를 먼저 실행하세요.", "Artwork and models never leave your device. Run pre-checks first after unzipping the kit.")}</p>
            <pre className="mb-4 mt-2 overflow-x-auto rounded-lg bg-bg p-3 text-xs"><code>python3 run-character-ai.py . --check</code></pre>
          </details>
        </div>
        <div className="space-y-4">
          {kind === "shape" && images.length > 0 ? <section><h3 className="mb-4 font-semibold">{bt("비율과 여백을 보존한 입력", "Aspect-ratio-safe inputs")}</h3>
            <div className="grid grid-cols-2 gap-4">{images.map((image) => <figure key={image.view}><PreviewPng bytes={image.png} label={bt(`${VIEW_LABELS[image.view]} AI 입력 원화`, `${VIEW_LABELS_EN[image.view]} AI input artwork`)} /><figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums">{bt(VIEW_LABELS[image.view], VIEW_LABELS_EN[image.view])} · {image.width}px<button type="button" className={BUTTON} onClick={() => downloadConversion(image.png, `character-${image.view}.png`, "image/png")}>{bt("PNG 저장", "Save PNG")}</button></figcaption></figure>)}</div>
            {Array.from(new Set(images.flatMap((image) => image.notices))).map((notice) => <p key={notice} className="mt-3 text-xs leading-relaxed text-fg-3">{notice}</p>)}
          </section> : null}
          {kind === "image" && renders.length > 0 ? <section><h3 className="font-semibold">{bt("브라우저 미리보기 · 로컬 AI 실행 전", "Browser preview · before running local AI")}</h3>
            <div role="group" aria-label={bt("그림 종류", "Render passes")} className="my-4 flex flex-wrap gap-2">{(Object.keys(PASS_LABELS) as RenderPass[]).map((value) => <button key={value} type="button" className={cn(BUTTON, pass === value && "border-accent bg-accent-soft text-accent")} aria-pressed={pass === value} onClick={() => setPass(value)}><CharacterPassVisualDot pass={value} />{bt(PASS_LABELS[value], PASS_LABELS_EN[value])}</button>)}</div>
            <div className="grid gap-4 sm:grid-cols-2">{renders.map((render) => <figure key={render.view}><PreviewPng bytes={render.passes[pass]} label={bt(`${VIEW_LABELS[render.view]} ${PASS_LABELS[pass]}`, `${VIEW_LABELS_EN[render.view]} ${PASS_LABELS_EN[pass]}`)} /><figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">{bt(VIEW_LABELS[render.view], VIEW_LABELS_EN[render.view])}<button type="button" className={BUTTON} onClick={() => downloadConversion(render.passes[pass], `character-${render.view}-${pass}.png`, "image/png")}>{bt("PNG 저장", "Save PNG")}</button></figcaption></figure>)}</div>
          </section> : null}
          {ready ? null : <SceneEmpty scene="model" text={bt("만든 그림이 여기에 나와요", "Your images appear here")} className="hidden lg:flex" />}
        </div>
      </div>
    </Container>
  </section>;
}
