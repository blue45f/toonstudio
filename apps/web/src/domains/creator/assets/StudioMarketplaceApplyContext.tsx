import { createContext, useContext, type ReactNode } from "react";

import type { StudioCc0Asset, StudioCc0SceneObjectInstance } from "./cc0-asset-delivery";
import type { StudioMarketplacePackApplyOptions } from "./marketplace-deep-link-auto-apply";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";

export interface StudioMarketplaceApplyOutcome {
  readonly status: "applied" | "missing" | "error" | "skipped";
  readonly message: string;
}

export interface StudioMarketplaceOpenOutcome {
  readonly status: "opened" | "unsupported";
  readonly message: string;
}

export interface StudioMarketplaceApplyContextValue {
  readonly applyInstalledPack: (
    pack: StudioCreatorPackDefinition,
    options?: StudioMarketplacePackApplyOptions,
  ) => Promise<StudioMarketplaceApplyOutcome>;
  readonly openBundledPack: (
    pack: StudioCreatorPackDefinition,
    entryId?: string,
  ) => Promise<StudioMarketplaceOpenOutcome>;
  readonly placeCc0ModelIn3d: (
    instance: StudioCc0SceneObjectInstance,
    asset: StudioCc0Asset,
  ) => Promise<boolean> | boolean;
}

const StudioMarketplaceApplyContext = createContext<StudioMarketplaceApplyContextValue | null>(null);

export function StudioMarketplaceApplyProvider({
  value,
  children,
}: {
  readonly value: StudioMarketplaceApplyContextValue;
  readonly children: ReactNode;
}) {
  return (
    <StudioMarketplaceApplyContext value={value}>
      {children}
    </StudioMarketplaceApplyContext>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- paired provider and hook share one context contract
export function useStudioMarketplaceApply(): StudioMarketplaceApplyContextValue | null {
  return useContext(StudioMarketplaceApplyContext);
}
