import { useRef, useState } from "react";
import { CharacterRangeControl, type CharacterRangeControlProps } from "./CharacterShaperControls";
import type { CharacterApplyStep } from "./character-shaper-contract";
import type { CharacterShaperBinding, CharacterShaperPrecisionGesture } from "./character-shaper-ui-contract";

interface PrecisionRangeProps extends CharacterRangeControlProps {
  readonly binding: CharacterShaperBinding;
  readonly editLabel: string;
  readonly stepForValue: (value: number) => CharacterApplyStep;
  readonly live?: boolean;
}

/** 입력값은 바로 표시하고, 모델에는 그 프레임의 마지막 값만 재생한다. */
export function CharacterPrecisionRange({ binding, editLabel, stepForValue, live = true, ...range }: PrecisionRangeProps) {
  const gesture = useRef<CharacterShaperPrecisionGesture | null>(null);
  const [active, setActive] = useState<CharacterShaperPrecisionGesture | null>(null);
  const frame = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const lastApplied = useRef<number | null>(null);
  const stopFrame = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  const cancel = () => {
    stopFrame();
    gesture.current?.cancel();
    gesture.current = null;
    setActive(null);
    pending.current = null;
    lastApplied.current = null;
  };
  const preview = (value: number) => {
    if (!gesture.current) {
      gesture.current = binding.precisionEditor?.start(editLabel) ?? null;
      setActive(gesture.current);
    }
    const edit = gesture.current;
    if (!edit) return;
    pending.current = value;
    if (frame.current !== null || typeof requestAnimationFrame !== "function") return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const next = pending.current;
      if (next === null || edit !== gesture.current || next === lastApplied.current) return;
      if (edit.preview(stepForValue(next))) lastApplied.current = next;
    });
  };
  const commit = (value: number) => {
    stopFrame();
    const edit = gesture.current;
    if (edit) edit.commit(lastApplied.current === value ? undefined : stepForValue(value));
    else range.onCommit(value);
    gesture.current = null;
    setActive(null);
    pending.current = null;
    lastApplied.current = null;
  };
  const owned = active !== null && active.id === binding.previewEntryId;
  const stale = active !== null && !active.valid();
  const disabled = stale || (owned ? !binding.precisionEditor?.canContinue : range.disabled);
  return <CharacterRangeControl {...range} editOwner={binding.precisionEditor?.owner} disabled={disabled}
    onPreview={live && binding.precisionEditor ? preview : undefined} onCancel={cancel} onCommit={commit} />;
}
