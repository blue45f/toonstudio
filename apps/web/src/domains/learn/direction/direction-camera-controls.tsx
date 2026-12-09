import { useId, type KeyboardEvent } from "react";

export interface CameraChoice<T extends string> { value: T; label: string }

export function CameraChoices<T extends string>({ label, choices, value, onChange }: {
  label: string;
  choices: readonly CameraChoice<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const handleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % choices.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + choices.length) % choices.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = choices.length - 1;
    else return;
    const choice = choices[next];
    if (!choice) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(choice.value);
    const button = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next];
    button?.focus();
  };

  return <div className="direction-camera-choices" role="group" aria-label={label}>
    {choices.map((choice, index) => <button
      type="button"
      key={choice.value}
      aria-pressed={choice.value === value}
      onClick={() => onChange(choice.value)}
      onKeyDown={(event) => handleKey(event, index)}
    >{choice.label}</button>)}
  </div>;
}

export function CameraRange({ label, value, min = 0, max = 100, unit = "%", onChange }: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return <div className="direction-camera-range">
    <label htmlFor={id}><span>{label}</span><output htmlFor={id}>{Math.round(value)}{unit}</output></label>
    <input id={id} type="range" min={min} max={max} step="1" value={value} onChange={(event) => onChange(Number(event.currentTarget.value))} />
  </div>;
}
