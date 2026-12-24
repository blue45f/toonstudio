import { acrossStudioStrokes } from "../workspace/editor-scope";
import { isEffectivelyHidden } from "../layer/layers";
import { buildStudioAutoColorLayerPairCommit } from "./studio-auto-color-layer-pair-commit";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import {
  sameStudioAutoColorImage, snapshotStudioAutoColorImage, studioAutoColorWorkflowGroupKey,
  studioAutoColorWorkflowImageReason, studioAutoColorWorkflowInputKey,
} from "./studio-auto-color-workflow-snapshot";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioAutoColorLayerPairHostModel } from "./useStudioAutoColorLayerPairHost";
import type {
  StudioAutoColorWorkflowImage, StudioAutoColorWorkflowBasis, StudioAutoColorWorkflowOwnedReceipt, StudioAutoColorWorkflowPort,
  StudioAutoColorWorkflowPrepared, StudioAutoColorWorkflowRecipe,
} from "./studio-auto-color-workflow-contract";
import type { prepareStudioAutoColorWorkflow } from "./studio-auto-color-workflow-prepare";

export interface StudioAutoColorWorkflowCurrent {
  readonly model: StudioAutoColorLayerPairHostModel;
  readonly scopeKey: string;
  readonly toolKey: string;
}
type Methods = Pick<StudioAutoColorWorkflowPort, "begin" | "isOwnCommitProjectionPending" | "selectSource" | "prepare" | "apply" | "cancel">;
interface Active {
  readonly basis: StudioAutoColorWorkflowBasis;
  readonly controller: AbortController;
  readonly externalSignal?: AbortSignal;
  prepared?: { readonly width: number; readonly height: number; readonly background: boolean };
}
function image(model: StudioAutoColorLayerPairHostModel, id: string): StudioAutoColorWorkflowImage | null {
  const element = model.elements.find(value => value.id === id);
  return element?.type === "image" ? element : null;
}
function recipeImages(model: StudioAutoColorLayerPairHostModel, recipe: StudioAutoColorWorkflowRecipe) {
  const source = image(model, recipe.sourceLayerId);
  const character = recipe.character.kind === "image" ? image(model, recipe.character.layerId) : null;
  const background = recipe.splitBackground && recipe.backgroundLayerId ? image(model, recipe.backgroundLayerId) : null;
  if (!source || (recipe.character.kind === "image" && !character)
    || (recipe.splitBackground && recipe.backgroundLayerId && !background)) return null;
  const hints = [character, background].filter((value): value is StudioAutoColorWorkflowImage => value !== null);
  if (new Set([source.id, ...hints.map(value => value.id)]).size !== hints.length + 1) return null;
  return { source, character, background, hints };
}
function selectionAllowed(live: StudioAutoColorWorkflowCurrent, recipe: StudioAutoColorWorkflowRecipe, owned?: StudioAutoColorWorkflowOwnedReceipt | null) {
  const ids = [recipe.sourceLayerId,
    ...(recipe.character.kind === "image" ? [recipe.character.layerId] : []),
    ...(recipe.splitBackground && recipe.backgroundLayerId ? [recipe.backgroundLayerId] : []),
    ...(owned?.outputs.map(output => output.id) ?? [])];
  return live.model.selected !== null && live.model.selected !== undefined && ids.includes(live.model.selected.id);
}

/** React와 분리한 문서 경계. 실행/취소 세대, 정확한 입력, 소유한 출력 교체를 한 곳에서 검사한다. */
export function createStudioAutoColorWorkflowHost(
  getCurrent: () => StudioAutoColorWorkflowCurrent | null,
  makeId: () => string,
  dependencies: { readonly prepare?: typeof prepareStudioAutoColorWorkflow } = {},
): Methods {
  const bases = new WeakMap<StudioAutoColorWorkflowBasis, {
    readonly owned: StudioAutoColorWorkflowOwnedReceipt | null;
    readonly ticket: StudioEditorMutationTicket;
  }>();
  let lastOwned: StudioAutoColorWorkflowOwnedReceipt | null = null, active: Active | null = null;
  let preCommitProjection: StudioAutoColorLayerPairHostModel["elements"] | null = null;
  const ownedCurrent = (live: StudioAutoColorWorkflowCurrent, recipe: StudioAutoColorWorkflowRecipe, owned: StudioAutoColorWorkflowOwnedReceipt) => {
    if (owned !== lastOwned || owned.scopeKey !== live.scopeKey || owned.toolKey !== live.toolKey
      || owned.sourceAfter.id !== recipe.sourceLayerId) return false;
    const currentSource = image(live.model, owned.sourceAfter.id);
    if (!currentSource || !sameStudioAutoColorImage(currentSource, owned.sourceAfter)) return false;
    const sourceIndex = live.model.elements.indexOf(currentSource);
    if (!owned.outputs.every((output, index) => {
      const current = image(live.model, output.id);
      return current !== null && live.model.elements[sourceIndex + 1 + index] === current && sameStudioAutoColorImage(current, output);
    })) return false;
    if (owned.sourceGroupKey !== studioAutoColorWorkflowGroupKey(live.model, [currentSource])) return false;
    // 같은 선화의 입력 역할 변경은 수동 계획에서 허용한다. 자동 apply는 아래에서 inputKey를 다시 검사한다.
    if (owned.inputKey !== studioAutoColorWorkflowInputKey(recipe)) return true;
    const currentHints = owned.hintsAfter.map(hint => image(live.model, hint.id));
    if (currentHints.some((hint, index) => {
      const before = owned.hintsAfter[index];
      return !hint || !before || !sameStudioAutoColorImage(hint, before, true);
    })) return false;
    return owned.groupKey === studioAutoColorWorkflowGroupKey(live.model,
      [currentSource, ...currentHints.filter((value): value is StudioAutoColorWorkflowImage => value !== null)]);
  };
  const basisCurrent = (basis: StudioAutoColorWorkflowBasis): StudioAutoColorWorkflowCurrent | null => {
    const live = getCurrent(), authority = bases.get(basis);
    if (!live || !authority || !live.model.canApplyStudioMutation(authority.ticket)
      || live.scopeKey !== basis.scopeKey || live.toolKey !== basis.toolKey
      || live.model.selected?.id !== basis.selectedLayerId || live.model.inspectorInteractionPolicy.page.disabled
      || (authority.owned && !ownedCurrent(live, basis.recipe, authority.owned))) return null;
    const inputs = [basis.source, basis.characterImage, basis.backgroundImage].filter((value): value is StudioAutoColorWorkflowImage => value !== null);
    for (const before of inputs) {
      const current = image(live.model, before.id);
      if (!current || !sameStudioAutoColorImage(current, before) || studioAutoColorWorkflowImageReason(live.model, current)) return null;
    }
    if (studioAutoColorWorkflowGroupKey(live.model, inputs) !== basis.groupKey) return null;
    return live;
  };
  const cancel = () => { active?.controller.abort(); active = null; };
  return {
    cancel,
    isOwnCommitProjectionPending(owned) {
      const live = getCurrent();
      if (!live || owned !== lastOwned || live.scopeKey !== owned.scopeKey || live.toolKey !== owned.toolKey) return false;
      if (live.model.elements !== preCommitProjection) {
        preCommitProjection = null;
        return false;
      }
      return true;
    },
    begin(recipe, owned = null) {
      const live = getCurrent();
      if (!live || new Set(live.model.elements.map(element => element.id)).size !== live.model.elements.length
        || !selectionAllowed(live, recipe, owned) || live.model.inspectorInteractionPolicy.page.disabled
        || (owned && !ownedCurrent(live, recipe, owned))) return null;
      const inputs = recipeImages(live.model, recipe);
      if (!inputs || [inputs.source, ...inputs.hints].some(value => studioAutoColorWorkflowImageReason(live.model, value))
        || (!owned && isEffectivelyHidden(inputs.source, live.model.groups))) return null;
      if (inputs.hints.length && [inputs.source, ...inputs.hints].some(value => (value.skewX ?? 0) !== 0 || (value.skewY ?? 0) !== 0)) return null;
      if (recipe.character.kind === "strokes" && (!Number.isSafeInteger(recipe.character.revision) || recipe.character.revision < 0)) return null;
      const ticket = acrossStudioStrokes(live.model.captureStudioMutationTicket());
      if (!live.model.canApplyStudioMutation(ticket)) return null;
      const basis: StudioAutoColorWorkflowBasis = {
        scopeKey: live.scopeKey, toolKey: live.toolKey, selectedLayerId: live.model.selected?.id,
        sourceWorkId: live.model.studioRoute?.workId ?? live.model.studioRoute?.remixSourceWorkId ?? null,
        groupKey: studioAutoColorWorkflowGroupKey(live.model, [inputs.source, ...inputs.hints]),
        recipe: structuredClone(recipe), source: snapshotStudioAutoColorImage(inputs.source),
        characterImage: inputs.character ? snapshotStudioAutoColorImage(inputs.character) : null,
        backgroundImage: inputs.background ? snapshotStudioAutoColorImage(inputs.background) : null,
      };
      bases.set(basis, { owned, ticket });
      return basis;
    },
    selectSource(layerId, owned = null) {
      const live = getCurrent();
      if (!live) return false;
      const source = image(live.model, layerId);
      if (!source || studioAutoColorWorkflowImageReason(live.model, source)) return false;
      if (isEffectivelyHidden(source, live.model.groups)
        && (!owned || owned !== lastOwned || owned.scopeKey !== live.scopeKey || owned.toolKey !== live.toolKey
          || !sameStudioAutoColorImage(source, owned.sourceAfter))) return false;
      live.model.setSelectedId(layerId);
      return true;
    },
    async prepare(basis, signal, onRun) {
      if (!basisCurrent(basis)) throw new Error(studioAutoColorPairCopy("changed"));
      cancel();
      const job: Active = { basis, controller: new AbortController(), externalSignal: signal };
      active = job;
      const abort = () => job.controller.abort();
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      const check = () => {
        if (job.controller.signal.aborted || active !== job) throw new DOMException("자동 채색 계산을 취소했어요.", "AbortError");
        if (!basisCurrent(basis)) throw new Error(studioAutoColorPairCopy("changed"));
      };
      try {
        check();
        const prepare = dependencies.prepare ?? (await import("./studio-auto-color-workflow-prepare")).prepareStudioAutoColorWorkflow;
        const prepared: StudioAutoColorWorkflowPrepared = await prepare(basis, job.controller.signal, onRun, { assertCurrent: check });
        check();
        job.prepared = { width: prepared.sourceImage.width, height: prepared.sourceImage.height, background: prepared.backgroundStatus === "separated" };
        return prepared;
      } catch (error) {
        if (active === job) cancel();
        throw error;
      } finally { signal?.removeEventListener("abort", abort); }
    },
    apply(output, basis, owned = null, options = {}) {
      const fail = () => ({ ok: false as const, reason: studioAutoColorPairCopy("ownedChanged") });
      const job = active, live = basisCurrent(basis);
      if (!live || !job || job.basis !== basis || !job.prepared || job.controller.signal.aborted || job.externalSignal?.aborted
        || bases.get(basis)?.owned !== owned || (options.automatic && owned && owned.inputKey !== studioAutoColorWorkflowInputKey(basis.recipe))
        || output.width !== job.prepared.width || output.height !== job.prepared.height
        || (output.backgroundDataUrl !== undefined) !== job.prepared.background) return fail();
      const inputs = recipeImages(live.model, basis.recipe);
      if (!inputs) return fail();
      const replacement = owned?.outputs.map(outputImage => image(live.model, outputImage.id)) ?? [];
      if (replacement.some(value => value === null)) return fail();
      const plan = buildStudioAutoColorLayerPairCommit({
        elements: live.model.elements, source: inputs.source, hintSources: inputs.hints, output, makeId,
        replacement: replacement.filter((value): value is StudioAutoColorWorkflowImage => value !== null),
      });
      const sourceAfter = plan?.inputs.find(value => value.id === inputs.source.id);
      if (!plan || !sourceAfter || !basisCurrent(basis) || !live.model.commit(plan.elements, undefined, live.model.currentPageId)) return fail();
      // React can publish a status render before it publishes the document mutation.
      // This identity is only used to defer UI rejection, never to authorize an apply.
      preCommitProjection = live.model.elements;
      lastOwned = {
        scopeKey: live.scopeKey, toolKey: live.toolKey, inputKey: studioAutoColorWorkflowInputKey(basis.recipe),
        groupKey: basis.groupKey, sourceGroupKey: studioAutoColorWorkflowGroupKey(live.model, [inputs.source]), sourceAfter: snapshotStudioAutoColorImage(sourceAfter),
        hintsAfter: plan.inputs.filter(value => value.id !== sourceAfter.id).map(snapshotStudioAutoColorImage),
        outputs: plan.outputs.map(snapshotStudioAutoColorImage),
      };
      active = null;
      if (!options.automatic) live.model.setSelectedId(plan.selectedId);
      return { ok: true, owned: lastOwned };
    },
  };
}
