import { createContext, Suspense, useContext, useState, type ReactNode } from "react";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import "../status-i18n/studio-brush-canvas-status-i18n-core";
import type { PageState } from "../project/page-state";
import type { StudioColorProofDocument } from "./studio-color-proof-document";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const ProofDialog = lazyRetry(() => import("./StudioColorProofDialog"), "StudioColorProofDialog");
const Context = createContext<(() => void) | null>(null);
export interface StudioColorProofHost {
  readonly page: PageState;
  readonly color: string;
  readonly disabled: boolean;
  readonly getCurrentPage: () => PageState | undefined;
  readonly capture: () => Promise<HTMLCanvasElement[]>;
  readonly commitProfile: (source: PageState, profile: StudioColorProofDocument | undefined) => boolean;
}
/** Intent-only loading keeps the ICC parser, transform and binary encoder off the startup graph. */
export function StudioColorProofProvider({ children, ...host }: StudioColorProofHost & { children: ReactNode }) {
  const bt = useBilingual("studio.colorProof");
  const t = useT();
  const [opened, setOpened] = useState(false);
  return <Context value={() => setOpened(true)}>
    {children}
    {opened ? <Suspense fallback={<div role="status" className="fixed bottom-4 right-4 z-[190] rounded bg-panel p-3 text-sm">{t("studio.brushCanvasStatus.color.proofToolOpening", "ICC 도구를 여는 중…")} <button type="button" className="min-h-11 px-3" onClick={() => setOpened(false)}>{bt("취소", "Cancel")}</button></div>}>
      <ProofDialog key={host.page.id} host={host} onClose={() => setOpened(false)} />
    </Suspense> : null}
  </Context>;
}
export function StudioColorProofLauncher() {
  const bt = useBilingual("studio.colorProof");
  const open = useContext(Context);
  if (!open) return null;
  return <button type="button" onClick={open} className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" aria-haspopup="dialog">{bt("ICC 색상 확인·출력", "Check and export print colors (ICC)")}</button>;
}
