import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const shots = [
  ["랩 퍼포먼스", "Rap performance", "Steady medium shot. The performer raps to the beat. Cut to a slow side track on the last bar, keeping the same face and clothes."],
  ["인물 뮤직비디오", "Portrait music video", "Keep the subject and background from the portrait. Start with a close-up, drift sideways on the beat, and end on the original expression."],
  ["시네마틱", "Cinematic reveal", "Open on a foreground detail, rack focus to the subject, and slowly pull back to reveal the setting. One unbroken take."],
  ["반려동물 모험", "Pet adventure", "Use the pet in the reference. Keep its markings and natural proportions. A tiny cape flutters as it walks through a castle gate at sunrise."],
  ["설경 타임랩스", "Snow time-lapse", "Hold the camera still. A dusting of snow settles on the still mountain sculpture as the evening sky fades into a starry night."],
] as const;

export function ComicVideoDirections({ disabled, prompt, onChange }: {
  readonly disabled: boolean;
  readonly prompt: string;
  readonly onChange: (value: string) => void;
}) {
  const bt = useBilingual("studio.comic.media");
  return <fieldset disabled={disabled} className="flex min-w-0 flex-wrap gap-2">
    <legend className="mb-2 text-sm font-semibold">{bt("연출 문구 추가", "Insert a shot description")}</legend>
    {shots.map(([ko, en, direction]) => {
      const next = [prompt.trim(), direction].filter(Boolean).join("\n");
      return <button key={en} type="button"
        className="min-h-11 min-w-11 rounded-xl border border-line px-3 py-2 text-sm disabled:opacity-50"
        disabled={prompt.includes(direction) || next.length > 2000}
        onClick={() => onChange(next)}>{bt(ko, en)}</button>;
    })}
  </fieldset>;
}
