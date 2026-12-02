import { lazyRetry } from "@/shared/lib/lazy-retry";

export const AboutPage = lazyRetry(
  () => import("@/domains/legal/AboutPage").then((m) => ({ default: m.AboutPage })),
  "AboutPage",
);
export const WebtoonWorkflowPage = lazyRetry(
  () => import("@/domains/legal/WebtoonWorkflowPage").then((m) => ({ default: m.WebtoonWorkflowPage })),
  "WebtoonWorkflowPage",
);
export const TechnologyPage = lazyRetry(
  () => import("@/domains/legal/TechnologyPage").then((m) => ({ default: m.TechnologyPage })),
  "TechnologyPage",
);
export const EngineeringStoryPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringStoryPage").then((m) => ({ default: m.EngineeringStoryPage })),
  "EngineeringStoryPage",
);
export const EngineeringPlaybookPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringPlaybookPage").then((m) => ({ default: m.EngineeringPlaybookPage })),
  "EngineeringPlaybookPage",
);
export const EngineeringGuidesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringGuidesPage").then((m) => ({ default: m.EngineeringGuidesPage })),
  "EngineeringGuidesPage",
);
export const EngineeringReferencesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringReferencesPage").then((m) => ({ default: m.EngineeringReferencesPage })),
  "EngineeringReferencesPage",
);
export const EngineeringFieldNotesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringFieldNotesPage").then((m) => ({ default: m.EngineeringFieldNotesPage })),
  "EngineeringFieldNotesPage",
);
export const EngineeringDeckPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringDeckPage").then((m) => ({ default: m.EngineeringDeckPage })),
  "EngineeringDeckPage",
);
export const EngineeringVideosPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringVideosPage").then((m) => ({ default: m.EngineeringVideosPage })),
  "EngineeringVideosPage",
);
export const EngineeringLicensesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringLicensesPage").then((m) => ({ default: m.EngineeringLicensesPage })),
  "EngineeringLicensesPage",
);
export const EngineeringGlossaryPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringGlossaryPage").then((m) => ({ default: m.EngineeringGlossaryPage })),
  "EngineeringGlossaryPage",
);
export const EngineeringAtlasPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringAtlasPage").then((m) => ({ default: m.EngineeringAtlasPage })),
  "EngineeringAtlasPage",
);
export const EngineeringArchitecturePage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringArchitecturePage").then((m) => ({ default: m.EngineeringArchitecturePage })),
  "EngineeringArchitecturePage",
);
export const EngineeringInfrastructureBlueprintPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringInfrastructureBlueprintPage").then((m) => ({ default: m.EngineeringInfrastructureBlueprintPage })),
  "EngineeringInfrastructureBlueprintPage",
);
export const ExclusiveCapabilitiesPage = lazyRetry(
  () => import("@/domains/showcase/public/ecosystem-benchmark-deck").then((m) => ({ default: m.ExclusiveCapabilitiesPage })),
  "ExclusiveCapabilitiesPage",
);
export const ThreeDToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/three-d-tools-benchmark").then((m) => ({ default: m.ThreeDToolsBenchmarkPage })),
  "ThreeDToolsBenchmarkPage",
);
export const AiToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((m) => ({ default: m.AiToolsBenchmarkPage })),
  "AiToolsBenchmarkPage",
);
export const CollabToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((m) => ({ default: m.CollabToolsBenchmarkPage })),
  "CollabToolsBenchmarkPage",
);
export const MarketToolsBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((m) => ({ default: m.MarketToolsBenchmarkPage })),
  "MarketToolsBenchmarkPage",
);
export const VirtualOfficeBenchmarkPage = lazyRetry(
  () => import("@/domains/showcase/public/domain-tools-benchmarks").then((m) => ({ default: m.VirtualOfficeBenchmarkPage })),
  "VirtualOfficeBenchmarkPage",
);
export const EngineeringLibrariesPage = lazyRetry(
  () => import("@/domains/legal/technology/EngineeringLibrariesPage").then((m) => ({ default: m.EngineeringLibrariesPage })),
  "EngineeringLibrariesPage",
);
export const DrawingToolComparisonPage = lazyRetry(
  () => import("@/domains/legal/technology/DrawingToolComparisonPage").then((m) => ({ default: m.DrawingToolComparisonPage })),
  "DrawingToolComparisonPage",
);
export const BenchmarkHubPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkHubPage").then((m) => ({ default: m.BenchmarkHubPage })),
  "BenchmarkHubPage",
);
export const BenchmarkBrushesPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((m) => ({ default: m.BenchmarkBrushesPage })),
  "BenchmarkBrushesPage",
);
export const BenchmarkFiltersPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((m) => ({ default: m.BenchmarkFiltersPage })),
  "BenchmarkFiltersPage",
);
export const BenchmarkCollabOfficePage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((m) => ({ default: m.BenchmarkCollabOfficePage })),
  "BenchmarkCollabOfficePage",
);
export const Benchmark3dStudioPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((m) => ({ default: m.Benchmark3dStudioPage })),
  "Benchmark3dStudioPage",
);
export const BenchmarkAiAssistPage = lazyRetry(
  () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage").then((m) => ({ default: m.BenchmarkAiAssistPage })),
  "BenchmarkAiAssistPage",
);
export const ProductPrinciplesPage = lazyRetry(
  () => import("@/domains/legal/ProductPrinciplesPage").then((m) => ({ default: m.ProductPrinciplesPage })),
  "ProductPrinciplesPage",
);
export const HelpCenterPage = lazyRetry(
  () => import("@/domains/legal/HelpCenterPage").then((m) => ({ default: m.HelpCenterPage })),
  "HelpCenterPage",
);
export const ServiceStatusPage = lazyRetry(
  () => import("@/domains/legal/ServiceStatusPage").then((m) => ({ default: m.ServiceStatusPage })),
  "ServiceStatusPage",
);
export const AccessibilityPage = lazyRetry(
  () => import("@/domains/legal/AccessibilityPage").then((m) => ({ default: m.AccessibilityPage })),
  "AccessibilityPage",
);
export const CrawlerPolicyPage = lazyRetry(
  () => import("@/domains/legal/CrawlerPolicyPage").then((m) => ({ default: m.CrawlerPolicyPage })),
  "CrawlerPolicyPage",
);
export const DataSourcesPage = lazyRetry(
  () => import("@/domains/creator-resources/SourcesPage").then((m) => ({ default: m.SourcesPage })),
  "DataSourcesPage",
);
export const DesignSystemPage = lazyRetry(
  () => import("@/domains/legal/DesignSystemPage").then((m) => ({ default: m.DesignSystemPage })),
  "DesignSystemPage",
);
export const SitemapPage = lazyRetry(
  () => import("@/domains/legal/SitemapPage").then((m) => ({ default: m.SitemapPage })),
  "SitemapPage",
);
export const SitemapSectionPage = lazyRetry(
  () => import("@/domains/legal/SitemapPage").then((m) => ({ default: m.SitemapSectionPage })),
  "SitemapSectionPage",
);
export const SitemapDirectoryPage = lazyRetry(
  () => import("@/domains/legal/SitemapDirectoryPage").then((m) => ({ default: m.SitemapDirectoryPage })),
  "SitemapDirectoryPage",
);
export const CopyrightPage = lazyRetry(
  () => import("@/domains/legal/CopyrightPage").then((m) => ({ default: m.CopyrightPage })),
  "CopyrightPage",
);
export const TermsPage = lazyRetry(
  () => import("@/domains/legal/PolicyPage").then((m) => ({ default: m.TermsPage })),
  "TermsPage",
);
export const PrivacyPage = lazyRetry(
  () => import("@/domains/legal/PolicyPage").then((m) => ({ default: m.PrivacyPage })),
  "PrivacyPage",
);
export const ContactPage = lazyRetry(
  () => import("@/domains/legal/ContactPage").then((m) => ({ default: m.ContactPage })),
  "ContactPage",
);
export const BusinessPage = lazyRetry(
  () => import("@/domains/legal/BusinessPage").then((m) => ({ default: m.BusinessPage })),
  "BusinessPage",
);
export const CreatorSupportPage = lazyRetry(
  () => import("@/domains/legal/CreatorSupportPage").then((m) => ({ default: m.CreatorSupportPage })),
  "CreatorSupportPage",
);
export const SupportUsPage = lazyRetry(
  () => import("@/domains/legal/SupportUsPage").then((m) => ({ default: m.SupportUsPage })),
  "SupportUsPage",
);
export const SupportPage = lazyRetry(
  () => import("@/domains/legal/SupportPage").then((m) => ({ default: m.SupportPage })),
  "SupportPage",
);
export const FeedbackPage = lazyRetry(
  () => import("@/domains/legal/FeedbackPage").then((m) => ({ default: m.FeedbackPage })),
  "FeedbackPage",
);
export const IntegrationsGuidePage = lazyRetry(
  () => import("@/domains/legal/IntegrationsGuidePage").then((m) => ({ default: m.IntegrationsGuidePage })),
  "IntegrationsGuidePage",
);
