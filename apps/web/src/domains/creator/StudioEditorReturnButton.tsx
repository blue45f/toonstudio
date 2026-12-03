import { ArrowLeft } from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioEditorReturnButtonVariant = "lane" | "immersive";

export function StudioEditorReturnButton({
  className,
  onReturn,
  variant,
}: {
  readonly className?: string;
  readonly onReturn: () => void;
  readonly variant: StudioEditorReturnButtonVariant;
}) {
  const bt = useBilingual("studio.editorReturn");
  const label = bt("이전 화면으로 돌아가기", "Back to the previous screen");
  return (
    <button
      type="button"
      aria-label={label}
      data-studio-editor-return={variant}
      data-tooltip={label}
      onClick={onReturn}
      className={cn(
        buttonClass({ size: "sm", variant: "quiet" }),
        "min-h-11 min-w-11 shrink-0 gap-1.5",
        variant === "lane" &&
          "border border-line/70 bg-panel/95 px-2.5",
        variant === "immersive" &&
          "rounded-full border border-line/70 bg-raised/80 px-2.5 max-[429px]:size-11 max-[429px]:px-0",
        className,
      )}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      <span className={variant === "lane" ? "hidden lg:inline" : "sr-only"}>{bt("이전", "Back")}</span>
    </button>
  );
}
