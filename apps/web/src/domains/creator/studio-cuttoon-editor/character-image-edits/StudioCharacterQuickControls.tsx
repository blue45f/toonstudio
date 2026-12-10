import { Suspense, useState } from "react";

import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  DEFAULT_CHARACTER_IMAGE_PRESET, readCharacterImagePreset, type CharacterImagePreset,
} from "../../comic/character-image-presets";
import { StudioCharacterInlineQuickBar } from "../../comic/StudioCharacterInlineQuickBar";
import {
  captureCharacterImageEdit, characterImageEditHostLocked, characterImageEditScope,
  type CharacterImageEditBasis, type CharacterImageEditHost,
} from "./character-image-edit-plan";

const ImageEditDialog = lazyRetry(() => import("./StudioCharacterImageEditDialog").then((module) => ({ default: module.StudioCharacterImageEditDialog })), "StudioCharacterImageEditDialog");

export function StudioCharacterQuickControls({ host }: { readonly host: CharacterImageEditHost }) {
  return <CharacterQuickControls key={JSON.stringify([characterImageEditScope(host), host.selected?.id])} host={host} />;
}

function CharacterQuickControls({ host }: { readonly host: CharacterImageEditHost }) {
  const bt = useBilingual("studio.characterImageEdit");
  const [request, setRequest] = useState<CharacterImageEditBasis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const image = host.selected?.type === "image" ? host.selected : null;
  const vrm = image?.vrmScene?.kind === "studio-vrm-scene" ? image.vrmScene : null;
  const preset = readCharacterImagePreset(vrm ? vrm.presetSelection : image?.characterImagePreset);
  const locked = !image || characterImageEditHostLocked(host) || request !== null;

  function change(requested: CharacterImagePreset, resetFlip = false) {
    if (!image || locked) return;
    setError(null);
    if (vrm) {
      if (requested.outfitId) {
        setError(bt("이 퀵바는 3D 모델의 의상 교체를 지원하지 않아요.", "This quick bar does not support changing a 3D model's outfit."));
        return;
      }
      const next = { ...vrm.presetSelection, ...requested };
      if (!host.patchEl(image.id, { vrmScene: { ...vrm, presetSelection: next } })) {
        setError(bt("변경을 적용하지 못했어요. 편집 잠금을 확인해 주세요.", "The change could not be applied. Check editing locks."));
      }
      return;
    }
    try { setRequest(captureCharacterImageEdit(host, requested, getAuthSessionRevision(), getUserAiSnapshot().revision, resetFlip)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : bt("그림 레이어를 다시 선택해 주세요.", "Select the image layer again.")); }
  }

  function flip(value: boolean) {
    if (!image || locked) return;
    if (!host.patchEl(image.id, { flipped: value })) setError(bt("좌우 반전을 적용하지 못했어요.", "The horizontal flip could not be applied."));
  }

  function reset() {
    if (!vrm) { change(DEFAULT_CHARACTER_IMAGE_PRESET, true); return; }
    if (!image || locked) return;
    if (!host.patchEl(image.id, { flipped: false, vrmScene: { ...vrm, presetSelection: { expressionId: "neutral", poseId: "standing" } } })) {
      setError(bt("변경을 적용하지 못했어요. 편집 잠금을 확인해 주세요.", "The change could not be applied. Check editing locks."));
    }
  }

  return <div className="max-w-full space-y-2 [word-break:keep-all]">
    <StudioCharacterInlineQuickBar state={{
      characterId: image?.id ?? "canvas-character", characterName: image?.name?.trim() || vrm?.model?.name?.trim() || bt("캐릭터", "Character"),
      expressionId: preset.expressionId ?? DEFAULT_CHARACTER_IMAGE_PRESET.expressionId,
      poseId: preset.poseId ?? DEFAULT_CHARACTER_IMAGE_PRESET.poseId,
      outfitId: preset.outfitId ?? DEFAULT_CHARACTER_IMAGE_PRESET.outfitId, flipX: Boolean(image?.flipped),
    }} disabled={locked} outfitDisabled={Boolean(vrm)}
      onChangeExpression={(expressionId) => change({ expressionId })}
      onChangePose={(poseId) => change({ poseId })}
      onChangeOutfit={(outfitId) => change({ outfitId })}
      onToggleFlipX={flip}
      onReset={reset} />
    <p className="max-w-sm rounded-lg border border-line bg-panel/95 px-3 py-2 text-xs leading-5 text-fg-2">
      {!image ? bt("수정할 그림 레이어를 선택해 주세요.", "Select the image layer to edit.")
        : vrm ? bt("3D 표정·포즈와 좌우 반전을 바꿔요. 의상 교체는 이 퀵바에서 지원하지 않아요.", "Change the 3D expression, pose and horizontal flip. This quick bar does not support outfit changes.")
          : bt("표정·포즈·의상은 AI 수정 미리보기를 확인한 뒤 적용해요.", "Review an AI edit preview before applying an expression, pose or outfit.")}
    </p>
    {error ? <p role="alert" className="max-w-sm rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg">{error}</p> : null}
    {request ? <Suspense fallback={<p role="status" className="rounded-lg bg-panel p-3 text-sm text-fg">{bt("캐릭터 편집을 여는 중이에요…", "Opening character editing…")}</p>}>
      <ImageEditDialog host={host} basis={request} onClose={() => setRequest(null)} />
    </Suspense> : null}
  </div>;
}
