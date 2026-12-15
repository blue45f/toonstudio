import { BookmarkPlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { pushCharacterShaperKeyLayer } from "../character-platform/sculpt-workspace/character-sculpt-ui-model";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { normalizeStudioVrmPoseName, STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH } from "./studio-vrm-pose-name";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly disabled: boolean;
  readonly label: string;
  readonly count: number;
  readonly onSave: (name: string) => boolean;
}

const action = cn(STUDIO_FOCUS_RING,
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg enabled:hover:bg-raised disabled:opacity-50");

/** 저장 이름을 정하는 동안 캐릭터와 적용할 자세를 계속 볼 수 있게 한다. */
export function StudioVrmPoseSave({ disabled, label, count, onSave }: Props) {
  const bt = useBilingual("StudioVrmPoseSave");
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const expanded = draft !== null;
  const name = normalizeStudioVrmPoseName(draft ?? "");
  const limit = STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH;
  const invalid = !name || name.length > limit;
  const error = !name ? bt("포즈 이름을 입력해 주세요.", "Enter a pose name.")
    : name.length > limit ? bt(`포즈 이름은 ${limit}자까지 쓸 수 있어요.`, `Use up to ${limit} characters.`)
    : failed ? bt("저장하지 못했어요. 이름과 저장 공간을 확인해 주세요.", "Couldn’t save. Check the name and available space.") : "";
  const close = () => {
    setDraft(null);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!expanded) return;
    input.current?.focus();
    input.current?.select();
    return pushCharacterShaperKeyLayer((event) => {
      if (event.key !== "Escape" || !(event.target instanceof Node)
        || !(region.current?.contains(event.target) || event.target === trigger.current)) return false;
      event.stopImmediatePropagation();
      if (!event.isComposing) {
        event.preventDefault();
        close();
      }
      return true;
    }, window);
  }, [expanded]);

  const save = () => {
    if (disabled || invalid) return;
    if (onSave(name)) close();
    else setFailed(true);
  };
  return <>
    <button ref={trigger} type="button" disabled={disabled && !expanded} className={action}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      onClick={() => {
        if (expanded) { close(); return; }
        setFailed(false);
        setDraft(bt(`내 포즈 ${count + 1}`, `My pose ${count + 1}`));
      }}>
      <BookmarkPlus size={15} aria-hidden />{label}
    </button>
    {expanded && <div ref={region} id={id} className="grid min-w-0 basis-full grid-cols-[minmax(0,1fr)_auto] gap-1.5">
      <label className="col-span-2 grid min-w-0 gap-1 text-xs font-semibold text-fg">
        {bt("포즈 이름", "Pose name")}
        <input ref={input} type="text" value={draft} autoComplete="off" aria-invalid={invalid}
          aria-describedby={error ? id + "-error" : undefined}
          className={cn("h-11 w-full min-w-0 rounded-xl border border-line bg-card px-2.5 text-base text-fg", STUDIO_FOCUS_RING)}
          onChange={(event) => { setFailed(false); setDraft(event.currentTarget.value); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) save();
          }} />
      </label>
      {error && <p role="alert" id={id + "-error"} className="col-span-2 text-xs leading-relaxed text-bad">{error}</p>}
      <button type="button" disabled={disabled || invalid} onClick={save} className={cn(action, "border-accent/50 bg-accent-soft")}>
        {bt("이 이름으로 저장", "Save pose")}
      </button>
      <button type="button" onClick={close} className={action}>{bt("취소", "Cancel")}</button>
    </div>}
  </>;
}
