import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CharacterStylePortrait } from "./CharacterStylePortrait";
import { useFaceNames } from "./studio-vrm-face-i18n";
import { useAvatarForgeText } from "./studio-vrm-avatar-forge-i18n";
import { FACE_SHAPE_PRESETS } from "./studio-vrm-face-shapes";
import { exportStudioVrmFromGenerateRecipe, type StudioVrmGenerateRecipe } from "./studio-vrm-generate-recipe";
import type { StudioVrmPortraitStage } from "./studio-vrm-generate-render-thumbnail";
import { STUDIO_VRM_PROPORTION_PRESETS } from "./studio-vrm-proportion-core";
import { STUDIO_WEBTOON_STYLES, WEBTOON_EYES, type StudioWebtoonStyleId, type WebtoonEyes } from "./studio-vrm-webtoon-face";
import { recommendedWebtoonStyle, type StudioWebtoonOptions } from "./studio-vrm-webtoon-preset";
import type { StudioVrmThumbnailExpressionOption } from "./StudioVrmGenerateThumbnailShot";

const scales = [...STUDIO_VRM_PROPORTION_PRESETS].sort((a, b) => a.targetHeadUnits - b.targetHeadUnits);
const field = "block min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent";
const label = "grid min-w-0 gap-1 text-xs font-medium text-fg-2";

type PortraitProps = {
  readonly recipe: StudioVrmGenerateRecipe;
  readonly expressions: readonly StudioVrmThumbnailExpressionOption[];
  readonly name: string;
};

function WebtoonStage({ recipe, expressions, name }: PortraitProps) {
  const bt = useBilingual("StudioVrmWebtoonSettings");
  const [choice, setChoice] = useState("neutral");
  const [full, setFull] = useState(false);
  const [angle, setAngle] = useState(0);
  const [weight, setWeight] = useState(100);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const stage = useRef<StudioVrmPortraitStage | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; angle: number; id: number } | null>(null);
  const names = useFaceNames();
  const options = [
    { text: bt("감정", "Feelings"), entries: expressions },
    { text: bt("눈과 시선", "Eyes and gaze"), entries: ["blink", "blinkLeft", "blinkRight", "lookUp", "lookDown", "lookLeft", "lookRight"].map(standardOption) },
    { text: bt("발음", "Speech"), entries: ["aa", "ih", "ou", "ee", "oh"].map(standardOption) },
  ];
  function standardOption(id: string) {
    return { id, label: names.expression({ id, label: id }) };
  }
  const expression = options.flatMap(({ entries }) => entries).find((entry) => entry.id === choice) ?? expressions[0];
  useEffect(() => {
    if (typeof WebGL2RenderingContext === "undefined") {
      setStatus("failed");
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const { signal } = controller;
    // A drag in the fine editor only rebuilds the mesh after the last change.
    const timer = window.setTimeout(async () => {
      try {
        const { createStudioVrmPortraitStage } = await import("./studio-vrm-generate-render-thumbnail");
        if (signal.aborted) return;
        const next = await createStudioVrmPortraitStage(() => exportStudioVrmFromGenerateRecipe(recipe), { size: 512, closeUp: true }, signal);
        if (signal.aborted || !host.current) {
          next?.dispose();
          return;
        }
        if (!next) {
          setStatus("failed");
          return;
        }
        next.canvas.className = "block size-full";
        host.current.replaceChildren(next.canvas);
        stage.current = next;
        setStatus("ready");
      } catch {
        if (!signal.aborted) setStatus("failed");
      }
    }, 160);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      stage.current?.canvas.remove();
      stage.current?.dispose();
      stage.current = null;
    };
  }, [recipe]);
  useEffect(() => {
    if (status === "ready") stage.current?.show(expression.id, angle * Math.PI / 180, full, weight / 100);
  }, [expression.id, angle, full, weight, status]);

  if (status === "failed") return (
    <div className="space-y-1.5">
      {recipe.presetId && <div className="mx-auto aspect-square w-24 overflow-hidden rounded-xl">
        <CharacterStylePortrait id={recipe.presetId} label={name}>{name}</CharacterStylePortrait>
      </div>}
      <p role="status" className="text-xs text-fg-2">{bt("3D를 불러오지 못해 스타일 원화를 보여 드려요.", "3D preview is unavailable. Showing style art.")}</p>
    </div>
  );
  const spin = bt("돌려 보기", "Rotate");
  return (
    <div className="space-y-2" data-webtoon-stage={status}>
      <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-xl bg-raised"
        style={{ maxWidth: "clamp(6.25rem, 100dvh - var(--portrait-controls-height, 26rem), 17rem)" }}>
        <div ref={host} role="img" className="size-full cursor-grab touch-pan-y active:cursor-grabbing"
          aria-label={name + " · " + expression.label}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            drag.current = { start: event.clientX, angle, id: event.pointerId };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            const next = start.angle - (event.clientX - start.start) * 220 / event.currentTarget.clientWidth;
            setAngle(Math.round((((next + 180) % 360 + 360) % 360 - 180) / 5) * 5);
          }}
          onLostPointerCapture={() => { drag.current = null; }} />
        {status === "loading" && (
          <span className="absolute inset-0 grid place-items-center text-xs text-fg-2" role="status">
            {bt("캐릭터를 준비하고 있어요", "Preparing your character")}
          </span>
        )}
      </div>
      <div className="grid min-w-0 gap-2" data-webtoon-weight={expression.id !== "neutral"}>
        <label className="flex min-w-0 items-center gap-2 text-xs font-medium text-fg-2">
          <span className="shrink-0">{bt("표정 미리보기", "Expression")}</span>
          <select data-webtoon-expression="" value={expression.id} className={field + " flex-1"}
            onChange={(event) => { setChoice(event.currentTarget.value); setWeight(100); }}>
            {options.map(({ text, entries }) => (
              <optgroup key={text} label={text}>
                {entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {expression.id !== "neutral" && (
          <label className="flex min-h-11 min-w-0 items-center gap-1 text-xs text-fg-2">
            <span className="shrink-0">{bt("표정 강도", "Intensity")}</span>
            <input type="range" min="0" max="100" step="5" value={weight} className="h-11 min-w-0 flex-1 accent-accent"
              aria-valuetext={weight + "%"} onChange={(event) => setWeight(event.currentTarget.valueAsNumber)} />
            <span className="w-10 shrink-0 text-right tabular-nums" aria-hidden>{weight}%</span>
          </label>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-xs text-fg-2">
          <span className="shrink-0">{spin}</span>
          <input type="range" min="-180" max="180" step="5" value={angle} aria-label={spin}
            aria-valuetext={angle + "°"} onChange={(event) => setAngle(event.currentTarget.valueAsNumber)}
            className="h-11 min-w-0 flex-1 accent-accent" />
        </label>
        <button type="button" className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg" onClick={() => setFull((current) => !current)}>
          {full ? bt("얼굴 보기", "Face") : bt("전신 보기", "Full body")}
        </button>
      </div>
    </div>
  );
}

export function StudioVrmWebtoonSettings({
  options, onChange, disabled, open, ...portrait
}: PortraitProps & {
  readonly open: boolean;
  readonly options: StudioWebtoonOptions;
  readonly onChange: (value: StudioWebtoonOptions) => void;
  readonly disabled: boolean;
}) {
  const bt = useBilingual("StudioVrmWebtoonSettings");
  const faceName = useAvatarForgeText();
  const { recipe } = portrait;
  const styleLabels: Record<StudioWebtoonStyleId, string> = {
    "kr-webtoon-romance": bt("로맨스", "Romance"),
    "kr-webtoon-action": bt("액션", "Action"),
    "sd-chibi": bt("SD", "Chibi"),
  };
  const automatic = bt("추천", "Auto");
  const style = recommendedWebtoonStyle(recipe.state.presetId);
  const eyeLabels: Record<WebtoonEyes, string> = {
    almond: bt("아몬드형", "Almond"), round: bt("동그란 눈", "Round"),
    upturned: bt("올라간 눈", "Upturned"), downturned: bt("처진 눈", "Downturned"),
    narrow: bt("가느다란 눈", "Narrow"),
  };
  const irisOptions = [
    ["#955f4d", bt("밤색", "Chestnut")], ["#c18a43", bt("호박색", "Amber")],
    ["#5f9e89", bt("비취색", "Jade")], ["#578bc0", bt("바다색", "Ocean")],
    ["#9a729f", bt("자두색", "Plum")], ["#728298", bt("은회색", "Silver")],
  ];
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2.5" data-webtoon-settings="">
      <legend className="sr-only">{bt("캐릭터 외형", "Character appearance")}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          {bt("화풍", "Art style")}
          <select className={field} data-webtoon-style="" value={options.style ?? ""}
            onChange={(event) => {
              const id = event.currentTarget.value;
              onChange({ ...options, style: id === "classic" ? id : STUDIO_WEBTOON_STYLES.find((entry) => entry === id) });
            }}>
            <option value="">{automatic} · {styleLabels[style]}</option>
            {STUDIO_WEBTOON_STYLES.map((id) => <option value={id} key={id}>{styleLabels[id]}</option>)}
            <option value="classic">{bt("기본 3D", "Classic 3D")}</option>
          </select>
        </label>
        <label className={label}>
          {bt("몸 비율", "Proportions")}
          <select className={field} data-webtoon-scale="" value={options.scale ?? ""}
            onChange={(event) => onChange({ ...options, scale: event.currentTarget.value || undefined })}>
            <option value="">{automatic} · {recipe.webtoonStyle === "sd-chibi" ? 3 : 8}{bt("등신", " heads")}</option>
            {scales.map(({ id, targetHeadUnits }) => (
              <option key={id} value={id}>{targetHeadUnits}{bt("등신", " heads")}</option>
            ))}
          </select>
        </label>
        <label className={label}>
          {bt("얼굴형", "Face shape")}
          <select className={field} data-webtoon-face="" value={options.face ?? ""} onChange={(event) => {
            const id = event.currentTarget.value;
            onChange({ ...options, face: FACE_SHAPE_PRESETS.find((entry) => entry.id === id)?.id });
          }}>
            <option value="">{automatic}</option>
            {FACE_SHAPE_PRESETS.map(({ id }) => <option key={id} value={id}>{faceName(`face.${id}`)}</option>)}
          </select>
        </label>
        {recipe.webtoonStyle && (
          <label className={label}>
            {bt("눈매", "Eye shape")}
            <select className={field} data-webtoon-eyes="" value={options.eyes ?? ""} onChange={(event) => {
              const eyes = WEBTOON_EYES.find((shape) => shape === event.currentTarget.value);
              onChange({ ...options, eyes });
            }}>
              <option value="">{automatic} · {eyeLabels[recipe.webtoonEyes ?? "almond"]}</option>
              {WEBTOON_EYES.map((shape) => <option value={shape} key={shape}>{eyeLabels[shape]}</option>)}
            </select>
          </label>
        )}
        {recipe.webtoonStyle && (
          <label className={label}>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-3 shrink-0 rounded-full border border-line" style={{ backgroundColor: recipe.webtoonIris }} />
              {bt("눈동자", "Eye color")}
            </span>
            <select className={field} data-webtoon-iris="" value={options.iris ?? ""}
              onChange={(event) => onChange({ ...options, iris: event.currentTarget.value || undefined })}>
              <option value="">{automatic}</option>
              {irisOptions.map(([hex, name]) => <option key={hex} value={hex}>{name}</option>)}
            </select>
          </label>
        )}
        {Object.values(options).some(Boolean) && (
          <button type="button" className="min-h-11 self-end rounded-lg text-xs font-semibold text-fg-2 underline underline-offset-4 hover:text-fg"
            onClick={() => onChange({})}>{bt("추천값으로", "Reset look")}</button>
        )}
      </div>
      {open && <WebtoonStage {...portrait} />}
    </fieldset>
  );
}
