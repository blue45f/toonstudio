import { ArrowLeftRight, ChevronDown, RotateCcw } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import {
  chooseWebtoonStageActor, WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly cast: WebtoonStageCast | null;
  readonly profile: StudioBg3dDeviceProfile;
  readonly busy: boolean;
  readonly onChange: (cast: WebtoonStageCast | null) => void;
}

function CastPortrait({ url }: { readonly url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : (
    <img src={url} width={32} height={32} alt="" decoding="async" draggable={false}
      className="size-8 rounded-full border border-line bg-raised object-cover" onError={() => setFailed(true)} />
  );
}

export function StudioWebtoonCastPicker({ cast, profile, busy, onChange }: Props) {
  const bt = useBilingual("StudioWebtoonCastPicker");
  const [expanded, setExpanded] = useState(false);
  const controls = useId();
  const summary = useId();
  const title = bt("출연 인물 바꾸기", "Change cast");
  const swap = bt("자리 바꾸기", "Swap sides");
  const labels = [bt("왼쪽 인물", "Left character"), bt("오른쪽 인물", "Right character")];
  const roster = WEBTOON_STAGE_CAST.map(model => {
    const entry = webtoonStageModel(model, profile);
    return { model, name: bt(entry.labelKo, entry.labelEn), portrait: entry.thumbnailUrl };
  });
  const seat = (index: 0 | 1) => (
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-fg-2">
      {labels[index]}
      <select data-select-native disabled={busy} value={cast?.[index] ?? ""}
        className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-field px-2 text-sm text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
        onChange={event => {
          const actor = WEBTOON_STAGE_CAST.find(id => id === event.currentTarget.value);
          if (actor) {
            const next = chooseWebtoonStageActor(cast, index, actor);
            if (next !== cast) onChange(next);
          }
        }}>
        {!cast && <option value="" disabled>{bt("추천", "Auto")}</option>}
        {roster.map(({ model, name }) => (
          <option key={model} value={model} disabled={model === cast?.[1 - index]}>{name}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel [overflow-wrap:anywhere]">
      <button type="button" aria-label={title} aria-expanded={expanded} aria-controls={controls}
        aria-describedby={summary} disabled={busy} onClick={() => setExpanded(open => !open)}
        className={cn("flex min-h-11 w-full items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50",
          STUDIO_FOCUS_RING)}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1.5">
          <span>{title}</span>
          <span id={summary} aria-live="polite" aria-atomic="true" className="flex flex-wrap items-center gap-2 text-fg-2">
            {cast ? cast.map((id, index) => {
              const actor = roster.find(item => item.model === id);
              return actor && (
                <span key={id} className="inline-flex items-center gap-1">
                  {actor.portrait && <CastPortrait url={actor.portrait} />}
                  <span className="sr-only">{labels[index]} </span>
                  {actor.name}
                </span>
              );
            }) : bt("장면별 추천", "Scene defaults")}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={cn("shrink-0", expanded && "rotate-180")} />
      </button>
      <div hidden={!expanded} id={controls} className="border-t border-line px-2.5 py-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5">
          {seat(0)}
          <button type="button" aria-label={swap} title={swap}
            disabled={busy || !cast} onClick={() => cast && onChange([cast[1], cast[0]])}
            className={cn("grid size-11 place-items-center rounded-lg border border-line bg-card text-fg hover:bg-raised disabled:opacity-50", STUDIO_FOCUS_RING)}>
            <ArrowLeftRight size={17} aria-hidden />
          </button>
          {seat(1)}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <p className="min-w-0 flex-1 basis-32 text-xs leading-relaxed text-fg-2">
            {cast ? bt("1인 장면에는 왼쪽 인물만 나와요.", "Solo scenes use the left character.")
              : bt("한 명을 고르면 상대를 추천해요.", "Pick one character to get a suggested partner.")}
          </p>
          <button type="button" disabled={busy || !cast} onClick={() => onChange(null)}
            className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50",
              STUDIO_FOCUS_RING)}>
            <RotateCcw size={14} aria-hidden />
            {bt("추천으로 복원", "Restore defaults")}
          </button>
        </div>
      </div>
    </div>
  );
}
