import { Compass } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { formatStudioShortcutChord, matchStudioShortcut } from "../studio-app-settings";
import { resolveNextArtistLayerName } from "../layer/studio-drawing-layer-name";
import { layerNames } from "../layer/studio-layer-notices";
import { useStudioDrawingClarity } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";
import {
  RADIAL_DIAL_CONTEXT_META,
  inferRadialDialContext,
  type RadialDialActionId,
  type RadialDialContextId,
  type RadialDialSlot,
} from "./studio-radial-quick-dial-engine";
import {
  STUDIO_SHORTCUT_PROFILE_APPLIED_EVENT,
  type StudioShortcutAndDialProfile,
} from "./studio-shortcut-profile-engine";
import type { StudioQuickActionId } from "./studio-quick-action";
import { readStudioQuickDialProfile, writeStudioQuickDialProfile } from "./studio-quick-dial-settings";
import { acceptsQuickLauncherKey } from "./studio-quick-launcher-key";
import { StudioRadialQuickDialOverlay } from "./StudioRadialQuickDialOverlay";

export interface StudioRadialQuickDialTriggerAndHostProps {
  readonly session: StudioDrawingErgonomicsSession;
  readonly blocked: boolean;
  readonly onPushCue: (keycap: string, label: string, value?: string) => void;
  /** 퀵 휠과 함께 쓰는 실행기. 칸의 일을 하고, 알릴 것이 있으면 `say`를 부른다. */
  readonly onRunAction: (id: StudioQuickActionId, say: (note?: string) => void) => void;
  readonly hideTrigger?: boolean;
  readonly triggerTarget?: HTMLElement | null;
}

function isShortcutProfileEventDetail(value: unknown): value is StudioShortcutAndDialProfile {
  return (
    typeof value === "object" &&
    value !== null &&
    "schemaVersion" in value &&
    (value as { readonly schemaVersion?: unknown }).schemaVersion === 1 &&
    "dialContexts" in value
  );
}

/**
 * 스튜디오 그리기 옵션 바에 상황별 8방향 퀵 다이얼 진입 버튼과 단축키(기본 `Alt+W`)를 연결하는 호스트.
 */
export function StudioRadialQuickDialTriggerAndHost({
  session: s,
  blocked,
  onPushCue,
  onRunAction,
  hideTrigger = false,
  triggerTarget,
}: StudioRadialQuickDialTriggerAndHostProps): ReactElement {
  const clarity = useStudioDrawingClarity();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [profile, setProfile] = useState<StudioShortcutAndDialProfile>(() => readStudioQuickDialProfile());
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [manualContext, setManualContext] = useState<RadialDialContextId | null>(null);

  const inferredContext = inferRadialDialContext({
    activeSurfaceReviewLocked: s.activeSurfaceReviewLocked,
    exportMenuOpen: s.exportMenuOpen,
    tool: s.tool,
    drawMode: s.drawMode,
    stabilizer: s.stabilizer,
    activeBrushId: s.activeCatalogBrush?.id,
    activeBrushName: s.activeCatalogBrush?.name,
  });
  const activeContext = manualContext ?? inferredContext;
  const activeContextMeta = RADIAL_DIAL_CONTEXT_META[activeContext];

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleProfileApplied = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      if (isShortcutProfileEventDetail(event.detail)) {
        setProfile(event.detail);
      }
    };
    window.addEventListener(STUDIO_SHORTCUT_PROFILE_APPLIED_EVENT, handleProfileApplied);
    return () => {
      window.removeEventListener(STUDIO_SHORTCUT_PROFILE_APPLIED_EVENT, handleProfileApplied);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const triggerChord = profile.dialTriggerShortcut.trim();
    if (!triggerChord) return;

    const handleGlobalDialTrigger = (event: KeyboardEvent) => {
      if (!acceptsQuickLauncherKey(event) || !matchStudioShortcut(triggerChord, event)) return;
      event.preventDefault();
      setManualContext(null);
      setAnchor(null);
      setOpen((prev) => !prev);
    };

    window.addEventListener("keydown", handleGlobalDialTrigger);
    return () => window.removeEventListener("keydown", handleGlobalDialTrigger);
  }, [profile.dialTriggerShortcut]);

  const handleSelectAction = (actionId: RadialDialActionId, slot: RadialDialSlot) => {
    if (actionId !== "new-layer") {
      onRunAction(actionId, (note) => { onPushCue(slot.shortcutKey, slot.action.labelKo, note); });
      return;
    }
    // 패널의 +새 레이어와 같은 문서 변경·저장·선택 권위를 사용한다.
    // 성공 안내는 실제 생성에 성공한 원래 핸들러가 담당한다.
    if (!blocked && !s.masterEditMode) {
      s.studioInspectorAsideHandlers?.handleLayerNavigatorAction({
        type: "create-group", seedIds: [], activateForDrawing: true,
        name: resolveNextArtistLayerName(s.groups ?? [], layerNames.lineArt()),
      });
    }
    clarity?.open("layers", triggerRef.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : document.body));
  };

  const formattedTrigger = profile.dialTriggerShortcut
    ? formatStudioShortcutChord(profile.dialTriggerShortcut)
    : "미지정";

  const triggerButton = (
    <button
      ref={triggerRef}
      type="button"
      className="studio-drawing-ergonomics-chip min-h-11"
      aria-pressed={open}
      aria-haspopup="menu"
      aria-keyshortcuts={profile.dialTriggerShortcut || undefined}
      data-studio-radial-quick-dial-trigger="true"
      data-radial-dial-inferred-context={inferredContext}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setManualContext(null);
        setAnchor({
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.bottom + 148),
        });
        setOpen((prev) => !prev);
      }}
      title={`상황별 8방향 퀵 다이얼 열기 (${formattedTrigger} · 현재: ${activeContextMeta.labelKo})`}
    >
      <Compass size={15} aria-hidden="true" />
      <span>8방향 다이얼 · {activeContextMeta.labelKo}</span>
    </button>
  );

  return (
    <>
      {hideTrigger ? null : triggerTarget ? createPortal(triggerButton, triggerTarget) : triggerButton}

      {open && typeof document !== "undefined"
        ? createPortal(
            <StudioRadialQuickDialOverlay
              open={open}
              contextId={activeContext}
              anchor={anchor}
              contextSlots={profile.dialContexts}
              deadzonePx={profile.dialDeadzonePx}
              hysteresisDeg={profile.dialHysteresisDeg}
              triggerShortcutLabel={profile.dialTriggerShortcut}
              onContextChange={(nextContext) => setManualContext(nextContext)}
              onContextSlotsChange={(nextContexts) => {
                const next = { ...profile, dialContexts: nextContexts };
                setProfile(next);
                writeStudioQuickDialProfile(next);
              }}
              onSelectAction={handleSelectAction}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}
