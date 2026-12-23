import type { ReactElement } from "react";

import type { ToonStudioDeliveryStatus } from "./ecosystem-benchmark-data";

import { cn } from "@/shared/lib/utils";

const MARK: Readonly<Record<ToonStudioDeliveryStatus, string>> = {
  current: "bg-good",
  "in-progress": "border-4 border-warn",
  target: "border-2 border-dashed border-fg-2",
};

/** 구현 상태 표식. 색과 테두리를 함께 달리한다. */
export function ExclusiveStatusMark({ status, label }: { readonly status: ToonStudioDeliveryStatus; readonly label: string }): ReactElement {
  return <span role="img" aria-label={label} className={cn("size-3.5 shrink-0 rounded-full", MARK[status])} />;
}
