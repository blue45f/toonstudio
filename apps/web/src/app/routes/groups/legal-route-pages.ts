import type { ComponentType } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const page = <K extends string, M extends Record<K, ComponentType>>(
  load: () => Promise<M>,
  key: K,
  name: string = key,
) => lazyRetry(() => load().then((m) => ({ default: m[key] })), name);
const loadPeer = () => import("@/domains/showcase/public/domain-tools-benchmarks");
const loadDetail = () => import("@/domains/legal/technology/benchmarks/BenchmarkDetailPage");
const loadSitemap = () => import("@/domains/legal/SitemapPage");
const loadPolicy = () => import("@/domains/legal/PolicyPage");

export const AboutPage = page(() => import("@/domains/legal/AboutPage"), "AboutPage");
export const WebtoonWorkflowPage = page(() => import("@/domains/legal/WebtoonWorkflowPage"), "WebtoonWorkflowPage");
export const TechnologyPage = page(() => import("@/domains/legal/TechnologyPage"), "TechnologyPage");
export const EngineeringStoryPage = page(() => import("@/domains/legal/technology/EngineeringStoryPage"), "EngineeringStoryPage");
export const EngineeringPlaybookPage = page(() => import("@/domains/legal/technology/EngineeringPlaybookPage"), "EngineeringPlaybookPage");
export const EngineeringGuidesPage = page(() => import("@/domains/legal/technology/EngineeringGuidesPage"), "EngineeringGuidesPage");
export const EngineeringReferencesPage = page(() => import("@/domains/legal/technology/EngineeringReferencesPage"), "EngineeringReferencesPage");
export const EngineeringFieldNotesPage = page(() => import("@/domains/legal/technology/EngineeringFieldNotesPage"), "EngineeringFieldNotesPage");
export const EngineeringDeckPage = page(() => import("@/domains/legal/technology/EngineeringDeckPage"), "EngineeringDeckPage");
export const TechPresentationDeckPage = page(() => import("@/domains/legal/technology/TechPresentationDeckPage"), "TechPresentationDeckPage");
export const EngineeringVideosPage = page(() => import("@/domains/legal/technology/EngineeringVideosPage"), "EngineeringVideosPage");
export const EngineeringLicensesPage = page(() => import("@/domains/legal/technology/EngineeringLicensesPage"), "EngineeringLicensesPage");
export const EngineeringGlossaryPage = page(() => import("@/domains/legal/technology/EngineeringGlossaryPage"), "EngineeringGlossaryPage");
export const EngineeringAtlasPage = page(() => import("@/domains/legal/technology/EngineeringAtlasPage"), "EngineeringAtlasPage");
export const EngineeringArchitecturePage = page(() => import("@/domains/legal/technology/EngineeringArchitecturePage"), "EngineeringArchitecturePage");
export const EngineeringInfrastructureBlueprintPage = page(() => import("@/domains/legal/technology/EngineeringInfrastructureBlueprintPage"), "EngineeringInfrastructureBlueprintPage");
export const ExclusiveCapabilitiesPage = page(() => import("@/domains/showcase/public/ecosystem-benchmark-deck"), "ExclusiveCapabilitiesPage");
export const ThreeDToolsBenchmarkPage = page(() => import("@/domains/showcase/public/three-d-tools-benchmark"), "ThreeDToolsBenchmarkPage");
export const AiToolsBenchmarkPage = page(loadPeer, "AiToolsBenchmarkPage");
export const AutomationToolsBenchmarkPage = page(loadPeer, "AutomationToolsBenchmarkPage");
export const CollabToolsBenchmarkPage = page(loadPeer, "CollabToolsBenchmarkPage");
export const LetteringToolsBenchmarkPage = page(loadPeer, "LetteringToolsBenchmarkPage");
export const MarketToolsBenchmarkPage = page(loadPeer, "MarketToolsBenchmarkPage");
export const MonetizationToolsBenchmarkPage = page(loadPeer, "MonetizationToolsBenchmarkPage");
export const PublishToolsBenchmarkPage = page(loadPeer, "PublishToolsBenchmarkPage");
export const RuntimeToolsBenchmarkPage = page(loadPeer, "RuntimeToolsBenchmarkPage");
export const StoryToolsBenchmarkPage = page(loadPeer, "StoryToolsBenchmarkPage");
export const VirtualOfficeBenchmarkPage = page(loadPeer, "VirtualOfficeBenchmarkPage");
export const EngineeringLibrariesPage = page(() => import("@/domains/legal/technology/EngineeringLibrariesPage"), "EngineeringLibrariesPage");
export const DrawingToolComparisonPage = page(() => import("@/domains/legal/technology/DrawingToolComparisonPage"), "DrawingToolComparisonPage");
export const BenchmarkHubPage = page(() => import("@/domains/legal/technology/benchmarks/BenchmarkHubPage"), "BenchmarkHubPage");
export const BenchmarkBrushesPage = page(loadDetail, "BenchmarkBrushesPage");
export const BenchmarkFiltersPage = page(loadDetail, "BenchmarkFiltersPage");
export const BenchmarkCollabOfficePage = page(loadDetail, "BenchmarkCollabOfficePage");
export const Benchmark3dStudioPage = page(loadDetail, "Benchmark3dStudioPage");
export const BenchmarkAiAssistPage = page(loadDetail, "BenchmarkAiAssistPage");
export const ProductPrinciplesPage = page(() => import("@/domains/legal/ProductPrinciplesPage"), "ProductPrinciplesPage");
export const HelpCenterPage = page(() => import("@/domains/legal/HelpCenterPage"), "HelpCenterPage");
export const ServiceStatusPage = page(() => import("@/domains/legal/ServiceStatusPage"), "ServiceStatusPage");
export const AccessibilityPage = page(() => import("@/domains/legal/AccessibilityPage"), "AccessibilityPage");
export const CrawlerPolicyPage = page(() => import("@/domains/legal/CrawlerPolicyPage"), "CrawlerPolicyPage");
export const DataSourcesPage = page(() => import("@/domains/creator-resources/SourcesPage"), "SourcesPage", "DataSourcesPage");
export const DesignSystemPage = page(() => import("@/domains/legal/DesignSystemPage"), "DesignSystemPage");
export const SitemapPage = page(loadSitemap, "SitemapPage");
export const SitemapSectionPage = page(loadSitemap, "SitemapSectionPage");
export const SitemapDirectoryPage = page(() => import("@/domains/legal/SitemapDirectoryPage"), "SitemapDirectoryPage");
export const CopyrightPage = page(() => import("@/domains/legal/CopyrightPage"), "CopyrightPage");
export const TermsPage = page(loadPolicy, "TermsPage");
export const PrivacyPage = page(loadPolicy, "PrivacyPage");
export const ContactPage = page(() => import("@/domains/legal/ContactPage"), "ContactPage");
export const BusinessPage = page(() => import("@/domains/legal/BusinessPage"), "BusinessPage");
export const CreatorSupportPage = page(() => import("@/domains/legal/CreatorSupportPage"), "CreatorSupportPage");
export const SupportUsPage = page(() => import("@/domains/legal/SupportUsPage"), "SupportUsPage");
export const SupportPage = page(() => import("@/domains/legal/SupportPage"), "SupportPage");
export const FeedbackPage = page(() => import("@/domains/legal/FeedbackPage"), "FeedbackPage");
export const IntegrationsGuidePage = page(() => import("@/domains/legal/IntegrationsGuidePage"), "IntegrationsGuidePage");
