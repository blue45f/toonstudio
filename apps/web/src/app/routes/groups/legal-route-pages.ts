import { lazyRetry } from "@/shared/lib/lazy-retry";

export const AboutPage = lazyRetry(
  () => import("@/domains/legal/AboutPage").then((module) => ({ default: module.AboutPage })),
  "AboutPage",
);
export const WebtoonWorkflowPage = lazyRetry(
  () => import("@/domains/legal/WebtoonWorkflowPage").then((module) => ({ default: module.WebtoonWorkflowPage })),
  "WebtoonWorkflowPage",
);
export const TechnologyPage = lazyRetry(
  () => import("@/domains/legal/TechnologyPage").then((module) => ({ default: module.TechnologyPage })),
  "TechnologyPage",
);
export const EngineeringStoryPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringStoryPage").then((module) => ({ default: module.EngineeringStoryPage })),
  "EngineeringStoryPage",
);
export const EngineeringPlaybookPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringPlaybookPage").then((module) => ({ default: module.EngineeringPlaybookPage })),
  "EngineeringPlaybookPage",
);
export const EngineeringGuidesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringGuidesPage").then((module) => ({ default: module.EngineeringGuidesPage })),
  "EngineeringGuidesPage",
);
export const EngineeringReferencesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringReferencesPage").then((module) => ({ default: module.EngineeringReferencesPage })),
  "EngineeringReferencesPage",
);
export const EngineeringFieldNotesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringFieldNotesPage").then((module) => ({ default: module.EngineeringFieldNotesPage })),
  "EngineeringFieldNotesPage",
);
export const EngineeringDeckPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringDeckPage").then((module) => ({ default: module.EngineeringDeckPage })),
  "EngineeringDeckPage",
);
export const EngineeringVideosPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringVideosPage").then((module) => ({ default: module.EngineeringVideosPage })),
  "EngineeringVideosPage",
);
export const EngineeringLicensesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringLicensesPage").then((module) => ({ default: module.EngineeringLicensesPage })),
  "EngineeringLicensesPage",
);
export const EngineeringGlossaryPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringGlossaryPage").then((module) => ({ default: module.EngineeringGlossaryPage })),
  "EngineeringGlossaryPage",
);
export const EngineeringAtlasPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringAtlasPage").then((module) => ({ default: module.EngineeringAtlasPage })),
  "EngineeringAtlasPage",
);
export const EngineeringArchitecturePage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringArchitecturePage").then((module) => ({ default: module.EngineeringArchitecturePage })),
  "EngineeringArchitecturePage",
);
export const EngineeringInfrastructureBlueprintPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringInfrastructureBlueprintPage").then((module) => ({ default: module.EngineeringInfrastructureBlueprintPage })),
  "EngineeringInfrastructureBlueprintPage",
);
export const ExclusiveCapabilitiesPage = lazyRetry(
  () => import("@/domains/showcase/public/ecosystem-benchmark-deck").then((module) => ({ default: module.ExclusiveCapabilitiesPage })),
  "ExclusiveCapabilitiesPage",
);
export const ThreeDToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/three-d-tools-benchmark").then((module) => ({ default: module.ThreeDToolsBenchmarkPage })),
  "ThreeDToolsBenchmarkPage",
);
export const AiToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((module) => ({ default: module.AiToolsBenchmarkPage })),
  "AiToolsBenchmarkPage",
);
export const CollabToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((module) => ({ default: module.CollabToolsBenchmarkPage })),
  "CollabToolsBenchmarkPage",
);
export const MarketToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((module) => ({ default: module.MarketToolsBenchmarkPage })),
  "MarketToolsBenchmarkPage",
);
export const VirtualOfficeBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((module) => ({ default: module.VirtualOfficeBenchmarkPage })),
  "VirtualOfficeBenchmarkPage",
);
export const EngineeringLibrariesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringLibrariesPage").then((module) => ({ default: module.EngineeringLibrariesPage })),
  "EngineeringLibrariesPage",
);
export const DrawingToolComparisonPage = lazyRetry(
  () => import("@/domains/legal/technology/DrawingToolComparisonPage").then((module) => ({ default: module.DrawingToolComparisonPage })),
  "DrawingToolComparisonPage",
);
export const BenchmarkHubPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkHubPage").then((module) => ({ default: module.BenchmarkHubPage })),
  "BenchmarkHubPage",
);
export const BenchmarkBrushesPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((module) => ({ default: module.BenchmarkBrushesPage })),
  "BenchmarkBrushesPage",
);
export const BenchmarkFiltersPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((module) => ({ default: module.BenchmarkFiltersPage })),
  "BenchmarkFiltersPage",
);
export const BenchmarkCollabOfficePage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((module) => ({ default: module.BenchmarkCollabOfficePage })),
  "BenchmarkCollabOfficePage",
);
export const Benchmark3dStudioPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((module) => ({ default: module.Benchmark3dStudioPage })),
  "Benchmark3dStudioPage",
);
export const BenchmarkAiAssistPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((module) => ({ default: module.BenchmarkAiAssistPage })),
  "BenchmarkAiAssistPage",
);
export const ProductPrinciplesPage = lazyRetry(
  () => import("@/domains/legal/ProductPrinciplesPage").then((module) => ({ default: module.ProductPrinciplesPage })),
  "ProductPrinciplesPage",
);
export const HelpCenterPage = lazyRetry(
  () => import("@/domains/legal/HelpCenterPage").then((module) => ({ default: module.HelpCenterPage })),
  "HelpCenterPage",
);
export const ServiceStatusPage = lazyRetry(
  () => import("@/domains/legal/ServiceStatusPage").then((module) => ({ default: module.ServiceStatusPage })),
  "ServiceStatusPage",
);
export const AccessibilityPage = lazyRetry(
  () => import("@/domains/legal/AccessibilityPage").then((module) => ({ default: module.AccessibilityPage })),
  "AccessibilityPage",
);
export const CrawlerPolicyPage = lazyRetry(
  () => import("@/domains/legal/CrawlerPolicyPage").then((module) => ({ default: module.CrawlerPolicyPage })),
  "CrawlerPolicyPage",
);
export const DataSourcesPage = lazyRetry(
  () => import("@/domains/creator-resources/SourcesPage").then((module) => ({ default: module.SourcesPage })),
  "DataSourcesPage",
);
export const DesignSystemPage = lazyRetry(
  () => import("@/domains/legal/DesignSystemPage").then((module) => ({ default: module.DesignSystemPage })),
  "DesignSystemPage",
);
export const SitemapPage = lazyRetry(
  () => import("@/domains/legal/SitemapPage").then((module) => ({ default: module.SitemapPage })),
  "SitemapPage",
);
export const SitemapSectionPage = lazyRetry(
  () => import("@/domains/legal/SitemapPage").then((module) => ({ default: module.SitemapSectionPage })),
  "SitemapSectionPage",
);
export const SitemapDirectoryPage = lazyRetry(
  () => import("@/domains/legal/SitemapDirectoryPage").then((module) => ({ default: module.SitemapDirectoryPage })),
  "SitemapDirectoryPage",
);
export const CopyrightPage = lazyRetry(
  () => import("@/domains/legal/CopyrightPage").then((module) => ({ default: module.CopyrightPage })),
  "CopyrightPage",
);
export const TermsPage = lazyRetry(
  () => import("@/domains/legal/PolicyPage").then((module) => ({ default: module.TermsPage })),
  "TermsPage",
);
export const PrivacyPage = lazyRetry(
  () => import("@/domains/legal/PolicyPage").then((module) => ({ default: module.PrivacyPage })),
  "PrivacyPage",
);
export const ContactPage = lazyRetry(
  () => import("@/domains/legal/ContactPage").then((module) => ({ default: module.ContactPage })),
  "ContactPage",
);
export const BusinessPage = lazyRetry(
  () => import("@/domains/legal/BusinessPage").then((module) => ({ default: module.BusinessPage })),
  "BusinessPage",
);
export const CreatorSupportPage = lazyRetry(
  () => import("@/domains/legal/CreatorSupportPage").then((module) => ({ default: module.CreatorSupportPage })),
  "CreatorSupportPage",
);
export const SupportUsPage = lazyRetry(
  () => import("@/domains/legal/SupportUsPage").then((module) => ({ default: module.SupportUsPage })),
  "SupportUsPage",
);
export const SupportPage = lazyRetry(
  () => import("@/domains/legal/SupportPage").then((module) => ({ default: module.SupportPage })),
  "SupportPage",
);
export const FeedbackPage = lazyRetry(
  () => import("@/domains/legal/FeedbackPage").then((module) => ({ default: module.FeedbackPage })),
  "FeedbackPage",
);
export const IntegrationsGuidePage = lazyRetry(
  () => import("@/domains/legal/IntegrationsGuidePage").then((module) => ({ default: module.IntegrationsGuidePage })),
  "IntegrationsGuidePage",
);
