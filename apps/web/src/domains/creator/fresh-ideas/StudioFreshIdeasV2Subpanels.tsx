/**
 * Re-export barrel for StudioFreshIdeasV2WorkbenchCard subpanels.
 * Preserves backward compatibility with existing imports after splitting into dedicated modules.
 */

export {
  FreshIdeasSourceAndDeconstructDrawer,
  type CustomSourceDraftState,
} from "./FreshIdeasSourceAndDeconstructDrawer";
export { FreshIdeasWorkbenchTopChrome } from "./FreshIdeasSourceDrawer";
export { FreshIdeasModeCEcosystemPanel } from "./FreshIdeasModeCEcosystemPanel";
