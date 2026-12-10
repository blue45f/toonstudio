import type { StudioProceduralBubbleParams } from "@toonstudio/contracts/studio-procedural-svg";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createDefaultEdProceduralBubbleParams } from "./studio-smart-editor-magic-suite";

interface Props {
  readonly params: StudioProceduralBubbleParams;
  readonly onChange: (params: StudioProceduralBubbleParams) => void;
}
type NumericField = Exclude<keyof StudioProceduralBubbleParams, "shapeType" | "emotionType" | "hasTail" | "tailTipOffset">;
const FIELDS: readonly { readonly key: NumericField; readonly ko: string; readonly en: string;
  readonly min: number; readonly max: number; readonly step: number; readonly shapes?: readonly string[] }[] = [
  { key: "width", ko: "모양 폭", en: "Shape width", min: 24, max: 4096, step: 1 },
  { key: "height", ko: "모양 높이", en: "Shape height", min: 24, max: 4096, step: 1 },
  { key: "numPoints", ko: "가시 수", en: "Spike count", min: 8, max: 60, step: 1, shapes: ["Shout", "SelfTalk"] },
  { key: "sharpness", ko: "가시 뾰족함", en: "Spike sharpness", min: 1.2, max: 16, step: 0.1, shapes: ["Shout"] },
  { key: "radiusVariance", ko: "반경 편차", en: "Radius variance", min: 0, max: 1, step: 0.01, shapes: ["Shout"] },
  { key: "angleVariance", ko: "가시 각도 편차", en: "Spike angle variance", min: 0, max: 1, step: 0.01, shapes: ["Shout"] },
  { key: "normalSpacing", ko: "외곽 점선 길이", en: "Outline dash length", min: 1, max: 1024, step: 1, shapes: ["SelfTalk"] },
  { key: "innerRatio", ko: "안쪽 비율", en: "Inner ratio", min: 0.45, max: 0.95, step: 0.01, shapes: ["SelfTalk"] },
  { key: "normalLength", ko: "가시 길이", en: "Spike length", min: 0, max: 1024, step: 1, shapes: ["SelfTalk"] },
  { key: "lengthVariance", ko: "가시 길이 편차", en: "Spike length variance", min: 0, max: 1, step: 0.01, shapes: ["SelfTalk"] },
  { key: "taperWidth", ko: "가시 밑변 폭", en: "Spike base width", min: 0, max: 1024, step: 0.5, shapes: ["SelfTalk"] },
  { key: "numCurves", ko: "구름 굴곡 수", en: "Cloud curve count", min: 6, max: 30, step: 1, shapes: ["Thought"] },
  { key: "convexity", ko: "구름 볼록함", en: "Cloud convexity", min: 0, max: 1, step: 0.01, shapes: ["Thought"] },
  { key: "exponent", ko: "스쿼클 지수", en: "Squircle exponent", min: 2, max: 10, step: 0.1, shapes: ["Squircle"] },
  { key: "tailThickness", ko: "꼬리 두께", en: "Tail thickness", min: 10, max: 100, step: 10 },
];
const SHAPES = ["Ellipse", "Rectangle", "Shout", "Thought", "SelfTalk", "Squircle"] as const;
const EMOTIONS = ["General", "Daily", "Serious", "Action", "Comedy", "Fury", "Custom"] as const;

export function StudioProceduralBubbleControls({ params, onChange }: Props) {
  const pick = useBilingual("studio.proceduralSvgSource");
  return <div className="flex min-w-0 flex-col gap-2">
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <label className="flex min-w-0 flex-col gap-1">{pick("말풍선 형태", "Bubble shape")}
        <select className="min-h-11 min-w-0 rounded border border-line bg-field px-2" value={params.shapeType}
          onChange={(event) => {
            const shape = SHAPES.find((value) => value === event.target.value);
            if (shape) onChange({ ...params, shapeType: shape });
          }}>{SHAPES.map((shape) => <option key={shape} value={shape}>{shape}</option>)}</select>
      </label>
      <label className="flex min-w-0 flex-col gap-1">{pick("말풍선 감정", "Bubble emotion")}
        <select className="min-h-11 min-w-0 rounded border border-line bg-field px-2" value={params.emotionType}
          onChange={(event) => {
            const emotion = EMOTIONS.find((value) => value === event.target.value);
            if (emotion) onChange({ ...createDefaultEdProceduralBubbleParams(params.shapeType, emotion),
              width: params.width, height: params.height, hasTail: params.hasTail,
              tailThickness: params.tailThickness, tailTipOffset: params.tailTipOffset });
          }}>{EMOTIONS.map((emotion) => <option key={emotion} value={emotion}>{emotion}</option>)}</select>
      </label>
    </div>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      {FIELDS.filter((field) => !field.shapes || field.shapes.includes(params.shapeType))
        .map((field) => field.key === "numPoints" && params.shapeType === "SelfTalk" ? { ...field, min: 12, max: 48 } : field).map((field) =>
        <label key={field.key} className="flex min-w-0 flex-col gap-1">{pick(field.ko, field.en)}
          <input type="number" className="min-h-11 min-w-0 rounded border border-line bg-field px-2 tabular-nums"
            min={field.min} max={field.max} step={field.step} value={params[field.key]}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              if (!Number.isFinite(value) || value < field.min || value > field.max || (field.step === 1 && !Number.isInteger(value))) return;
              onChange({ ...params, [field.key]: value });
            }} />
        </label>)}
      {([0, 1] as const).map((axis) => <label key={axis} className="flex min-w-0 flex-col gap-1">
        {axis === 0 ? pick("꼬리 가로 위치", "Tail horizontal position") : pick("꼬리 세로 위치", "Tail vertical position")}
        <input type="number" className="min-h-11 min-w-0 rounded border border-line bg-field px-2 tabular-nums" min={-8192} max={8192}
          value={params.tailTipOffset[axis]} onChange={(event) => {
            const value = event.target.valueAsNumber;
            if (!Number.isFinite(value) || Math.abs(value) > 8192) return;
            onChange({ ...params, tailTipOffset: axis === 0 ? [value, params.tailTipOffset[1]] : [params.tailTipOffset[0], value] });
          }} />
      </label>)}
    </div>
    <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={params.hasTail}
      onChange={(event) => onChange({ ...params, hasTail: event.target.checked })} />{pick("꼬리 표시", "Show tail")}</label>
  </div>;
}
