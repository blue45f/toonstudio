import { useId } from "react";
import { CreativeSelect } from "../CreativeSelect";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { CreativeOperation } from "./creative-provider-schema";
import type { CreativeFormOptions } from "./creative-tool-options";

export const CREATIVE_FIELD = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
export const CREATIVE_BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

interface Props {
  readonly operation: CreativeOperation;
  readonly value: CreativeFormOptions;
  readonly onChange: (value: CreativeFormOptions) => void;
  readonly disabled?: boolean;
}

export function CreativeToolOptions({ operation, value, onChange, disabled }: Props) {
  const bt = useBilingual("studio.creative.options");
  const id = useId();
  const change = (patch: Partial<CreativeFormOptions>) => onChange({ ...value, ...patch });
  const images = ["image-generate", "image-edit", "image-inpaint", "image-expand"].includes(operation);
  const video = operation === "video-reference" || operation === "video-frames";
  const seeded = ["image-generate", "image-edit", "image-inpaint", "image-expand", "image-upscale", "image-layers", "video-frames", "video-inpaint"].includes(operation);
  const durations = operation === "video-frames" ? [4, 6, 8] : Array.from({ length: operation === "video-extend" ? 19 : 12 }, (_, i) => i + (operation === "video-extend" ? 2 : 4));
  const resolutions = operation === "video-frames" ? ["720p", "1080p"] as const : ["480p", "720p"] as const;
  const aspects = operation === "video-frames" ? ["16:9", "9:16"] as const : ["16:9", "9:16", "1:1"] as const;
  const count = ["image-inpaint", "image-expand"].includes(operation) ? 4 : 6;
  const sides = [{ key: "left", ko: "왼쪽", en: "Left" }, { key: "right", ko: "오른쪽", en: "Right" }, { key: "top", ko: "위쪽", en: "Top" }, { key: "bottom", ko: "아래쪽", en: "Bottom" }] as const;

  if (!images && !video && !["image-upscale", "image-layers", "video-extend", "video-inpaint"].includes(operation)) return null;

  return <fieldset disabled={disabled} className="grid min-w-0 gap-3 rounded-2xl border border-line bg-panel/40 p-3 sm:grid-cols-2">
    <legend className="px-1 text-sm font-semibold text-fg">{bt("결과 설정", "Output settings")}</legend>
    {images ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2">
      {bt("이미지 수", "Image count")}
      <CreativeSelect className={CREATIVE_FIELD} value={Math.min(count, value.count)} onChange={(e) => change({ count: Number(e.target.value) })}>
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </CreativeSelect>
    </label> : null}
    {["image-generate", "image-edit"].includes(operation) ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2">
      {bt("이미지 비율", "Image format")}
      <CreativeSelect className={CREATIVE_FIELD} value={value.size} onChange={(e) => {
        const size = e.target.value;
        if (size === "square_hd" || size === "portrait_16_9" || size === "landscape_16_9" || size === "auto_2K") change({ size });
      }}>
        <option value="square_hd">{bt("정사각형", "Square")}</option><option value="portrait_16_9">{bt("세로", "Portrait")}</option>
        <option value="landscape_16_9">{bt("가로", "Landscape")}</option><option value="auto_2K">{bt("자동 2K", "Auto 2K")}</option>
      </CreativeSelect>
    </label> : null}
    {video || operation === "video-extend" ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2">
      {operation === "video-extend" ? bt("추가 길이", "Extension length") : bt("영상 길이", "Duration")}
      <CreativeSelect className={CREATIVE_FIELD} value={durations.includes(value.durationSec) ? value.durationSec : 6} onChange={(e) => change({ durationSec: Number(e.target.value) })}>
        {durations.map((n) => <option key={n} value={n}>{n}{bt("초", "s")}</option>)}
      </CreativeSelect>
    </label> : null}
    {video ? <>
      <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("화면 비율", "Aspect ratio")}
        <CreativeSelect className={CREATIVE_FIELD} value={operation === "video-frames" && value.aspect === "1:1" ? "16:9" : value.aspect} onChange={(e) => {
          const aspect = e.target.value; if (aspect === "16:9" || aspect === "9:16" || aspect === "1:1") change({ aspect });
        }}>{aspects.map((a) => <option key={a}>{a}</option>)}</CreativeSelect>
      </label>
      <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("해상도", "Resolution")}
        <CreativeSelect className={CREATIVE_FIELD} value={operation === "video-frames" && value.resolution === "480p" ? "720p" : operation === "video-reference" && value.resolution === "1080p" ? "720p" : value.resolution} onChange={(e) => {
          const resolution = e.target.value; if (resolution === "480p" || resolution === "720p" || resolution === "1080p") change({ resolution });
        }}>{resolutions.map((r) => <option key={r}>{r}</option>)}</CreativeSelect>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg"><input type="checkbox" checked={value.generateAudio} onChange={(e) => change({ generateAudio: e.target.checked })} className="size-4 accent-accent" />{bt("소리도 생성", "Generate audio")}</label>
    </> : null}
    {operation === "image-upscale" ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("확대 배율", "Upscale factor")}
      <CreativeSelect className={CREATIVE_FIELD} value={value.upscaleFactor} onChange={(e) => change({ upscaleFactor: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}×</option>)}</CreativeSelect>
    </label> : null}
    {operation === "image-layers" ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("분리할 레이어 수", "Layer count")}
      <CreativeSelect className={CREATIVE_FIELD} value={value.layers} onChange={(e) => change({ layers: Number(e.target.value) })}>{Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</CreativeSelect>
    </label> : null}
    {operation === "video-inpaint" ? <>
      <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("출력 프레임 수", "Output frame count")}<input className={CREATIVE_FIELD} type="number" min={9} max={481} step={1} value={value.numFrames} onChange={(e) => change({ numFrames: Number(e.target.value) })} /></label>
      <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("초당 프레임", "Frames per second")}<input className={CREATIVE_FIELD} type="number" min={1} max={60} step={1} value={value.frameRate} onChange={(e) => change({ frameRate: Number(e.target.value) })} /></label>
      <label className="grid gap-1.5 text-xs font-semibold text-fg-2 sm:col-span-2">{bt(`원본 참조 강도 ${value.videoStrength.toFixed(2)}`, `Source strength ${value.videoStrength.toFixed(2)}`)}<input className="min-h-11 accent-accent" type="range" min={0} max={1} step={0.05} value={value.videoStrength} onChange={(e) => change({ videoStrength: Number(e.target.value) })} /></label>
      <p className="text-xs leading-5 text-fg-3 sm:col-span-2">{bt(`설정한 출력 길이 ${value.frameRate > 0 ? (value.numFrames / value.frameRate).toFixed(2) : "—"}초. 원본과 다른 길이로 설정하면 생성 결과의 길이가 바뀔 수 있어요.`, `Requested duration: ${value.frameRate > 0 ? (value.numFrames / value.frameRate).toFixed(2) : "—"}s. Changing this from the source length can change the generated clip duration.`)}</p>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg"><input type="checkbox" checked={value.generateAudio} onChange={(e) => change({ generateAudio: e.target.checked })} className="size-4 accent-accent" />{bt("소리도 생성", "Generate audio")}</label>
    </> : null}
    {operation === "image-expand" ? <fieldset className="grid grid-cols-2 gap-2 sm:col-span-2">
      <legend className="mb-2 text-xs font-semibold text-fg-2">{bt("늘릴 여백 · 픽셀", "Extend edges · pixels")}</legend>
      {sides.map((side) => <label key={side.key} className="grid gap-1 text-xs text-fg-2" htmlFor={id + side.key}>{bt(side.ko, side.en)}
        <input id={id + side.key} className={CREATIVE_FIELD} type="number" min={0} max={700} step={1} value={value.expand[side.key]} onChange={(e) => change({ expand: { ...value.expand, [side.key]: Number(e.target.value) } })} />
      </label>)}
    </fieldset> : null}
    {seeded ? <label className="grid gap-1.5 text-xs font-semibold text-fg-2 sm:col-span-2">{bt("재현 시드 · 비워 두면 무작위", "Seed · leave empty for random")}
      <input className={CREATIVE_FIELD} type="number" min={0} max={2147483647} step={1} value={value.seed} onChange={(e) => change({ seed: e.target.value })} />
    </label> : null}
  </fieldset>;
}
