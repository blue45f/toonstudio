/**
 * Canonical registry for advanced ToonStudio project capabilities.
 *
 * Route and document surfaces consume this single registry instead of importing feature modules
 * by ad-hoc string paths. Keeping the module values here also makes a missing integration file a
 * compile-time failure rather than a production-only lazy-route failure.
 */

import * as archiveManifest from "../storage/archive-manifest";
import * as assetPassport from "../assets/asset-passport";
import * as assetProvider from "../assets/asset-provider";
import * as competitorCapabilityEvidence from "../platform-runtime/studio-competitor-capability-evidence";
import * as fontAudit from "../lettering/font-audit";
import * as marketplaceSubmission from "../assets/marketplace-submission";
import * as pluginRegistry from "../project/plugin-registry";
import * as publishingConnector from "../publishing/publishing-connector";
import * as publishingPackage from "../publishing/publishing-package";
import * as rightsGraph from "../publishing/rights-graph";

export const STUDIO_FEATURE_MODULE_REGISTRY = Object.freeze({
  archiveManifest,
  assetPassport,
  assetProvider,
  competitorCapabilityEvidence,
  fontAudit,
  marketplaceSubmission,
  pluginRegistry,
  publishingConnector,
  publishingPackage,
  rightsGraph,
});

export type StudioFeatureModuleId = keyof typeof STUDIO_FEATURE_MODULE_REGISTRY;

export const STUDIO_FEATURE_CAPABILITY_COUNT = Object.keys(
  STUDIO_FEATURE_MODULE_REGISTRY,
).length;

export function studioFeatureModule(id: StudioFeatureModuleId) {
  return STUDIO_FEATURE_MODULE_REGISTRY[id];
}
