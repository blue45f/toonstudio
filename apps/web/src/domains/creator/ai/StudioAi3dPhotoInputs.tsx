import { ArrowLeftRight, ImagePlus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_3D_INLINE_INPUT_MAX_BYTES, type Studio3dGenerationMode, type Studio3dGenerationProviderId } from "./studio-3d-generation-client";
import { aiStatusText } from "./studio-ai-status-i18n";
import type { Direction, PhotoState, useStudio3dPhotoInput } from "./useStudio3dPhotoInput";

function directionLabel(side: Direction): string {
  switch (side) {
    case "single": return aiStatusText("studio.aiStatus.gen3d.photoSingle", "참조 이미지 1장");
    case "front": return aiStatusText("studio.aiStatus.gen3d.photoFront", "정면");
    case "back": return aiStatusText("studio.aiStatus.gen3d.photoBack", "뒷면");
    case "left": return aiStatusText("studio.aiStatus.gen3d.photoLeft", "왼쪽");
    case "right": return aiStatusText("studio.aiStatus.gen3d.photoRight", "오른쪽");
  }
}

export function StudioAi3dReferenceFiles({ mode, provider, files, modelFile, maxImages, disabled, onChange }: {
  readonly mode: Studio3dGenerationMode;
  readonly provider: Studio3dGenerationProviderId;
  readonly files: readonly File[];
  readonly modelFile: File | null;
  readonly maxImages: number;
  readonly disabled: boolean;
  readonly onChange: (files: readonly File[]) => void;
}) {
  return (
    <>
      {mode !== "text-to-3d" ? (
        <label key={mode} className="grid min-w-0 gap-1 text-xs font-semibold">
          {mode === "multiview-to-3d" ? aiStatusText("studio.aiStatus.gen3d.referenceCount", { max: maxImages }, "참조 이미지 2–{max}장") : directionLabel("single")}
          <input
            type="file"
            accept="image/*"
            multiple={mode === "multiview-to-3d"}
            disabled={disabled}
            onChange={event => {
              const chosen = Array.from(event.currentTarget.files ?? []);
              if (chosen.length) onChange(chosen);
              event.currentTarget.value = "";
            }}
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel p-2"
          />
        </label>
      ) : null}
      {files.length > 0 || modelFile ? <div className="flex min-w-0 items-center gap-1 text-xs">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{[...files.map(file => file.name), modelFile?.name].filter(Boolean).join(", ")}</span>
        <button type="button" disabled={disabled} onClick={() => onChange([])}
          className="min-h-11 min-w-11 shrink-0 rounded-lg border border-line px-2">{aiStatusText("studio.aiStatus.gen3d.clearFiles", "파일 비우기")}</button>
      </div> : null}
      {mode === "multiview-to-3d" && files.length > maxImages ? <p role="alert" className="text-xs text-bad">
        {aiStatusText("studio.aiStatus.gen3d.tooManyImages", { max: maxImages }, "이 공급자는 참조 이미지를 최대 {max}장까지 받아요. 이미지를 다시 선택해 주세요.")}
      </p> : null}
      {mode === "multiview-to-3d" && provider === "tripo-3d" ? <p className="text-xs text-fg-3">
        {aiStatusText("studio.aiStatus.gen3d.tripoViewOrder", "정면 → 왼쪽 → 뒷면 → 오른쪽 순서로 2–4장을 선택하세요.")}
      </p> : null}
      {mode === "texture-only" && provider === "meshy-3d" ? <p className="text-xs text-fg-3">
        {aiStatusText("studio.aiStatus.gen3d.textureStyle", "재질 설명이나 참조 이미지 중 한 가지만 입력하세요.")}
      </p> : null}
    </>
  );
}

function photoIssue(state: PhotoState): string | undefined {
  switch (state) {
    case "format": return aiStatusText("studio.aiStatus.gen3d.photoFormat", "올바른 PNG, JPEG, WebP 사진을 선택하세요.");
    case "size": return aiStatusText("studio.aiStatus.gen3d.photoSize", "빈 파일은 쓸 수 없어요. 사진 한 장은 10 MB까지 가능해요.");
    case "name": return aiStatusText("studio.aiStatus.gen3d.photoName", "경로 기호 없이 180자 이내의 파일 이름을 사용하세요.");
    case "read": return aiStatusText("studio.aiStatus.gen3d.photoRead", "사진을 읽지 못했어요. 다시 선택하세요.");
    case "multiple": return aiStatusText("studio.aiStatus.gen3d.photoMultiple", "칸마다 한 장씩 선택하세요.");
    default: return undefined;
  }
}

type InputProps = { readonly input: ReturnType<typeof useStudio3dPhotoInput>; readonly disabled: boolean };

export function StudioAi3dPhotoService({ input, disabled }: InputProps) {
  const group = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0 text-xs [word-break:keep-all]">
      <legend className="mb-1 font-semibold">{aiStatusText("studio.aiStatus.gen3d.photoKey", "연결한 키 종류")}</legend>
      <div className="grid grid-cols-2 gap-1">
        {(["studio", "nc-openapi"] as const).map(surface => (
          <label key={surface} className="flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-line bg-panel px-2 has-[:checked]:border-accent">
            <input type="radio" name={group} value={surface} checked={input.surface === surface}
              onChange={() => input.selectSurface(surface)} className="shrink-0 accent-accent" />
            {surface === "studio" ? "VARCO Studio" : "NC OpenAPI"}
          </label>
        ))}
      </div>
      <p className="mt-1 leading-relaxed text-fg-2">
        {input.surface === "nc-openapi"
          ? aiStatusText("studio.aiStatus.gen3d.photoNc", "NC OpenAPI에는 사진 한 장을 보내요. 다각도 생성에는 VARCO Studio 키가 필요해요.")
          : aiStatusText("studio.aiStatus.gen3d.photoService", "통합 AI 설정에 저장한 키의 발급처를 선택하세요. Studio 키로 여러 방향의 사진을 함께 쓸 수 있어요.")}
      </p>
    </fieldset>
  );
}

export function PhotoPreview({ file, alt = "", onLoad, onError }: {
  readonly file: File;
  readonly alt?: string;
  readonly onLoad?: (() => void) | undefined;
  readonly onError: () => void;
}) {
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const reportError = useRef(onError);
  useEffect(() => { reportError.current = onError; }, [onError]);
  useEffect(() => {
    let url: string;
    try {
      url = URL.createObjectURL(file);
    } catch {
      reportError.current();
      return;
    }
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // 같은 이름의 파일로 바꿔도 이전 이미지의 늦은 load 이벤트를 새 파일에 적용하지 않는다.
  if (preview?.file !== file) return null;
  return <img src={preview.url} alt={alt} onLoad={onLoad} onError={onError} className="h-20 w-full min-w-0 rounded-md object-contain sm:h-24" />;
}

export function StudioAi3dPhotoInputs({ input, disabled, onReplaceArtwork }: InputProps & {
  readonly onReplaceArtwork?: (() => void) | undefined;
}) {
  const { bytes, multi, photos, plan, surface, issue } = input;
  const help = useId();
  const quality = aiStatusText("studio.aiStatus.gen3d.photoQuality", "출력 품질");
  const error = issue ? directionLabel(issue.side) + " · " + photoIssue(issue.photo.state)
    : bytes > STUDIO_3D_INLINE_INPUT_MAX_BYTES ? aiStatusText("studio.aiStatus.gen3d.photoTotal", "사진 합계가 10 MiB를 넘어요. 크기를 줄이거나 선택 사진을 빼 주세요.")
    : input.missing && bytes > 0 ? aiStatusText("studio.aiStatus.gen3d.photoRequired", "정면과 뒷면 사진이 모두 필요해요.") : undefined;
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-2 text-xs [word-break:keep-all]">
      <legend className="mb-1 font-semibold">{multi
        ? aiStatusText("studio.aiStatus.gen3d.photoViews", "같은 대상의 사진 2~4장")
        : directionLabel("single")}</legend>
      <p id={help} className="leading-relaxed text-fg-2">
        {aiStatusText("studio.aiStatus.gen3d.photoLimits", { size: (bytes / 1_048_576).toFixed(1) },
          "PNG · JPEG · WebP, 한 장당 최대 10 MB. 합계 {size} / 10 MiB")}
      </p>
      <div className={multi ? "grid grid-cols-2 gap-2" : "grid"}>
        {input.sides.map(side => {
          const label = directionLabel(side);
          const photo = photos[side];
          const required = side !== "left" && side !== "right";
          return (
            <div key={side} className="relative grid min-w-0 rounded-xl border border-line bg-panel hover:border-accent">
              <label className="relative grid min-h-20 min-w-0 content-center justify-items-center gap-1 rounded-xl p-1.5 text-center focus-within:outline-2 focus-within:outline-accent">
                <span className={photo ? "grid min-h-7 w-full content-center pr-10 pl-1.5 text-left font-semibold" : "font-semibold"}>{label}</span>
                {photo?.state === "ready" && !onReplaceArtwork ? (
                  <PhotoPreview file={photo.file} onError={() => input.update(side, photo, "read")} />
                ) : <ImagePlus size={20} aria-hidden="true" className="text-fg-2" />}
                {photo ? <span className="w-full min-w-0 truncate text-fg-2" title={photo.file.name}>{photo.file.name}</span> : (
                  <span className="text-fg-2">{required ? aiStatusText("studio.aiStatus.gen3d.required", "필수") : aiStatusText("studio.aiStatus.gen3d.optional", "선택")}</span>
                )}
                <input type="file" aria-label={label} aria-describedby={error ? help + " " + help + "-error" : help} required={required && !photo}
                  aria-invalid={Boolean(photo && photoIssue(photo.state))} accept="image/png,image/jpeg,image/webp"
                  className="absolute inset-0 h-full w-full min-w-0 cursor-pointer overflow-hidden opacity-0"
                  onChange={event => {
                    if (event.currentTarget.files?.length) onReplaceArtwork?.();
                    input.choose(side, event.currentTarget.files);
                    event.currentTarget.value = "";
                  }} />
              </label>
              {photo ? (
                <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised hover:text-fg"
                  title={aiStatusText("studio.aiStatus.gen3d.photoRemove", { side: label }, "{side} 사진 빼기")}
                  aria-label={aiStatusText("studio.aiStatus.gen3d.photoRemove", { side: label }, "{side} 사진 빼기")}
                  onClick={() => { onReplaceArtwork?.(); input.remove(side); }}>
                  <X size={16} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {multi && <div className="grid grid-cols-2 gap-2">
        {([["front", "back"], ["left", "right"]] as const).map(([first, second]) => (
          <button key={first} type="button"
            disabled={input.pending || (!photos[first] && !photos[second])}
            className="flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-line p-1 font-semibold hover:bg-raised disabled:text-fg-2 disabled:opacity-60"
            onClick={() => input.swap(first, second)}>
            <ArrowLeftRight size={15} className="shrink-0" aria-hidden="true" />
            {first === "front" ? aiStatusText("studio.aiStatus.gen3d.swapDepth", "앞뒤 바꾸기") : aiStatusText("studio.aiStatus.gen3d.swapSides", "좌우 바꾸기")}
          </button>
        ))}
      </div>}
      {error ? <p id={help + "-error"} role="alert" className="text-bad">{error}</p> : input.pending ? (
        <p aria-live="polite">{aiStatusText("studio.aiStatus.gen3d.photoCheck", "사진 형식을 확인하고 있어요.")}</p>
      ) : null}
      {surface ? <>
        <label className="grid min-w-0 gap-1 font-semibold">{quality}
          <select aria-label={quality} className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2" value={input.preset}
            onChange={event => {
              const value = event.currentTarget.value;
              if (value === "webtoon" || value === "line-tone" || value === "quality" || value === "character" || value === "free") input.selectPreset(value);
            }}>
            <option value="webtoon">{aiStatusText("studio.aiStatus.gen3d.photoWebtoon", "웹툰 기본 · 2만 면")}</option>
            <option value="line-tone">{aiStatusText("studio.aiStatus.gen3d.photoLines", "선화·톤 · 3만 면")}</option>
            <option value="character">{aiStatusText("studio.aiStatus.gen3d.photoCharacter", "캐릭터 · 6만 면")}</option>
            <option value="quality">{aiStatusText("studio.aiStatus.gen3d.photoDetail", "세부 묘사 · 10만 면")}</option>
            {surface === "studio" ? <option value="free">{aiStatusText("studio.aiStatus.gen3d.photoFree", "무료 플랜용 · 삼각형 50만 면")}</option> : null}
          </select>
        </label>
        {surface === "studio" ? <p className="leading-relaxed text-fg-2">
          {aiStatusText("studio.aiStatus.gen3d.photoPaid", "무료 플랜은 삼각형 50만 면을 선택하세요. 다른 프리셋은 유료 플랜이 필요해요.")}
        </p> : null}
        {input.preset !== "free" ? <label className="grid min-w-0 gap-1">
          {plan.quad ? aiStatusText("studio.aiStatus.gen3d.photoQuads", "사각형 면 수") : aiStatusText("studio.aiStatus.gen3d.photoTriangles", "삼각형 면 수")}
          <input type="text" inputMode="numeric" placeholder={String(plan.defaultCount)} value={input.override}
            onChange={event => input.setOverride(event.currentTarget.value)} aria-invalid={!plan.options}
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2" />
        </label> : null}
        {!plan.options ? <p role="alert" className="text-bad">
          {aiStatusText("studio.aiStatus.gen3d.photoFaces", { max: plan.maximum }, "면 수는 1000~{max} 사이의 정수로 입력하세요.")}
        </p> : null}
      </> : null}
    </fieldset>
  );
}
