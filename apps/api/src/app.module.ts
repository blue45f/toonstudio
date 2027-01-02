import { Module } from "@nestjs/common";
import { OperationPolicyModule } from "./modules/operation-policy/operation-policy.module";

import { BackendCapabilitiesModule } from "./platform/adapters/backend-capabilities/backend-capabilities.module";
import { createFederatedDataPlaneDynamicModule } from "./platform/federated-data-plane/federated-data-plane.module";
import { DatabaseLifecycleModule } from "./runtime/database-lifecycle.module";
import { ApiHttpInfrastructureModule } from "./runtime/api-http-infrastructure.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AdminNestjsQualityModule } from "./modules/admin-nestjs-quality/admin-nestjs-quality.module";
import { AdminProductionChangesModule } from "./modules/admin-production-changes/admin-production-changes.module";
import { AdminWorkspaceModule } from "./modules/admin-workspace/admin-workspace.module";
import { AuthModule } from "./modules/auth/auth.module";
import { BusinessInquiryModule } from "./modules/business-inquiry/business-inquiry.module";
import { BusinessPlanModule } from "./modules/business-plan/business-plan.module";
import { FinalSubmissionModule } from "./modules/submission-review/final-submission.module";
import { CustomerSupportModule } from "./modules/customer-support/customer-support.module";
import { StudioVirtualSpaceDecorationModule } from "./modules/studio-virtual-space-decoration/studio-virtual-space-decoration.module";
import { StudioProjectLibraryModule } from "./modules/studio-project-library/studio-project-library.module";
import { StudioProjectPersistenceModule } from "./modules/studio-project-persistence/studio-project-persistence.module";
import { StudioBranchingModule } from "./modules/studio-branching/branching-graph.module";
import { StudioVirtualSpaceBookingModule } from "./modules/studio-virtual-space-booking/studio-virtual-space-booking.module";
import { StudioVirtualSpaceAccessModule } from "./modules/studio-virtual-space-access/studio-virtual-space-access.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CommunityModule } from "./modules/community/community.module";
import { CutsModule } from "./modules/cuts/cuts.module";
import { NewsletterModule } from "./modules/newsletter/newsletter.module";
import { DeveloperApiModule } from "./modules/developer-api/developer-api.module";
import { CommunityParticipationModule } from "./modules/community-participation/community-participation.module";
import { CommerceModule } from "./modules/commerce/commerce.module";
import { MarketplaceSettlementModule } from "./modules/marketplace-settlement/marketplace-settlement.module";
import { CorporateBillingModule } from "./modules/corporate-billing/corporate-billing.module";
import { CorporateQuotationModule } from "./modules/corporate-quotation/corporate-quotation.module";
import { TeamSubscriptionBillingModule } from "./modules/team-subscription-billing/team-subscription-billing.module";
import { EducationModule } from "./modules/education/education.module";
import { EducationLtiModule } from "./modules/education-lti/education-lti.module";
import { CreatorModule } from "./modules/creator/creator.module";
import { CreatorSupportModule } from "./modules/creator-support/creator-support.module";
import { CreatorMarketplaceModule } from "./modules/creator-marketplace/creator-marketplace.module";
import { CreatorEcosystemModule } from "./modules/creator-ecosystem/creator-ecosystem.module";
import { CreatorIntelligenceModule } from "./modules/creator-intelligence/creator-intelligence.module";
import { CreatorResourcesModule } from "./modules/creator-resources/creator-resources.module";
import { FeedbackModule } from "./modules/feedback/feedback.module";
import { FortuneModule } from "./modules/fortune/fortune.module";
import { HealthModule } from "./modules/health/health.module";
import { IncidentAlertsModule } from "./modules/incident-alerts/incident-alerts.module";
import { StudioChunkedUploadModule } from "./modules/studio-chunked-upload/studio-chunked-upload.module";
import { StudioTeamTrashModule } from "./modules/studio-team-trash/studio-team-trash.module";
import { IntegrationPlatformModule } from "./modules/integration-platform/integration-platform.module";
import { IpGovernanceModule } from "./modules/ip-governance/ip-governance.module";
import { LegalModule } from "./modules/legal/legal.module";
import { LearningModule } from "./modules/learning/learning.module";
import { MeModule } from "./modules/me/me.module";
import { MembershipWalletModule } from "./modules/membership-wallet/membership-wallet.module";
import { MembershipOperationsModule } from "./modules/membership-operations/membership-operations.module";
import { MessagingModule } from "./modules/messaging/messaging.module";
import { OgModule } from "./modules/og/og.module";
import { OrganizationSsoModule } from "./modules/organization-sso/organization-sso.module";
import { PersonalCloudModule } from "./modules/personal-cloud/personal-cloud.module";
import { ProductionCollaborationModule } from "./modules/production-collaboration/production-collaboration.module";
import { CareerConfirmationModule } from "./modules/recruitment/career-confirmation.module";
import { SupporterPaymentModule } from "./modules/supporter-payment/supporter-payment.module";
import { StudioAiModule } from "./modules/studio-ai/studio-ai.module";
import { ResearchModule } from "./modules/research/research.module";
import { StudioMusicModule } from "./modules/studio-music/studio-music.module";
import { StudioProjectGraphModule } from "./modules/studio-project-graph/studio-project-graph.module";
import { StudioEcosystemModule } from "./modules/studio-ecosystem/studio-ecosystem.module";
import { createStudioRealtimeTicketDynamicModule } from "./modules/studio-realtime-ticket/studio-realtime-ticket.integration";
import { TrafficAnalyticsModule } from "./modules/traffic-analytics/traffic-analytics.module";
import { CreatorAnalyticsModule } from "./modules/creator-analytics/creator-analytics.module";

const federatedDataPlaneModule =
  createFederatedDataPlaneDynamicModule(process.env);

const studioRealtimeTicketModule =
  createStudioRealtimeTicketDynamicModule(process.env);

@Module({
  imports: [
    ApiHttpInfrastructureModule,
    DatabaseLifecycleModule,
    BackendCapabilitiesModule,
    federatedDataPlaneModule,
    AuthModule,
    CareerConfirmationModule,
    MeModule,
    MembershipWalletModule,
    MembershipOperationsModule,
    MessagingModule,
    OgModule,
    PersonalCloudModule,
    CommunityModule,
    CutsModule,
    NewsletterModule,
    DeveloperApiModule,
    CommunityParticipationModule,
    CommerceModule,
    MarketplaceSettlementModule,
    CorporateBillingModule,
    CorporateQuotationModule,
    TeamSubscriptionBillingModule,
    EducationModule,
    EducationLtiModule,
    CatalogModule,
    AdminModule,
    AdminNestjsQualityModule,
    AdminWorkspaceModule,
    AdminProductionChangesModule,
    OperationPolicyModule,
    TrafficAnalyticsModule,
    CreatorAnalyticsModule,
    FeedbackModule,
    BusinessInquiryModule,
    BusinessPlanModule,
    FinalSubmissionModule,
    CustomerSupportModule,
    StudioVirtualSpaceDecorationModule,
    StudioProjectLibraryModule,
    StudioProjectPersistenceModule,
    StudioBranchingModule,
    StudioVirtualSpaceBookingModule,
    StudioVirtualSpaceAccessModule,
    SupporterPaymentModule,
    CreatorMarketplaceModule,
    CreatorEcosystemModule,
    CreatorIntelligenceModule,
    CreatorModule,
    CreatorSupportModule,
    ProductionCollaborationModule,
    CreatorResourcesModule,
    OrganizationSsoModule,
    ...(studioRealtimeTicketModule
      ? [studioRealtimeTicketModule]
      : []),
    HealthModule,
    IncidentAlertsModule,
    StudioChunkedUploadModule,
    StudioTeamTrashModule,
    IntegrationPlatformModule,
    IpGovernanceModule,
    LegalModule,
    LearningModule,
    FortuneModule,
    StudioAiModule,
    ResearchModule,
    StudioMusicModule,
    StudioProjectGraphModule,
    StudioEcosystemModule,
  ],
})
export class AppModule {}

