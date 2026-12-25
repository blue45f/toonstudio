import { ChevronDown } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/shared/lib/utils";

/** A real select with a separate arrow. A background-image hides text contrast from the browser audit;
 * native appearance can also collapse the 44px touch target in WebKit. */
export function CreativeSelect({ className, ...props }: ComponentPropsWithoutRef<"select">) {
  return <span className="relative block min-w-0">
    <select {...props} data-select-native
      className={cn(className, "block appearance-none px-3 py-2 pe-8 leading-[1.35] forced-colors:appearance-auto forced-colors:pe-3")} />
    <ChevronDown aria-hidden="true" focusable="false"
      className="pointer-events-none absolute end-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-2 forced-colors:hidden" />
  </span>;
}
