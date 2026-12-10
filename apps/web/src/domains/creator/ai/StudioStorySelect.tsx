import { ChevronDown } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/shared/lib/utils";

import { STORY_FIELD_CLASS } from "./story-workspace-ui";

export function StudioStorySelect(props: ComponentPropsWithoutRef<"select">) {
  return <span className="relative block min-w-0">
    <select
      {...props}
      data-select-native
      className={cn(STORY_FIELD_CLASS, "block appearance-none px-3 py-2 pe-8 leading-[1.35] forced-colors:appearance-auto forced-colors:pe-3")}
    />
    <ChevronDown
      aria-hidden
      focusable="false"
      className="pointer-events-none absolute end-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-2 forced-colors:hidden"
    />
  </span>;
}
