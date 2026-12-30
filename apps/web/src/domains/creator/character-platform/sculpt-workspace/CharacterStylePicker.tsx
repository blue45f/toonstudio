import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CharacterStylePortrait } from "../../vrm/CharacterStylePortrait";
import { AVATAR_FORGE_PRESETS } from "../../vrm/studio-vrm-avatar-forge";
import { useAvatarForgeNames } from "../../vrm/studio-vrm-avatar-forge-names-i18n";
import { StudioVrmAvatarForgePreview } from "../../vrm/StudioVrmAvatarForgePreview";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./character-style-picker.css";

function indexOfStyle(id: string) {
  return Math.max(0, AVATAR_FORGE_PRESETS.findIndex(style => style.id === id));
}

/** 목록을 넘기는 동안에는 작업 중인 인물을 바꾸지 않는다. */
export function CharacterStylePicker({ selected, disabled, onChoose }: {
  readonly selected: string;
  readonly disabled: boolean;
  readonly onChoose: (id: string) => void;
}) {
  const bt = useBilingual("CharacterStylePicker");
  const name = useAvatarForgeNames();
  const t = useT();
  const pageSize = useMediaQuery("(min-height: 790px)") ? 6 : 3;
  const pageCount = Math.ceil(AVATAR_FORGE_PRESETS.length / pageSize);
  const [anchor, setAnchor] = useState(() => indexOfStyle(selected));
  const page = Math.floor(anchor / pageSize);
  const stepPage = (delta: number) => setAnchor(((page + delta + pageCount) % pageCount) * pageSize);
  const id = useId();
  const styles = AVATAR_FORGE_PRESETS.slice(page * pageSize, (page + 1) * pageSize);
  const step = cn("grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg hover:bg-raised disabled:opacity-50", STUDIO_FOCUS_RING);
  const choose = (style: string) => {
    if (disabled) return;
    setAnchor(indexOfStyle(style));
    if (selected !== style) onChoose(style);
  };
  return (
    <section className="min-w-0 space-y-2" aria-label={bt("스타일 미리보기", "Style previews")}>
      <div className="flex items-center gap-1.5">
        <select aria-label={t("studio.character.hairParts.base", "기본 스타일")} value={selected}
          disabled={disabled} onChange={event => choose(event.currentTarget.value)}
          className={cn("min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-2 text-sm font-semibold text-fg", STUDIO_FOCUS_RING)}>
          {AVATAR_FORGE_PRESETS.map(style =>
            <option key={style.id} value={style.id}>{name(`preset.${style.id}.label`)}</option>)}
        </select>
        <button type="button" className={step} disabled={disabled} aria-controls={id}
          aria-label={bt("이전 스타일 보기", "See previous styles")} onClick={() => stepPage(-1)}>
          <ChevronLeft size={18} aria-hidden />
        </button>
        <span aria-live="polite" aria-atomic="true" className="min-w-8 text-center text-xs tabular-nums text-fg-2">{page + 1} / {pageCount}</span>
        <button type="button" className={step} disabled={disabled} aria-controls={id}
          aria-label={bt("다음 스타일 보기", "See next styles")} onClick={() => stepPage(1)}>
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
      <div id={id} className="grid grid-cols-3 gap-1.5">
        {styles.map(style => {
          const active = selected === style.id;
          const label = name(`preset.${style.id}.label`);
          return (
            <button type="button" key={style.id} disabled={disabled} aria-label={label}
              title={name(`preset.${style.id}.hint`)} data-character-style={style.id}
              aria-pressed={active} onClick={() => choose(style.id)}
              className={cn("group relative flex min-h-11 min-w-0 flex-col items-stretch overflow-hidden rounded-xl border text-xs font-semibold disabled:opacity-50",
                STUDIO_FOCUS_RING, active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg hover:bg-raised")}>
              <span aria-hidden="true" className="block aspect-square w-full overflow-hidden bg-panel">
                <CharacterStylePortrait id={style.id}>
                  <StudioVrmAvatarForgePreview state={style.state} showBody={false} variant="compact" label={label} />
                </CharacterStylePortrait>
              </span>
              <span className="m-auto px-1 py-1.5 leading-tight [overflow-wrap:anywhere] [word-break:keep-all]">{label}</span>
              {active && <span aria-hidden data-style-check="" className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                <Check size={14} strokeWidth={2.5} aria-hidden />
              </span>}
            </button>
          );
        })}
      </div>
      <p data-character-style-note="" className="text-xs leading-snug text-fg-2">
        {bt("스타일 원화예요. 만든 뒤 3D로 다듬을 수 있어요.",
          "Style artwork. Refine your character in 3D after creation.")}
      </p>
    </section>
  );
}
