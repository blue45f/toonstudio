"use no memo";
// 배경 호스트는 같은 객체에서 현재 선택과 배치를 갱신한다.
import { createContext, useContext, useId, useState, type PropsWithChildren } from "react";
import { isStudioVrmCharacterDocumentId } from "@toonstudio/contracts/studio-vrm-scene-fields";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "../contracts/studio-bg3d-scene-document";
import { sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import { StudioStageArtworkGripPanel } from "./StudioStageArtworkGripPanel";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";

import type { EditStageCharacter, StageEditIssue } from "../runtime-leaves/studio-character-stage-edit";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

type Actor = StudioShared3dCharacterSource;
type Host = Pick<StudioBg3dEditorHostBag,
  | "open" | "operation" | "initialScene" | "sharedStageResolution" | "sharedStageMutationKind" | "sharedSceneSession"
  | "frozenCut" | "isRestoringScene" | "isTransforming" | "isCapturing" | "isUploadingModel" | "placementActive"
  | "physicsInteractionLocked" | "sceneRecoveryError" | "sharedStageUpdateBlockedReason" | "readCurrentCanonicalSceneForShot"
  | "effectiveSelectedSharedCharacter" | "sharedCharacterStatuses" | "sharedCharacterCaptureElementIds"
> & {
  readonly sharedCharacters: readonly Actor[];
  readonly selectedIdsRef: { readonly current: ReadonlySet<string> };
  readonly viewportApiRef: { readonly current: { readView(): StudioBg3dCameraSettings } | null };
};

type EditSession = { host: Host; edit?: EditStageCharacter; artworkHost?: StudioBg3dEditorHostBag };
const StageCharacterEditContext = createContext<EditSession | null>(null);

export function StageCharacterEditProvider({ value, children }: PropsWithChildren<{ value: EditSession }>) {
  return <StageCharacterEditContext.Provider value={value}>{children}</StageCharacterEditContext.Provider>;
}

function updatedSource(h: Host) {
  const stage = h.sharedStageResolution;
  if (!h.open || h.operation !== "update" || h.sharedStageMutationKind !== "refresh" || !h.initialScene
    || stage?.phase !== "live-update" || !stage.updatedCharacterElementIds.length) return null;
  return stage;
}

/** 원본 인물이 갱신돼도 원고에 그린 이미지는 작가가 컷을 다시 적용할 때 바뀐다. */
export function StudioStageSourceRefresh({ disabled, onApply }: {
  disabled: boolean; onApply?: () => void | Promise<void>;
}) {
  const host = useContext(StageCharacterEditContext)?.host;
  const bt = useBilingual("StudioStageSourceRefresh");
  const stage = host && updatedSource(host);
  if (!stage || !host) return null;
  const ready = () => !disabled && !host.frozenCut && !host.isRestoringScene && !host.isTransforming && !host.isCapturing
    && !host.isUploadingModel && !host.physicsInteractionLocked && !host.placementActive && !host.sceneRecoveryError
    && !host.sharedStageUpdateBlockedReason && updatedSource(host) === stage
    && stage.updatedCharacterElementIds.every(id => {
      const actor = host.sharedCharacters.find(source => source.elementId === id);
      return actor && host.sharedCharacterStatuses[actor.runtimeKey] === "ready" && host.sharedCharacterCaptureElementIds.includes(id);
    });
  return (
    <section data-stage-source-refresh
      className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-accent/40 bg-accent-soft/40 p-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <div role="status" className="min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere]">
        <strong>{bt("원본 캐릭터가 바뀌었어요", "Character updated")}</strong>
        <p>{bt("원고에는 아직 이전 모습이 남아 있어요.", "The page still shows the previous version.")}</p>
      </div>
      {onApply && (
        <button type="button" className="min-h-11 rounded-lg border border-line bg-card px-3 font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-accent disabled:opacity-60"
          disabled={!ready()} onClick={() => { if (ready()) void onApply(); }}>
          {bt("현재 컷에 다시 적용", "Update this panel")}
        </button>
      )}
    </section>
  );
}

type Problem = StageEditIssue | "busy" | "camera" | "scene" | "sourceChanged";

function editIssue(h: Host, actor: Actor): Problem | null {
  if (actor.locked || h.frozenCut) return "locked";
  if (actor.compatibility.previewOmissions.length || h.sharedCharacterStatuses[actor.runtimeKey] === "unavailable") return "unsupported";
  if (updatedSource(h)) return "sourceChanged";
  if (h.operation !== "update" || !h.initialScene || h.sharedStageMutationKind !== "refresh"
    || h.sharedStageResolution?.phase !== "ready" || !h.sharedStageResolution.linkedCharacterElementIds.includes(actor.elementId)
    || !h.sharedSceneSession) return "placement";
  const saved = h.sharedSceneSession.characters;
  if (h.sharedCharacters.length !== saved.length || h.sharedCharacters.some((other, index) =>
    other.runtimeKey !== saved[index]?.runtimeKey || other.placementHash !== saved[index]?.placementHash
      || !sameStageHeldArtwork(other.heldArtwork, saved[index]?.heldArtwork))) return "placement";
  if (!h.open || h.isRestoringScene || h.isTransforming || h.isCapturing || h.isUploadingModel
    || h.physicsInteractionLocked || h.placementActive || h.sceneRecoveryError || h.sharedStageUpdateBlockedReason
    || h.sharedCharacterStatuses[actor.runtimeKey] !== "ready" || !h.sharedCharacterCaptureElementIds.includes(actor.elementId)) return "busy";
  return null;
}

/** 카메라는 렌더 사이에도 움직인다. 실제로 전환할 때만 현재 프레임과 전체 장면을 대조한다. */
function openOriginal(h: Host, actor: Actor, edit: EditStageCharacter, focus?: "hand-pose"): Problem | null {
  const current = h.effectiveSelectedSharedCharacter;
  if (!current || current.runtimeKey !== actor.runtimeKey || h.selectedIdsRef.current.size) return "source";
  const problem = editIssue(h, current);
  if (problem) return problem;
  const saved = h.initialScene;
  const camera = h.viewportApiRef.current?.readView();
  if (!saved || !camera) return "busy";
  if (!sameStudioBg3dNavigationView(camera, saved.camera)) return "camera";
  const live = h.readCurrentCanonicalSceneForShot();
  if (!live) return "busy";
  if (!sameStudioBg3dNavigationView(live.camera, saved.camera)) return "camera";
  const original = serializeStudioBg3dSceneDocument(saved);
  if (!original || serializeStudioBg3dSceneDocument({ ...live, camera: saved.camera }) !== original) return "scene";
  return focus ? edit(current, focus) : edit(current);
}

const editButton = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 py-1 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-accent disabled:opacity-60";

export function StudioStageCharacterEdit({ actor, busy }: { actor: Actor; busy: boolean }) {
  const context = useContext(StageCharacterEditContext);
  if (!context) return null;
  return (
    <>
      {context.artworkHost && <StudioStageArtworkGripPanel key={actor.elementId} host={context.artworkHost} actor={actor} busy={busy} />}
      <EditOriginal actor={actor} busy={busy} context={context} />
    </>
  );
}

function EditOriginal({ actor, busy, context }: { actor: Actor; busy: boolean; context: EditSession }) {
  const bt = useBilingual("StudioStageCharacterEdit");
  const description = useId();
  const [notice, setNotice] = useState<Problem | null>(null);
  if (!context.edit || !isStudioVrmCharacterDocumentId(actor.scene?.characterDocumentId)) return null;
  const { host, edit } = context;
  const blocked = editIssue(host, actor);
  const problem = blocked ?? notice;
  const message = problem === "locked" ? bt("잠긴 원고나 인물은 편집할 수 없어요.", "Unlock the page or character to edit it.")
    : problem === "source" ? bt("원본이나 선택이 바뀌었어요. 장면을 다시 열어 주세요.", "The source or selection changed. Reopen the scene.")
    : problem === "unsupported" ? bt("원고에서 모델과 미지원 설정을 확인해 주세요.", "Check the model and unsupported settings on the page.")
    : problem === "busy" ? bt("장면 준비가 끝난 뒤 편집할 수 있어요.", "Finish preparing the scene before editing.")
    : problem === "sourceChanged" ? bt("이 컷에 새 모습을 적용하면 원본을 다시 편집할 수 있어요.", "Update this panel before editing the character again.")
    : problem === "placement" ? bt("먼저 인물 배치를 원고에 적용해 주세요.", "Apply the character placement to the page first.")
    : problem === "camera" ? bt("카메라가 바뀌었어요. 먼저 구도를 원고에 적용해 주세요.", "The camera changed. Apply the framing to the page first.")
    : problem === "scene" ? bt("장면에 바뀐 내용이 있어요. 먼저 원고에 적용해 주세요.", "Apply your scene changes to the page first.")
    : bt("위치와 카메라는 유지되고 다른 장면에도 외형과 포즈, 손 소품이 연결돼요. 원고 그림은 각 컷에서 다시 적용해 주세요.",
      "Position and camera stay in place. The character’s appearance, pose and hand props are shared with other scenes. Update each panel to refresh its image.");
  return (
    <section className="grid min-w-0 gap-1 text-xs leading-relaxed [word-break:keep-all] [overflow-wrap:anywhere]">
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-1">
        <button type="button" className={editButton} disabled={busy || Boolean(blocked)}
          aria-describedby={description} onClick={() => { if (!busy) setNotice(openOriginal(host, actor, edit)); }}>
          {bt("원본 캐릭터 편집", "Edit original character")}
        </button>
        <button type="button" className={editButton} disabled={busy || Boolean(blocked)}
          aria-describedby={description} onClick={() => { if (!busy) setNotice(openOriginal(host, actor, edit, "hand-pose")); }}>
          {bt("손 포즈·소품 편집", "Edit hand poses and props")}
        </button>
      </div>
      <p id={description} role="status" className="text-fg-2">{message}</p>
    </section>
  );
}
