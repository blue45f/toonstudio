import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { creatorText, type CreatorExperienceLevel, type CreatorRoleDefinition, type CreatorRoleId, type CreatorRoleLocale } from "@/shared/lib/creator-role-contract";
import type { CreatorAccountContext, CreatorCollaborationMode, CreatorRoleNotificationPreset, CreatorRoleUsageGoal, CreatorRoleWorkspacePreset, CreatorWorkspaceMode } from "@/shared/lib/creator-role-workspace-contract";
import type { creatorRoleExperience } from "@/shared/lib/creator-role-experience";
import { AiNextStepCopilotBar } from "../ai/AiNextStepCopilotBar";
import { CreatorOnboardingPreviewSettings } from "./CreatorOnboardingPreviewSettings";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { completionActionForGoals } from "./creator-onboarding-completion-action";
import { ACCOUNT_CONTEXT_COPY, EXPERIENCE_COPY, GOAL_LABELS, MODE_COPY, bi, localized, selectedRoleLabel } from "./creator-adaptive-onboarding-copy";

export function CreatorAdaptiveOnboardingPreviewStep({
  locale, accountContext, experienceLevel, collaborationMode, primaryDefinition, workspaceMode,
  experience, primaryRole, workspacePreset, onWorkspacePresetChange, notificationPreset,
  onNotificationPresetChange, notificationOverrides, completionAction, goals, onSelectNextStep,
}: {
  readonly locale: CreatorRoleLocale;
  readonly accountContext: CreatorAccountContext;
  readonly experienceLevel: CreatorExperienceLevel | null;
  readonly collaborationMode: CreatorCollaborationMode;
  readonly primaryDefinition: CreatorRoleDefinition | null;
  readonly workspaceMode: CreatorWorkspaceMode;
  readonly experience: ReturnType<typeof creatorRoleExperience>;
  readonly primaryRole: CreatorRoleId | null;
  readonly workspacePreset: CreatorRoleWorkspacePreset;
  readonly onWorkspacePresetChange: (preset: CreatorRoleWorkspacePreset) => void;
  readonly notificationPreset: CreatorRoleNotificationPreset;
  readonly onNotificationPresetChange: (preset: CreatorRoleNotificationPreset) => void;
  readonly notificationOverrides: Parameters<typeof CreatorOnboardingPreviewSettings>[0]["notificationOverrides"];
  readonly completionAction: ReturnType<typeof completionActionForGoals>;
  readonly goals: readonly CreatorRoleUsageGoal[];
  readonly onSelectNextStep: (route: string) => void;
}) {
  return (
            <section aria-labelledby="creator-preview-title">
              <h2 id="creator-preview-title" className="text-lg font-bold text-fg">
                {localized(locale, "내 작업 환경 미리보기", "Preview your workspace")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {localized(locale, "저장하면 이 구성을 기본값으로 사용해요. 프로젝트 역할이 있는 경우 프로젝트 역할이 우선해요.", "This becomes your default. A project-specific role takes priority inside that project.")}
              </p>
              <div className="mt-5 overflow-hidden rounded-3xl border border-accent/30 bg-panel">
                <div className="border-b border-line bg-accent-soft/40 p-5 sm:p-6">
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-full bg-card px-3 py-1 text-fg-2">{localized(locale, ACCOUNT_CONTEXT_COPY[accountContext].ko, ACCOUNT_CONTEXT_COPY[accountContext].en)}</span>
                    {experienceLevel ? <span className="rounded-full bg-card px-3 py-1 text-fg-2">{localized(locale, EXPERIENCE_COPY[experienceLevel].ko, EXPERIENCE_COPY[experienceLevel].en)}</span> : null}
                    <span className="rounded-full bg-card px-3 py-1 text-fg-2">
                      {collaborationMode === "solo"
                        ? localized(locale, "혼자 작업", "Solo")
                        : localized(locale, "팀 협업", "Team")}
                    </span>
                    {primaryDefinition ? <span className="rounded-full bg-accent px-3 py-1 text-on-accent">{creatorText(primaryDefinition.label, locale)}</span> : <span className="rounded-full bg-card px-3 py-1 text-fg-2">{localized(locale, "역할 아직 정하지 않음 · 전체 도구 사용", "Role not decided yet · all tools available")}</span>}
                    <span className="rounded-full bg-card px-3 py-1 text-fg-2">{bi((MODE_COPY[workspaceMode]).ko, (MODE_COPY[workspaceMode]).en)}</span>
                  </div>
                  <h3 className="mt-4 text-xl font-bold text-fg">
                    {primaryDefinition ? creatorText(primaryDefinition.workspaceTitle, locale) : localized(locale, "내 작업실", "My workspace")}
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-fg-2">
                    {primaryDefinition ? creatorText(primaryDefinition.workspaceSummary, locale) : localized(locale, "대표 역할을 선택하면 맞춤 작업실을 미리 볼 수 있어요.", "Choose a primary role to preview your workspace.")}
                  </p>
                </div>
                <div className={cn("grid gap-3 p-4 sm:p-5", workspaceMode === "production" ? "lg:grid-cols-[0.8fr_1.2fr]" : "lg:grid-cols-[1fr_1.4fr]")}>
                  <div className="rounded-2xl border border-accent/30 bg-accent-soft/30 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-accent">{translateCurrentStaticSourceText("shared.components.CreatorAdaptiveOnboardingGate", "en", "PRIMARY ACTION")}</p>
                    <p className="mt-2 text-sm font-bold text-fg">{localized(locale, experience.primaryAction.labelKo, experience.primaryAction.labelEn)}</p>
                    {workspaceMode !== "production" ? <p className="mt-1 text-xs leading-5 text-fg-2">{localized(locale, experience.primaryAction.descriptionKo, experience.primaryAction.descriptionEn)}</p> : null}
                  </div>
                  <div className={cn("grid gap-2", workspaceMode === "production" ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
                    {experience.navigation.slice(0, workspaceMode === "production" ? 6 : 4).map((item) => (
                      <div key={item.id} className="rounded-xl border border-line bg-card p-3">
                        <p className="text-xs font-bold text-fg">{localized(locale, item.labelKo, item.labelEn)}</p>
                        {workspaceMode === "guided" ? <p className="mt-1 text-xs leading-5 text-fg-3">{localized(locale, item.descriptionKo, item.descriptionEn)}</p> : null}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <CreatorOnboardingPreviewSettings
                locale={locale}
                primaryRole={primaryRole}
                actions={primaryDefinition?.actions ?? []}
                workspacePreset={workspacePreset}
                onWorkspacePresetChange={(preset) => {
                  onWorkspacePresetChange(preset);
                }}
                notificationPreset={notificationPreset}
                onNotificationPresetChange={onNotificationPresetChange}
                notificationOverrides={notificationOverrides}
              />
              <p className="mt-3 text-xs leading-5 text-fg-3">
                {localized(locale, "전체 도구는 항상 ‘모든 도구’와 검색에서 접근할 수 있어요. 개인화는 기능을 숨기거나 권한을 변경하지 않아요.", "All tools remain available through All Tools and search. Personalization never removes capabilities or changes permissions.")}
              </p>
              <p className="mt-3 rounded-xl border border-accent/30 bg-accent-soft/40 px-3 py-2 text-xs font-bold leading-5 text-fg">
                {localized(locale, resolveJosa`완료하면 바로 “${completionAction.labelKo}”(으)로 이동해요.`, `When you finish, you will go straight to “${completionAction.labelEn}”.`)}
              </p>
              <AiNextStepCopilotBar
                className="mt-3"
                creatorRole={primaryRole}
                roleLabel={primaryRole ? selectedRoleLabel(primaryRole, locale) : null}
                goals={goals}
                goalLabels={goals.map((goal) => bi(GOAL_LABELS[goal].ko, GOAL_LABELS[goal].en))}
                experienceLevel={experienceLevel}
                collaborationMode={collaborationMode}
                accountContext={accountContext}
                onSelectStep={(step) => onSelectNextStep(step.recommendation.node.route)}
              />
            </section>
  );
}
