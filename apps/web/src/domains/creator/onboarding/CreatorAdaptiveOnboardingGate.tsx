import * as Dialog from "@radix-ui/react-dialog";
import { useLocation, useNavigate } from "react-router-dom";
import { getActiveI18nLocale, translateBilingualValueForActiveLocale, translateCurrentStaticSourceText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowLeft, ArrowRight, Check, LayoutDashboard, Loader2, Compass, UserRound, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { getMyProfile, updateMyProfile, type MeProfile } from "@/platform/me-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { AiNextStepCopilotBar } from "../ai/AiNextStepCopilotBar";
import {
  CREATOR_EXPERIENCE_LEVELS,
  CREATOR_ROLE_DEFINITIONS,
  CREATOR_ROLE_MAX_SECONDARY,
  creatorRoleDefinition,
  creatorRoleSelection,
  creatorText,
  normalizeCreatorRoleProfile,
  withCreatorRoleOnboarding,
  type CreatorExperienceLevel,
  type CreatorRoleId,
  type CreatorRoleLocale,
} from "@/shared/lib/creator-role-contract";
import { creatorRoleExperience } from "@/shared/lib/creator-role-experience";
import {
  CREATOR_ACCOUNT_CONTEXTS,
  CREATOR_ROLE_USAGE_GOALS,
  GLOBAL_CREATOR_ROLE_WORKSPACE_KEY,
  creatorAccountContextFromLegacyStage,
  creatorDetailedRoleLens,
  creatorExperienceLevelFromLegacyStage,
  creatorRoleStudioWorkspace,
  normalizeCreatorRoleWorkspacePreference,
  recommendCreatorWorkspaceMode,
  type CreatorAccountContext,
  type CreatorCollaborationMode,
  type CreatorRoleNotificationPreset,
  type CreatorRoleUsageGoal,
  type CreatorRoleWorkspacePreset,
  type CreatorWorkspaceMode,
} from "@/shared/lib/creator-role-workspace-contract";
import {
  acknowledgeCreatorOnboarding,
  hasAcknowledgedCreatorOnboarding,
  isCreatorOnboardingEntry,
  needsCreatorAdaptiveOnboarding,
  subscribeCreatorOnboardingAcknowledgement,
} from "@/shared/lib/creator-adaptive-onboarding-policy";
import { useCreatorRoleWorkspace } from "@/shared/lib/use-creator-role-workspace";

import { CreatorOnboardingPreviewSettings } from "./CreatorOnboardingPreviewSettings";

import { cn } from "@/shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CreatorAdaptiveOnboardingGate", ko, en);

const GOAL_LABELS: Readonly<Record<CreatorRoleUsageGoal, { ko: string; en: string }>> = {
  learning: { ko: "웹툰 제작 배우기", en: "Learn webtoon production" },
  "first-project": { ko: "첫 작품 만들기", en: "Create my first project" },
  "personal-project": { ko: "개인 작품 제작", en: "Personal project" },
  serialization: { ko: "연재 작품 제작", en: "Serialized production" },
  "drawing-practice": { ko: "그림·작화 연습", en: "Drawing practice" },
  "story-writing": { ko: "스토리·대본 집필", en: "Story writing" },
  "character-building": { ko: "캐릭터 제작", en: "Character creation" },
  "team-production": { ko: "팀 협업", en: "Team production" },
  portfolio: { ko: "포트폴리오 제작", en: "Portfolio" },
  "studio-management": { ko: "제작팀 관리", en: "Studio management" },
  education: { ko: "학생 교육·수업", en: "Teaching & education" },
  outsourcing: { ko: "외주 작업", en: "Freelance work" },
};

const ACCOUNT_CONTEXT_COPY: Readonly<Record<CreatorAccountContext, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  individual: {
    ko: "개인 창작",
    en: "Individual",
    descriptionKo: "혼자 만들거나 개인 프로젝트 중심으로 작업해요.",
    descriptionEn: "Create solo or focus on personal projects.",
  },
  education: {
    ko: "교육",
    en: "Education",
    descriptionKo: "학생, 수강생, 강사처럼 배우고 가르치는 흐름에서 써요.",
    descriptionEn: "Use learning and teaching workflows for students or educators.",
  },
  studio: {
    ko: "팀 · 스튜디오",
    en: "Team · Studio",
    descriptionKo: "여러 역할이 함께 만들고 일정, 검수, 인계를 관리해요.",
    descriptionEn: "Coordinate roles, schedules, reviews and handoffs across a team.",
  },
};

const EXPERIENCE_COPY: Readonly<Record<CreatorExperienceLevel, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  beginner: {
    ko: "처음 · 입문",
    en: "Beginner",
    descriptionKo: "제작 흐름과 도구 안내가 도움이 돼요.",
    descriptionEn: "More guidance around workflow and tools is useful.",
  },
  experienced: {
    ko: "경험 있음",
    en: "Experienced",
    descriptionKo: "기본 제작 흐름을 알고 직접 선택하며 작업해요.",
    descriptionEn: "You know the core workflow and prefer choosing tools directly.",
  },
  professional: {
    ko: "현업 · 전문",
    en: "Professional",
    descriptionKo: "연재, 외주, 납품처럼 빠른 작업 동선이 중요해요.",
    descriptionEn: "Fast paths matter for serialization, client work and delivery.",
  },
};

const MODE_COPY: Readonly<Record<CreatorWorkspaceMode, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  guided: {
    ko: "안내 중심",
    en: "Guided",
    descriptionKo: "큰 동선과 설명, 학습 도움을 더 많이 보여줘요.",
    descriptionEn: "Shows clearer actions, explanations and learning help.",
  },
  creator: {
    ko: "창작 중심",
    en: "Creator",
    descriptionKo: "창작 도구와 안내의 균형을 맞춘 기본 작업 환경이에요.",
    descriptionEn: "Balances creation tools with lightweight guidance.",
  },
  production: {
    ko: "제작 중심",
    en: "Production",
    descriptionKo: "현업 제작에 맞춰 한 화면에 정보를 더 보여 주고 작업 동선을 줄여요.",
    descriptionEn: "Increases information density and fast production paths.",
  },
};

// 단계 축소(first-run F2.2 잔여): 목적과 작업 방식은 둘 다 가벼운 선택이라 한 화면으로 합쳤다.
// 남은 선택은 전부 완료 후 설정에서 바꿀 수 있다.
const STEP_LABELS = [
  { ko: "환경 · 경험", en: "Context" },
  { ko: "역할", en: "Roles" },
  { ko: "목적 · 작업 방식", en: "Goals & collaboration" },
  { ko: "화면", en: "Workspace" },
  { ko: "미리보기", en: "Preview" },
] as const;

/** 완료 직후의 단일 다음 행동(first-run F2.2 잔여·F2.3 판정: 전 목적 완료 지점에 다음 행동 1개).
 * 우선순위가 높은 목적 하나만 도착지를 정하고, 목적이 없으면 "새 작품 만들기"가 기본 CTA다. */
function completionActionForGoals(
  goals: readonly CreatorRoleUsageGoal[],
): { href: string; labelKo: string; labelEn: string } {
  if (goals.includes("learning") || goals.includes("education")) {
    return { href: "/learn", labelKo: "웹툰 제작 배우러 가기", labelEn: "Start learning webtoon production" };
  }
  if (goals.includes("story-writing")) {
    return { href: "/story-lab", labelKo: "스토리 쓰러 가기", labelEn: "Start writing your story" };
  }
  if (goals.includes("team-production") || goals.includes("studio-management") || goals.includes("outsourcing")) {
    return { href: "/production", labelKo: "연재 관리 보러 가기", labelEn: "Open series management" };
  }
  return { href: "/create", labelKo: "작품 시작하기", labelEn: "Start a work" };
}

function localized(_locale: CreatorRoleLocale, ko: string, en: string): string {
  return bi(ko, en);
}

function selectedRoleLabel(role: CreatorRoleId, locale: CreatorRoleLocale): string {
  const definition = creatorRoleDefinition(role);
  return definition ? creatorText(definition.shortLabel, locale) : role;
}

function toggleDistinct<T>(values: readonly T[], value: T, maximum: number): T[] {
  if (values.includes(value)) return values.filter((entry) => entry !== value);
  if (values.length >= maximum) return [...values];
  return [...values, value];
}

export function CreatorAdaptiveOnboardingGate({ enabled = true }: { readonly enabled?: boolean }) {
  const { pathname, search } = useLocation();
  const { data, status } = useSession();
  const userId = status === "authenticated" ? data.user.id : null;
  const acknowledged = useSyncExternalStore(
    subscribeCreatorOnboardingAcknowledgement,
    () => hasAcknowledgedCreatorOnboarding(userId),
    () => false,
  );
  // Editor, public and disabled routes must not even load personalization data.
  if (!enabled || !userId || acknowledged || !isCreatorOnboardingEntry(pathname, search)) return null;
  return <CreatorAdaptiveOnboardingDialog key={userId} userId={userId} />;
}

function CreatorAdaptiveOnboardingDialog({ userId }: { readonly userId: string }) {
  useBilingualI18nRevision();
  const { status } = useSession();
  const locale: CreatorRoleLocale = getActiveI18nLocale();
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(false);
  const savingRef = useRef(false);
  const navigate = useNavigate();
  const [opened, setOpened] = useState(false);
  const [profile, setProfile] = useState<MeProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState(0);
  const [accountContext, setAccountContext] = useState<CreatorAccountContext>("individual");
  const [experienceLevel, setExperienceLevel] = useState<CreatorExperienceLevel | null>(null);
  const [roles, setRoles] = useState<readonly CreatorRoleId[]>([]);
  // 초보 기본값(first-run F2.3): "처음 · 입문"을 고르면 역할은 "아직 정하지 않음"이 기본이라
  // 직무 용어를 몰라도 이 단계를 건너뛰고 역할 없이 완료할 수 있다.
  const [rolesUndecided, setRolesUndecided] = useState(false);
  const [primaryRole, setPrimaryRole] = useState<CreatorRoleId | null>(null);
  const [goals, setGoals] = useState<readonly CreatorRoleUsageGoal[]>([]);
  const [collaborationMode, setCollaborationMode] =
    useState<CreatorCollaborationMode>("solo");
  const [workspaceMode, setWorkspaceMode] = useState<CreatorWorkspaceMode>("creator");
  const [modeTouched, setModeTouched] = useState(false);
  const [notificationPreset, setNotificationPreset] =
    useState<CreatorRoleNotificationPreset>("balanced");
  const [workspacePreset, setWorkspacePreset] =
    useState<CreatorRoleWorkspacePreset>("quick-sketch");
  const [workspacePresetTouched, setWorkspacePresetTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const workspace = useCreatorRoleWorkspace(
    GLOBAL_CREATOR_ROLE_WORKSPACE_KEY,
    profile?.creatorRoleProfile,
    status === "authenticated",
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    let alive = true;
    const controller = new AbortController();
    setProfileLoading(true);
    setProfileError(null);
    getMyProfile(controller.signal)
      .then((next) => {
        if (alive && next.id === userId) setProfile(next);
      })
      .catch((cause: unknown) => {
        if (!alive || controller.signal.aborted) return;
        console.error(cause);
        setProfileError(localized(locale,
          "개인화 설정을 불러오지 못했어요. 연결을 확인한 뒤 화면을 다시 열어 주세요. 고른 내용은 이 화면에 남아 있어요.",
          "Could not load personalization settings. Check your connection and reopen this screen. Your choices stay on this screen."));
      })
      .finally(() => {
        if (alive) setProfileLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [locale, status, userId]);

  useEffect(() => {
    if (!profile || initializedFor === profile.id) return;
    if (workspace.status === "idle" || workspace.status === "loading") return;
    const selected = creatorRoleSelection(profile.creatorRoleProfile);
    const legacyStage = profile.creatorRoleProfile.creatorStage;
    const completed = workspace.snapshot.document.onboardingComplete;
    setAccountContext(
      completed
        ? workspace.snapshot.document.accountContext
        : creatorAccountContextFromLegacyStage(legacyStage),
    );
    setExperienceLevel(
      profile.creatorRoleProfile.experienceLevel
      ?? creatorExperienceLevelFromLegacyStage(legacyStage),
    );
    setRoles(selected);
    setRolesUndecided(
      (profile.creatorRoleProfile.experienceLevel
        ?? creatorExperienceLevelFromLegacyStage(legacyStage)) === "beginner"
      && selected.length === 0,
    );
    setPrimaryRole(profile.creatorRoleProfile.primaryRole ?? selected[0] ?? null);
    setGoals(workspace.snapshot.document.usageGoals);
    setCollaborationMode(workspace.snapshot.document.collaborationMode);
    setWorkspaceMode(workspace.snapshot.document.workspaceMode);
    setModeTouched(completed);
    setNotificationPreset(workspace.snapshot.document.notificationPreset);
    setWorkspacePreset(
      workspace.snapshot.document.workspacePreset
      ?? creatorRoleStudioWorkspace(profile.creatorRoleProfile.primaryRole ?? selected[0] ?? null),
    );
    setWorkspacePresetTouched(completed);
    setInitializedFor(profile.id);
  }, [initializedFor, profile, workspace.snapshot.document, workspace.status]);

  const needsOnboarding = Boolean(
    profile
    && profile.id === userId
    && initializedFor === profile.id
    && needsCreatorAdaptiveOnboarding(profile.creatorRoleProfile, workspace.snapshot.document)
  );

  useEffect(() => {
    if (opened || dismissed || profileLoading || !needsOnboarding || workspace.status !== "ready") return;
    // Never fight an already-open editor, confirmation or authentication dialog.
    if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
    setOpened(true);
  }, [dismissed, needsOnboarding, opened, profileLoading, workspace.status]);

  // Keep the transaction visible through optimistic writes and save failures.
  const visible = status === "authenticated" && opened && !dismissed;
  const dismiss = () => {
    if (savingRef.current) return;
    setDismissed(true);
    acknowledgeCreatorOnboarding(userId);
  };

  const primaryDefinition = creatorRoleDefinition(primaryRole);
  const experience = useMemo(
    () => creatorRoleExperience(primaryRole),
    [primaryRole],
  );
  const recommendedWorkspaceMode = useMemo(
    () => recommendCreatorWorkspaceMode({ accountContext, experienceLevel, usageGoals: goals }),
    [accountContext, experienceLevel, goals],
  );

  useEffect(() => {
    if (!visible || modeTouched) return;
    setWorkspaceMode(recommendedWorkspaceMode);
  }, [modeTouched, recommendedWorkspaceMode, visible]);

  // 미리보기에서 직접 바꾸기 전까지는 대표 역할의 기본 작업공간을 따라간다.
  useEffect(() => {
    if (!visible || workspacePresetTouched || !primaryRole) return;
    setWorkspacePreset(creatorRoleStudioWorkspace(primaryRole));
  }, [primaryRole, visible, workspacePresetTouched]);

  // The Next button can become disabled after changing steps. Move focus to
  // the dialog before tabbing resumes instead of retaining a disabled target.
  useEffect(() => {
    if (visible) dialogRef.current?.focus({ preventScroll: true });
  }, [step, visible]);

  const canContinue = step === 0
    ? experienceLevel !== null
    : step === 1
      ? rolesUndecided || (roles.length > 0 && primaryRole !== null)
      : true;

  const completionAction = useMemo(
    () => completionActionForGoals(goals),
    [goals],
  );

  const toggleRole = (role: CreatorRoleId) => {
    // 역할을 하나라도 고르면 "아직 정하지 않음" 기본값은 해제된다.
    setRolesUndecided(false);
    const next = toggleDistinct(roles, role, CREATOR_ROLE_MAX_SECONDARY + 1);
    setRoles(next);
    if (!next.includes(primaryRole as CreatorRoleId)) setPrimaryRole(next[0] ?? null);
    else if (!primaryRole && next.length > 0) setPrimaryRole(next[0]!);
  };

  const complete = async () => {
    if (!profile || !experienceLevel || savingRef.current) return;
    // 역할 미지정(초보 기본값)으로 완료할 때는 대표 역할을 지어내지 않고 null로 저장한다.
    // 계약상 primaryRole/activeRole null + secondaryRoles [] 조합은 유효하다(쓰기 경계 파서도 허용).
    const effectivePrimaryRole = rolesUndecided ? null : primaryRole;
    if (!rolesUndecided && (!effectivePrimaryRole || roles.length === 0)) return;
    savingRef.current = true;
    setSaving(true);
    setProfileError(null);
    try {
      const roleProfile = withCreatorRoleOnboarding(normalizeCreatorRoleProfile({
        ...profile.creatorRoleProfile,
        experienceLevel,
        primaryRole: effectivePrimaryRole,
        secondaryRoles: effectivePrimaryRole
          ? roles.filter((role) => role !== effectivePrimaryRole)
          : [],
        activeRole: effectivePrimaryRole,
      }), { status: "completed", step: 4, completedAt: new Date().toISOString() });
      const updated = await updateMyProfile({ creatorRoleProfile: roleProfile });
      // A navigation or account switch must not continue this account's save.
      if (!mountedRef.current) return;
      setProfile(updated);
      const saved = await workspace.save(normalizeCreatorRoleWorkspacePreference({
        ...workspace.snapshot.document,
        activeRole: effectivePrimaryRole,
        detailedLens: effectivePrimaryRole ? creatorDetailedRoleLens(effectivePrimaryRole) : null,
        workspacePreset,
        notificationPreset,
        usageGoals: goals,
        accountContext,
        collaborationMode,
        workspaceMode,
        onboardingComplete: true,
      }));
      if (!mountedRef.current) return;
      if (saved.status !== "ready" || !saved.snapshot.document.onboardingComplete) {
        throw new Error(saved.error ?? localized(locale,
          "작업 환경을 저장하지 못했어요.", "Could not save your workspace."));
      }
      setDismissed(true);
      acknowledgeCreatorOnboarding(userId);
      // 전 목적 공통: 빈 라이브러리에 떨어뜨리지 않고 완료 지점의 단일 다음 행동으로 바로 보낸다.
      navigate(completionAction.href);
    } catch (cause) {
      if (!mountedRef.current) return;
      console.error(cause);
      setProfileError(localized(locale,
        "작업 환경을 저장하지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요. 고른 내용은 이 화면에 남아 있어요.",
        "Could not save your workspace. Check your connection and try again. Your choices stay on this screen."));
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  if (!visible) return null;

  return (
    <Dialog.Root open={visible} onOpenChange={(open) => { if (!open) dismiss(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[220] flex items-center justify-center bg-scrim/65 p-3 sm:p-6">
      <Dialog.Content
        ref={dialogRef}
        aria-busy={saving || undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          dialogRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = returnFocusRef.current;
          if (target?.isConnected && !target.closest('[inert], [hidden], [aria-hidden="true"]')
            && !document.querySelector('[aria-modal="true"], dialog[open]')) target.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => { if (savingRef.current) event.preventDefault(); }}
        onPointerDownOutside={(event) => event.preventDefault()}
        className="flex max-h-[min(92dvh,900px)] w-full max-w-5xl flex-col overflow-hidden rounded-[2rem] border border-line bg-card shadow-2xl outline-none"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-accent">
              <Compass size={15} aria-hidden="true" />
              <p className="text-xs font-bold uppercase tracking-[0.16em]">{translateCurrentStaticSourceText("shared.components.CreatorAdaptiveOnboardingGate", "en", "ADAPTIVE WORKSPACE")}</p>
            </div>
            <Dialog.Title asChild><h1 className="mt-1 text-xl font-bold tracking-tight text-fg sm:text-2xl">
              {localized(locale, "나에게 맞는 작업 환경 만들기", "Build a workspace around how you create")}
            </h1></Dialog.Title>
            <Dialog.Description asChild><p className="mt-1 text-xs leading-5 text-fg-2 sm:text-sm">
              {localized(locale, "기능은 그대로 두고 홈, 메뉴, 도움말의 순서만 바꿔요. 설정에서 언제든 다시 바꿀 수 있어요.", "We never remove tools—only tune home, menu and guidance priority. You can change everything later.")}
            </p></Dialog.Description>
          </div>
          <button
            type="button"
            disabled={saving}
            aria-label={localized(locale, "나중에 설정", "Set up later")}
            onClick={dismiss}
            className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="shrink-0 px-5 pt-4 sm:px-7">
          <ol className="grid grid-cols-5 gap-1.5" aria-label={localized(locale, "설정 진행 단계", "Setup progress")}>
            {STEP_LABELS.map((label, index) => (
              <li key={label.en} className="min-w-0" aria-current={index === step ? "step" : undefined}>
                <div className={cn(
                  "h-1.5 rounded-full",
                  index <= step ? "bg-accent" : "bg-raised",
                )} />
                <p className={cn(
                  "mt-1 truncate text-center text-xs font-bold",
                  index === step ? "text-accent" : "text-fg-2",
                )}>
                  {localized(locale, label.ko, label.en)}
                </p>
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
          {step === 0 ? (
            <section aria-labelledby="creator-context-title">
              <h2 id="creator-context-title" className="text-lg font-bold text-fg">
                {localized(locale, "어떤 환경에서 창작하나요?", "What kind of environment do you create in?")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {localized(locale, "계정 환경과 제작 경험을 분리해 설정해요. 어떤 선택도 도구 접근 권한을 줄이지 않아요.", "Set account context and creation experience separately. No choice removes tool access.")}
              </p>
              <div className="mt-5 grid gap-2 md:grid-cols-3">
                {CREATOR_ACCOUNT_CONTEXTS.map((id) => {
                  const selected = accountContext === id;
                  const copy = ACCOUNT_CONTEXT_COPY[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setAccountContext(id)}
                      className={cn(
                        "min-h-28 rounded-2xl border p-4 text-left transition-colors",
                        selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                      )}
                    >
                      <span className={cn("flex items-center justify-between gap-2 text-sm font-bold", selected ? "text-accent" : "text-fg")}>
                        {localized(locale, copy.ko, copy.en)}
                        {selected ? <Check size={16} aria-hidden="true" /> : null}
                      </span>
                      <span className="mt-2 block text-xs leading-5 text-fg-2">
                        {localized(locale, copy.descriptionKo, copy.descriptionEn)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <h3 className="mt-7 text-sm font-bold text-fg">
                {localized(locale, "제작 경험은 어느 정도인가요?", "How much creation experience do you have?")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {localized(locale, "학생이나 프로 같은 신분이 아니라, 안내를 얼마나 보여 줄지 정하는 값이에요.", "This measures desired guidance, not whether you are a student, amateur or professional by identity.")}
              </p>
              <div className="mt-3 grid gap-2 md:grid-cols-3">
                {CREATOR_EXPERIENCE_LEVELS.map((id) => {
                  const selected = experienceLevel === id;
                  const copy = EXPERIENCE_COPY[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setExperienceLevel(id);
                        // 입문이면 역할 미지정을 기본값으로 켜고, 경험이 있으면 역할 선택을 기본으로 되돌린다.
                        if (id === "beginner") {
                          if (roles.length === 0) setRolesUndecided(true);
                        } else {
                          setRolesUndecided(false);
                        }
                      }}
                      className={cn(
                        "min-h-24 rounded-2xl border p-4 text-left transition-colors",
                        selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                      )}
                    >
                      <span className={cn("flex items-center justify-between gap-2 text-sm font-bold", selected ? "text-accent" : "text-fg")}>
                        {localized(locale, copy.ko, copy.en)}
                        {selected ? <Check size={16} aria-hidden="true" /> : null}
                      </span>
                      <span className="mt-2 block text-xs leading-5 text-fg-2">
                        {localized(locale, copy.descriptionKo, copy.descriptionEn)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {step === 1 ? (
            <section aria-labelledby="creator-role-title">
              <h2 id="creator-role-title" className="text-lg font-bold text-fg">
                {localized(locale, "어떤 역할을 하고 있나요?", "What roles do you work in?")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {experienceLevel === "beginner"
                  ? localized(locale, "아직 어떤 역할인지 몰라도 괜찮아요. 정하지 않고 시작하면 모든 도구를 그대로 쓸 수 있고, 역할은 나중에 설정에서 정할 수 있어요.", "It is fine not to know your role yet. Starting undecided keeps every tool available, and you can pick a role later in Settings.")
                  : localized(locale, "여러 역할을 선택하고 대표 역할 하나를 지정하세요. 프로젝트별 실제 권한은 별도로 유지돼요.", "Choose multiple roles and one primary role. Project permissions remain separate.")}
              </p>
              {experienceLevel === "beginner" ? (
                <button
                  type="button"
                  aria-pressed={rolesUndecided}
                  onClick={() => {
                    setRolesUndecided(true);
                    setRoles([]);
                    setPrimaryRole(null);
                  }}
                  className={cn(
                    "mt-5 flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-colors",
                    rolesUndecided ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                  )}
                >
                  <span>
                    <span className={cn("block text-sm font-bold", rolesUndecided ? "text-accent" : "text-fg")}>
                      {localized(locale, "아직 정하지 않음", "Not decided yet")}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-fg-2">
                      {localized(locale, "역할 없이 전체 도구를 사용해요. 이 상태 그대로 다음으로 건너뛸 수 있어요.", "Use all tools without a role. You can skip ahead exactly as you are.")}
                    </span>
                  </span>
                  {rolesUndecided ? <Check size={16} aria-hidden="true" className="shrink-0 text-accent" /> : null}
                </button>
              ) : null}
              <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {CREATOR_ROLE_DEFINITIONS.map((definition) => {
                  const selected = roles.includes(definition.id);
                  return (
                    <button
                      key={definition.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleRole(definition.id)}
                      className={cn(
                        "min-h-24 rounded-2xl border p-4 text-left transition-colors",
                        selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                      )}
                    >
                      <span className={cn("text-sm font-bold", selected ? "text-accent" : "text-fg")}>{creatorText(definition.label, locale)}</span>
                      <span className="mt-1.5 block text-xs leading-5 text-fg-2">{creatorText(definition.description, locale)}</span>
                    </button>
                  );
                })}
              </div>
              {roles.length > 0 ? (
                <label className="mt-4 block text-xs font-bold text-fg-2">
                  {localized(locale, "대표 역할", "Primary role")}
                  <select
                    value={primaryRole ?? ""}
                    onChange={(event) => setPrimaryRole(event.currentTarget.value as CreatorRoleId)}
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg"
                  >
                    {roles.map((role) => <option key={role} value={role}>{selectedRoleLabel(role, locale)}</option>)}
                  </select>
                </label>
              ) : null}
            </section>
          ) : null}

          {step === 2 ? (
            <section aria-labelledby="creator-goal-title">
              <h2 id="creator-goal-title" className="text-lg font-bold text-fg">
                {localized(locale, "ToonStudio에서 무엇을 하고 싶나요?", "What do you want to do in ToonStudio?")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {localized(locale, "복수 선택할 수 있으며 홈의 추천 카드와 빠른 실행 순서에 반영돼요.", "Choose multiple goals. They tune recommendation cards and quick actions.")}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {CREATOR_ROLE_USAGE_GOALS.map((goal) => {
                  const selected = goals.includes(goal);
                  return (
                    <button
                      key={goal}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setGoals((current) => toggleDistinct(current, goal, CREATOR_ROLE_USAGE_GOALS.length))}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors",
                        selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:border-accent/35 hover:text-fg",
                      )}
                    >
                      {selected ? <Check size={14} aria-hidden="true" /> : null}
                      {bi((GOAL_LABELS[goal]).ko, (GOAL_LABELS[goal]).en)}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {step === 2 ? (
            <section aria-labelledby="creator-collaboration-mode-title" className="mt-8">
              <h2 id="creator-collaboration-mode-title" className="text-lg font-bold text-fg">
                {localized(locale, "주로 혼자 작업하나요, 함께 작업하나요?", "Do you mostly create solo or with a team?")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {localized(locale, "계정 종류를 고정하지 않아요. 개인 프로젝트는 단순하게 유지하고, 사람을 초대하면 협업 기능이 자연스럽게 확장돼요.", "This never locks your account type. Solo projects stay simple, and collaboration tools expand naturally when you invite people.")}
              </p>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {([
                  {
                    id: "solo",
                    titleKo: "혼자 작업해요",
                    titleEn: "I work solo",
                    descriptionKo: "멤버, 역할, 검수, 실시간 협업 화면을 줄여 캔버스와 내 작업에 집중해요.",
                    descriptionEn: "Keeps member, role, review and realtime collaboration chrome out of the way so you can focus on your work.",
                    icon: UserRound,
                  },
                  {
                    id: "team",
                    titleKo: "함께 작업해요",
                    titleEn: "I work with a team",
                    descriptionKo: "초대, 역할, 댓글, 업무 배정, 검수, 접속 상태 같은 협업 기능을 먼저 보여 줘요.",
                    descriptionEn: "Prioritizes invites, roles, comments, assignments, reviews and presence workflows.",
                    icon: UsersRound,
                  },
                ] as const).map((option) => {
                  const selected = collaborationMode === option.id;
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setCollaborationMode(option.id)}
                      className={cn(
                        "min-h-40 rounded-2xl border p-5 text-left transition-colors",
                        selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                      )}
                    >
                      <Icon size={22} className={selected ? "text-accent" : "text-fg-3"} aria-hidden="true" />
                      <span className={cn("mt-4 block text-base font-bold", selected ? "text-accent" : "text-fg")}>
                        {localized(locale, option.titleKo, option.titleEn)}
                      </span>
                      <span className="mt-2 block text-xs leading-5 text-fg-2">
                        {localized(locale, option.descriptionKo, option.descriptionEn)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-xs leading-5 text-fg-3">
                {localized(locale, "실제 팀 프로젝트에 참여하거나 멤버를 초대하면 Solo 선호여도 필요한 협업 기능은 자동으로 다시 표시돼요.", "Actual team membership always re-enables required collaboration tools even if your default preference is Solo.")}
              </p>
            </section>
          ) : null}

          {step === 3 ? (
            <section aria-labelledby="creator-workspace-mode-title">
              <h2 id="creator-workspace-mode-title" className="text-lg font-bold text-fg">
                {localized(locale, "어떤 작업 화면을 선호하나요?", "What kind of workspace do you prefer?")}
              </h2>
              <p className="mt-1 text-sm text-fg-2">
                {localized(locale, "기능 접근 권한은 동일하며 정보 밀도와 안내 수준만 달라져요.", "Tool access stays the same; only information density and guidance change.")}
              </p>
              <div className="mt-5 grid gap-3 md:grid-cols-3">
                {(["guided", "creator", "production"] as const).map((mode) => {
                  const selected = workspaceMode === mode;
                  const copy = MODE_COPY[mode];
                  const recommended = recommendedWorkspaceMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setModeTouched(true);
                        setWorkspaceMode(mode);
                      }}
                      className={cn(
                        "min-h-40 rounded-2xl border p-5 text-left transition-colors",
                        selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/35",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <LayoutDashboard size={20} className={selected ? translateCurrentStaticSourceText("shared.components.CreatorAdaptiveOnboardingGate", "en", "text-accent") : translateCurrentStaticSourceText("shared.components.CreatorAdaptiveOnboardingGate", "en", "text-fg-3")} aria-hidden="true" />
                        {recommended ? (
                          <span className="rounded-full border border-accent/30 bg-card px-2 py-1 text-xs font-bold text-accent">
                            {localized(locale, "추천", "Recommended")}
                          </span>
                        ) : null}
                      </div>
                      <span className={cn("mt-4 block text-base font-bold", selected ? "text-accent" : "text-fg")}>{localized(locale, copy.ko, copy.en)}</span>
                      <span className="mt-2 block text-xs leading-5 text-fg-2">{localized(locale, copy.descriptionKo, copy.descriptionEn)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {step === 4 ? (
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
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">{translateCurrentStaticSourceText("shared.components.CreatorAdaptiveOnboardingGate", "en", "PRIMARY ACTION")}</p>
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
                  setWorkspacePresetTouched(true);
                  setWorkspacePreset(preset);
                }}
                notificationPreset={notificationPreset}
                onNotificationPresetChange={setNotificationPreset}
                notificationOverrides={workspace.snapshot.document.notificationOverrides}
              />
              <p className="mt-3 text-xs leading-5 text-fg-3">
                {localized(locale, "전체 도구는 항상 ‘모든 도구’와 검색에서 접근할 수 있어요. 개인화는 기능을 숨기거나 권한을 변경하지 않아요.", "All tools remain available through All Tools and search. Personalization never removes capabilities or changes permissions.")}
              </p>
              <p className="mt-3 rounded-xl border border-accent/30 bg-accent-soft/40 px-3 py-2 text-xs font-bold leading-5 text-fg">
                {localized(locale, `완료하면 바로 “${completionAction.labelKo}”(으)로 이동해요.`, `When you finish, you will go straight to “${completionAction.labelEn}”.`)}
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
                onSelectStep={(step) => { dismiss(); navigate(step.recommendation.node.route); }}
              />
            </section>
          ) : null}

          {profileError || workspace.error ? (
            <p className="mt-5 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-semibold text-bad" role="alert">
              {profileError ?? workspace.error}
            </p>
          ) : null}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-panel/70 px-5 py-4 sm:px-7">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={dismiss}
              disabled={saving}
              className={buttonClass({ variant: "quiet", size: "sm" })}
            >
              {localized(locale, "나중에 설정", "Set up later")}
            </button>
            <span className="text-xs leading-5 text-fg-2">
              {localized(locale, "건너뛰어도 설정의 '내 직군 · 작업환경'에서 언제든 다시 정할 수 있어요.", "Skipping is fine — you can set this up anytime in Settings, under 'My role · workspace'.")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep((current) => Math.max(0, current - 1))}
                className={buttonClass({ variant: "quiet", size: "sm", className: "gap-1.5" })}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {localized(locale, "이전", "Back")}
              </button>
            ) : null}
            {step < STEP_LABELS.length - 1 ? (
              <button
                type="button"
                disabled={!canContinue || saving}
                onClick={() => setStep((current) => Math.min(STEP_LABELS.length - 1, current + 1))}
                className={buttonClass({ size: "sm", className: "gap-1.5" })}
              >
                {localized(locale, "다음", "Next")}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!experienceLevel || (!rolesUndecided && !primaryRole) || saving}
                onClick={() => void complete()}
                className={buttonClass({ size: "sm", className: "gap-1.5" })}
              >
                {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Compass size={14} aria-hidden="true" />}
                {localized(locale, "이 작업실로 시작", "Start with this workspace")}
              </button>
            )}
          </div>
        </footer>
      </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default CreatorAdaptiveOnboardingGate;
