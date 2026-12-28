import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import {
  resolveStudioInitialPrimaryTool,
  type StudioRememberedPrimaryTool,
} from "../workspace/initial-primary-tool";
import { acquireProductStudioUiPreferencesRepository } from "../studio-legacy-editor-runtime-helpers";
import type { StudioUiBooleanPreferenceKey } from "../studio-ui-preferences-sqlite";

/**
 * 데스크톱 좌/우 패널 열림 오버라이드 — 사용자가 명시적으로 연/닫은 패널은 캔버스 넓게 쓰기
 * 복원 스냅샷과 프레젠테이션 강제 열림 상태를 함께 갱신한다. StudioPage 추출 전 계약 그대로.
 */
export interface StudioWorkspacePanelOpenOverridesContext {
  readonly canvasWidePanelRestoreRef:
    MutableRefObject<{ left: boolean; right: boolean }>;
  readonly leftPanelOpenRef: MutableRefObject<boolean>;
  readonly rightPanelOpenRef: MutableRefObject<boolean>;
  readonly setForceLeftPanelOpen: Dispatch<SetStateAction<boolean>>;
  readonly setForceRightPanelOpen: Dispatch<SetStateAction<boolean>>;
  readonly setLeftPanelOpen: Dispatch<SetStateAction<boolean>>;
  readonly setRightPanelOpen: Dispatch<SetStateAction<boolean>>;
}

export interface StudioWorkspacePanelOpenOverrides {
  readonly setLeftPanelOpenWithOverride: (
    next: SetStateAction<boolean>,
    options?: { preserveWideRestore?: boolean }
  ) => void;
  readonly setRightPanelOpenWithOverride: (
    next: SetStateAction<boolean>,
    options?: { preserveWideRestore?: boolean }
  ) => void;
}

/** 우측 패널 오버라이드 본문 — 훅 인자 ref 변이라 컴파일 경계 밖에서 수행한다. */
function applyStudioRightPanelOpenWithOverride(
  context: Pick<
    StudioWorkspacePanelOpenOverridesContext,
    | "canvasWidePanelRestoreRef"
    | "leftPanelOpenRef"
    | "setForceRightPanelOpen"
    | "setRightPanelOpen"
  >,
  next: SetStateAction<boolean>,
  options: { preserveWideRestore?: boolean },
): void {
  const {
    canvasWidePanelRestoreRef,
    leftPanelOpenRef,
    setForceRightPanelOpen,
    setRightPanelOpen,
  } = context;
  if (typeof next === "function") {
    setRightPanelOpen((current) => {
      const nextValue = next(current);
      if (!options.preserveWideRestore) {
        canvasWidePanelRestoreRef.current = {
          left: leftPanelOpenRef.current,
          right: nextValue,
        };
      }
      setForceRightPanelOpen(nextValue);
      return nextValue;
    });
    return;
  }
  if (!options.preserveWideRestore) {
    canvasWidePanelRestoreRef.current = {
      left: leftPanelOpenRef.current,
      right: next,
    };
  }
  setForceRightPanelOpen(next);
  setRightPanelOpen(next);
}

/** 좌측 패널 오버라이드 본문 — 훅 인자 ref 변이라 컴파일 경계 밖에서 수행한다. */
function applyStudioLeftPanelOpenWithOverride(
  context: Pick<
    StudioWorkspacePanelOpenOverridesContext,
    | "canvasWidePanelRestoreRef"
    | "rightPanelOpenRef"
    | "setForceLeftPanelOpen"
    | "setLeftPanelOpen"
  >,
  next: SetStateAction<boolean>,
  options: { preserveWideRestore?: boolean },
): void {
  const {
    canvasWidePanelRestoreRef,
    rightPanelOpenRef,
    setForceLeftPanelOpen,
    setLeftPanelOpen,
  } = context;
  if (typeof next === "function") {
    setLeftPanelOpen((current) => {
      const nextValue = next(current);
      if (!options.preserveWideRestore) {
        canvasWidePanelRestoreRef.current = {
          left: nextValue,
          right: rightPanelOpenRef.current,
        };
      }
      setForceLeftPanelOpen(nextValue);
      return nextValue;
    });
    return;
  }
  if (!options.preserveWideRestore) {
    canvasWidePanelRestoreRef.current = {
      left: next,
      right: rightPanelOpenRef.current,
    };
  }
  setForceLeftPanelOpen(next);
  setLeftPanelOpen(next);
}

export function useStudioWorkspacePanelOpenOverrides(
  context: StudioWorkspacePanelOpenOverridesContext
): StudioWorkspacePanelOpenOverrides {
  const {
    canvasWidePanelRestoreRef,
    leftPanelOpenRef,
    rightPanelOpenRef,
    setForceLeftPanelOpen,
    setForceRightPanelOpen,
    setLeftPanelOpen,
    setRightPanelOpen,
  } = context;
  const setRightPanelOpenWithOverride = useCallback((
    next: SetStateAction<boolean>,
    options: { preserveWideRestore?: boolean } = {}
  ) => {
    applyStudioRightPanelOpenWithOverride({
      canvasWidePanelRestoreRef,
      leftPanelOpenRef,
      setForceRightPanelOpen,
      setRightPanelOpen,
    }, next, options);
  }, [canvasWidePanelRestoreRef, leftPanelOpenRef, setForceRightPanelOpen, setRightPanelOpen]);
  const setLeftPanelOpenWithOverride = useCallback((
    next: SetStateAction<boolean>,
    options: { preserveWideRestore?: boolean } = {}
  ) => {
    applyStudioLeftPanelOpenWithOverride({
      canvasWidePanelRestoreRef,
      rightPanelOpenRef,
      setForceLeftPanelOpen,
      setLeftPanelOpen,
    }, next, options);
  }, [canvasWidePanelRestoreRef, rightPanelOpenRef, setForceLeftPanelOpen, setLeftPanelOpen]);
  return { setLeftPanelOpenWithOverride, setRightPanelOpenWithOverride };
}

/**
 * 페이지 소유 불리언 UI 환경설정(SQLite/OPFS) hydration — 키별 사용자 revision 펜스로 늦은
 * load가 세션 중 사용자의 새 선택을 덮지 않게 한다. StudioPage 추출 전 계약 그대로.
 */
export interface StudioUiBooleanPreferenceHydrationContext {
  readonly aiNoticeAcknowledgedRef: MutableRefObject<boolean>;
  readonly mobileHintDismissedRef: MutableRefObject<boolean>;
  readonly quickStartDismissedRef: MutableRefObject<boolean>;
  readonly setAiNoticeAcknowledged: Dispatch<SetStateAction<boolean>>;
  readonly setAppSettingsPersistenceState:
    Dispatch<SetStateAction<"loading" | "saved" | "session-only">>;
  readonly setMobileHintDismissed: Dispatch<SetStateAction<boolean>>;
  readonly setQuickStartDismissed: Dispatch<SetStateAction<boolean>>;
  /**
   * 유일한 비-불리언 승객. "마지막에 쓰던 기본 도구"는 코치·모바일 힌트와 같은 부팅 게이트
   * (`uiBooleanPreferencesReady`) 뒤에서만 쓸모가 있어서, 별도 왕복을 하나 더 여는 대신 같은
   * 배치에 얹는다. 늦은 로드가 사용자의 선택을 덮는 문제는 호출부가 "이미 도구를 활성화했는가"
   * 로 막는다(이 값은 최초 1회 적용 이후 읽히지 않는다).
   */
  readonly setRememberedPrimaryTool: Dispatch<
    SetStateAction<StudioRememberedPrimaryTool | null>
  >;
  readonly setStudioCommentPinsHiddenState: Dispatch<SetStateAction<boolean>>;
  readonly setUiBooleanPreferencesReady: Dispatch<SetStateAction<boolean>>;
  readonly studioCommentPinsHiddenRef: MutableRefObject<boolean>;
  readonly uiBooleanPreferenceRevisionsRef:
    MutableRefObject<Record<StudioUiBooleanPreferenceKey, number>>;
}

/** 불리언 환경설정 hydration 본문 — 훅 인자 ref 변이라 컴파일 경계 밖에서 수행한다. */
function hydrateStudioUiBooleanPreferences(
  context: StudioUiBooleanPreferenceHydrationContext
): () => void {
  const {
    aiNoticeAcknowledgedRef,
    mobileHintDismissedRef,
    quickStartDismissedRef,
    setAiNoticeAcknowledged,
    setAppSettingsPersistenceState,
    setMobileHintDismissed,
    setQuickStartDismissed,
    setRememberedPrimaryTool,
    setStudioCommentPinsHiddenState,
    setUiBooleanPreferencesReady,
    studioCommentPinsHiddenRef,
    uiBooleanPreferenceRevisionsRef,
  } = context;
  let cancelled = false;
  const revisionsAtStart = { ...uiBooleanPreferenceRevisionsRef.current };
  void acquireProductStudioUiPreferencesRepository()
    .then(async (repository) => {
      const [primaryTool, ...results] = await Promise.allSettled([
        repository.loadPrimaryTool(),
        repository.loadBooleanPreference("ai-notice-acknowledged"),
        repository.loadBooleanPreference("quick-start-dismissed"),
        repository.loadBooleanPreference("mobile-hint-dismissed"),
        repository.loadBooleanPreference("comment-pins-hidden"),
      ] as const);
      if (cancelled) return;

      // 실패는 조용히 "기억 없음"으로 접는다 — 시작 도구는 안전한 기본값이 있어서, 이 하나를
      // 못 읽었다고 환경설정 전체를 session-only 로 강등할 이유가 없다.
      if (primaryTool.status === "fulfilled") setRememberedPrimaryTool(primaryTool.value);

      let degraded = false;
      const reconcile = async (
        key: StudioUiBooleanPreferenceKey,
        result: PromiseSettledResult<boolean>,
        current: () => boolean,
        apply: (value: boolean) => void,
      ): Promise<void> => {
        if (result.status === "fulfilled") {
          if (uiBooleanPreferenceRevisionsRef.current[key] === revisionsAtStart[key]) {
            apply(result.value);
            return;
          }
        } else if (uiBooleanPreferenceRevisionsRef.current[key] === revisionsAtStart[key]) {
          degraded = true;
          return;
        }
        try {
          await repository.saveBooleanPreference(key, current());
        } catch {
          degraded = true;
        }
      };

      await reconcile(
        "ai-notice-acknowledged",
        results[0],
        () => aiNoticeAcknowledgedRef.current,
        (value) => {
          aiNoticeAcknowledgedRef.current = value;
          setAiNoticeAcknowledged(value);
        },
      );
      await reconcile(
        "quick-start-dismissed",
        results[1],
        () => quickStartDismissedRef.current,
        (value) => {
          quickStartDismissedRef.current = value;
          setQuickStartDismissed(value);
        },
      );
      await reconcile(
        "mobile-hint-dismissed",
        results[2],
        () => mobileHintDismissedRef.current,
        (value) => {
          mobileHintDismissedRef.current = value;
          setMobileHintDismissed(value);
        },
      );
      await reconcile(
        "comment-pins-hidden",
        results[3],
        () => studioCommentPinsHiddenRef.current,
        (value) => {
          studioCommentPinsHiddenRef.current = value;
          setStudioCommentPinsHiddenState(value);
        },
      );
      if (!cancelled) {
        setUiBooleanPreferencesReady(true);
        if (degraded) setAppSettingsPersistenceState("session-only");
      }
    })
    .catch(() => {
      if (cancelled) return;
      setUiBooleanPreferencesReady(true);
      setAppSettingsPersistenceState("session-only");
    });
  return () => {
    cancelled = true;
  };
}

export function useStudioUiBooleanPreferenceHydration(
  context: StudioUiBooleanPreferenceHydrationContext
): void {
  // useEffectEvent: 컨텍스트 멤버는 전부 안정(ref/setter)이라 마운트 1회 실행 계약이 유지된다.
  const hydrateStudioUiBooleanPreferencesFromEffect = useEffectEvent(
    () => hydrateStudioUiBooleanPreferences(context),
  );
  useEffect(() => hydrateStudioUiBooleanPreferencesFromEffect(), []);
}

/** 마지막으로 쓴 기본 도구를 남긴다 — 다음 방문의 시작 도구가 된다. 실패는 조용히 넘긴다:
 * 못 기억해도 안전한 기본값으로 열리므로 환경설정 전체를 강등할 이유가 없다. */
export function persistStudioPrimaryTool(tool: StudioRememberedPrimaryTool): void {
  void acquireProductStudioUiPreferencesRepository()
    .then((repository) => repository.savePrimaryTool(tool))
    .catch(() => undefined);
}

/**
 * 첫 획까지의 거리 — 손님은 브러시로 바꾸는 조작 없이 바로 그릴 수 있어야 한다.
 *
 * 마운트가 아니라 코치와 같은 "부팅 완료" 게이트 뒤에서 딱 한 번 적용한다: 그 전에는 기억된
 * 도구도, 문서에 내용이 있는지도 알 수 없어 잘못된 도구로 깜빡인다. 그 사이 사용자가 이미
 * 도구를 골랐다면(`primaryToolActivatedRef`) 아무것도 하지 않는다. `select` 는 호스트의 마운트
 * 상태와 같으므로 전이가 필요 없다 — 그래서 호출부는 "그리기로 시작하라"는 명령 하나만 준다.
 */
export function useStudioInitialPrimaryTool(context: {
  readonly autosaveChecked: boolean;
  readonly hasExistingContent: boolean;
  readonly primaryToolActivatedRef: MutableRefObject<boolean>;
  readonly rememberedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly requestedPrimaryTool?: StudioRememberedPrimaryTool | null;
  readonly startDrawing: () => void;
  readonly uiBooleanPreferencesReady: boolean;
  readonly workHydrated: boolean;
}): void {
  const { autosaveChecked, uiBooleanPreferencesReady, workHydrated } = context;
  const applyInitialPrimaryTool = useEffectEvent(() => {
    if (context.primaryToolActivatedRef.current) return;
    const next = resolveStudioInitialPrimaryTool({
      requestedTool: context.requestedPrimaryTool,
      rememberedTool: context.rememberedPrimaryTool,
      hasExistingContent: context.hasExistingContent,
    });
    if (next === "draw") context.startDrawing();
  });
  const appliedRef = useRef(false);
  useEffect(() => {
    if (!uiBooleanPreferencesReady || !workHydrated || !autosaveChecked) return;
    if (appliedRef.current) return;
    appliedRef.current = true;
    applyInitialPrimaryTool();
  }, [autosaveChecked, uiBooleanPreferencesReady, workHydrated]);
}
