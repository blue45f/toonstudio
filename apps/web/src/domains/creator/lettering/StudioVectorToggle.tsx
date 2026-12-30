import { Check, FlipHorizontal, FlipVertical, MessageCircle, SquaresIntersect } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";

const OPTIONS = {
  flipX: FlipHorizontal, flipY: FlipVertical, tail: MessageCircle, transparency: SquaresIntersect,
};

export function StudioVectorToggle({ option, label, pressed, onChange }: {
  readonly option: keyof typeof OPTIONS;
  readonly label: string;
  readonly pressed: boolean;
  readonly onChange: (pressed: boolean) => void;
}) {
  return <button type="button" aria-pressed={pressed} onClick={() => onChange(!pressed)}
    className="studio-vector-toggle inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-fg">
    <ActionIcon icon={OPTIONS[option]} size={21} glyph={option === "tail" ? "bubble" : option === "transparency" ? "blend" : option} />
    <span>{label}</span><Check className={pressed ? "shrink-0" : "invisible shrink-0"} size={15} aria-hidden />
  </button>;
}
