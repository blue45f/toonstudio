import "./story-native-stage-i18n";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useT, translateNow } from "@/shared/lib/i18n";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { createDefaultStudioBg3dSceneDocument } from "../../contracts/studio-bg3d-scene-document";
import { createStudioShared3dSceneSession } from "../../workspace/shared-3d-scene-bridge";
import { assertStoryNativeStageAccess } from "./story-native-stage-reference";
import { captureStoryNativeStage, createStoryNativeStageActor, storyNativeStageModelIdentity } from "./story-native-stage-capture";
import { readStoryNativeStage, saveStoryNativeStage } from "./story-native-stage-store";
import { measureStoryNativeStageSupport, placeStoryNativeStageOnSupport } from "./story-native-stage-support";
import type { StudioBackground3DInsertResult, StudioVrmPoserInsertResult } from "../../scene-3d/studio-3d-insert-contract";
import type { StudioShared3dCharacterStageTransform } from "../../workspace/shared-3d-scene-bridge";
import type { StoryNativeStageActor, StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { StoryNativeStageControlProps } from "./StoryNativeStageControl";

const Poser = lazyRetry(() => import("../../vrm/StudioVrmPoser").then((module) => ({ default: module.StudioVrmPoser })), "StoryNativeStagePoser");
const Background = lazyRetry(() => import("../../bg3d/StudioBackground3D").then((module) => ({ default: module.StudioBackground3D })), "StoryNativeStageBackground");
const noBatchRecovery = async () => false;
const button = "min-h-11 rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50";
const initialPlacements: readonly [StudioShared3dCharacterStageTransform, StudioShared3dCharacterStageTransform] = [
  { position: [-0.65, 0, 0], rotationY: 0 }, { position: [0.65, 0, 0], rotationY: 0 },
];

/** 실제 포저·BG3D의 onInsert 결과만 받아들인다. 임시 모델이나 SVG 캡처는 만들지 않는다. */
export function StoryNativeStageWorkbench(props: StoryNativeStageControlProps & { readonly onClose: () => void }) {
  const t = useT();
  const latest = useRef(props); latest.current = props;
  const operation = useRef<AbortController | null>(null);
  const backgroundRevision = useRef<string | undefined>(undefined);
  const pendingCapture = useRef<AbortController | null>(null);
  const [actors, setActors] = useState<readonly [StoryNativeStageActor | null, StoryNativeStageActor | null]>([null, null]);
  const [placements, setPlacements] = useState(initialPlacements);
  const [snapshot, setSnapshot] = useState<StoryNativeStageSnapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [poserIndex, setPoserIndex] = useState<0 | 1 | null>(null);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [supportNode, setSupportNode] = useState("");
  const [supportActor, setSupportActor] = useState<0 | 1>(0);
  const [contactOffset, setContactOffset] = useState(0);
  const scopeKey = JSON.stringify(props.scope);
  const referenceKey = props.reference?.recordHash ?? "";
  const background = useMemo(() => snapshot?.record.background ?? createDefaultStudioBg3dSceneDocument(), [snapshot]);
  const session = useMemo(() => createStudioShared3dSceneSession(actors.flatMap((actor, index) => actor
    ? [{ elementId: actor.elementId, label: actor.label, scene: actor.scene, stageTransform: placements[index] }] : [])), [actors, placements]);
  const distinct = actors[0] !== null && actors[1] !== null && storyNativeStageModelIdentity(actors[0]) !== storyNativeStageModelIdentity(actors[1]);
  const nativeOpen = poserIndex !== null || backgroundOpen;
  const busy = status === "loading" || status === "saving" || props.disabled === true;
  const supportPlacement = placements[supportActor];
  const support = useMemo(() => measureStoryNativeStageSupport(background, supportNode, supportPlacement.position[0], supportPlacement.position[2]), [background, supportNode, supportPlacement]);

  useEffect(() => {
    const controller = new AbortController(); operation.current = controller;
    const authScope = captureStudioComicAuthScope();
    const releaseAuth = abortOnStudioComicAuthScopeChange(authScope, controller);
    const current = () => operation.current === controller && !controller.signal.aborted
      && studioComicAuthScopeIsCurrent(authScope) && JSON.stringify(latest.current.scope) === scopeKey && latest.current.current() && !latest.current.disabled;
    const load = async () => {
      setStatus("loading"); setError(null);
      try {
        const reference = latest.current.reference;
        if (reference) {
          const saved = await readStoryNativeStage(latest.current.scope, reference, { signal: controller.signal, current });
          if (!current()) return;
          setSnapshot(saved); setActors(saved.record.actors);
          setPlacements([saved.record.placements[0].transform, saved.record.placements[1].transform]);
        } else { setSnapshot(null); setActors([null, null]); setPlacements(initialPlacements); }
        if (current()) setStatus("ready");
      } catch (cause) {
        if (!controller.signal.aborted) { setError(cause instanceof Error ? cause.message : String(cause)); setStatus("error"); }
      }
    };
    void load();
    return () => { releaseAuth(); controller.abort(); if (operation.current === controller) operation.current = null; };
  }, [scopeKey, referenceKey, retry, props.disabled]);

  function access() {
    const controller = operation.current;
    if (!controller) throw new Error(translateNow("storyNativeStage.reopenCurrentPanel"));
    return { signal: controller.signal, current: () => operation.current === controller && !controller.signal.aborted
      && JSON.stringify(latest.current.scope) === scopeKey && latest.current.current() && !latest.current.disabled };
  }

  function acceptActor(index: 0 | 1, result: StudioVrmPoserInsertResult): boolean {
    try {
      assertStoryNativeStageAccess(access());
      const actor = createStoryNativeStageActor(`story-actor-${index + 1}`, index === 0 ? t("storyNativeStage.characterA") : t("storyNativeStage.characterB"), result);
      const next: [StoryNativeStageActor | null, StoryNativeStageActor | null] = [...actors]; next[index] = actor;
      setActors(next); setError(null); setPoserIndex(null); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return false; }
  }

  async function acceptBackground(result: StudioBackground3DInsertResult): Promise<boolean> {
    const first = actors[0], second = actors[1];
    if (!first || !second) return false;
    const captureOperation = operation.current;
    try {
      const parentAccess = access(), expectedRevision = backgroundRevision.current;
      pendingCapture.current = captureOperation;
      const request = { ...parentAccess, current: () => parentAccess.current() && latest.current.revision === expectedRevision };
      assertStoryNativeStageAccess(request);
      setStatus("saving"); setError(null);
      const captured = captureStoryNativeStage({ scope: props.scope, actors: [first, second], result });
      const saved = await saveStoryNativeStage(captured, request);
      assertStoryNativeStageAccess(request);
      const accepted = await latest.current.onCommit(saved, expectedRevision, parentAccess.current);
      if (!accepted) throw new Error(translateNow("storyNativeStage.storyChanged"));
      if (JSON.stringify(latest.current.scope) === scopeKey && pendingCapture.current === captureOperation) {
        pendingCapture.current = null;
        setSnapshot(saved); setPlacements([saved.record.placements[0].transform, saved.record.placements[1].transform]);
        setBackgroundOpen(false); setStatus("ready");
      }
      return true;
    } catch (cause) {
      if (operation.current === captureOperation && captureOperation && !captureOperation.signal.aborted) {
        setError(cause instanceof Error ? cause.message : String(cause)); setStatus("error");
      }
      return false;
    } finally { if (pendingCapture.current === captureOperation) pendingCapture.current = null; }
  }

  function closeBackground() {
    if (pendingCapture.current) {
      pendingCapture.current.abort(); pendingCapture.current = null;
      setStatus("ready"); setRetry((value) => value + 1);
    }
    setBackgroundOpen(false);
  }

  function updatePlacement(index: 0 | 1, axis: 0 | 1 | 2, value: number) {
    if (!Number.isFinite(value) || value < -10 || value > 10) return;
    const next: [StudioShared3dCharacterStageTransform, StudioShared3dCharacterStageTransform] = [...placements];
    const position: [number, number, number] = [...next[index].position]; position[axis] = value;
    next[index] = { ...next[index], position }; setPlacements(next);
  }

  return <section data-testid="story-native-stage-workbench" className="space-y-3 rounded-xl border border-line p-3 [word-break:keep-all]">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t("storyNativeStage.sharedScene")}</h3>
      <button type="button" className={button} disabled={nativeOpen || status === "saving"} onClick={props.onClose}>{t("storyNativeStage.close")}</button></div>
    {status === "loading" && <p role="status">{t("storyNativeStage.loadingSources")}</p>}
    {status === "saving" && <p role="status">{t("storyNativeStage.savingSources")}</p>}
    {error && <div role="alert" className="space-y-2"><p>{error}</p><button type="button" className={button} disabled={nativeOpen || status === "saving"}
      onClick={() => setRetry((value) => value + 1)}>{t("storyNativeStage.reloadSources")}</button></div>}
    <div className="grid gap-3 sm:grid-cols-2">{([0, 1] as const).map((index) => <fieldset key={index} disabled={busy || nativeOpen} className="min-w-0 space-y-2 rounded-lg border border-line p-3">
      <legend>{index === 0 ? t("storyNativeStage.characterA") : t("storyNativeStage.characterB")}</legend>
      {actors[index] && <img src={actors[index].preview.dataUrl} alt={actors[index].label} className="h-32 w-full object-contain" />}
      <button type="button" data-testid={`story-native-stage-actor-${index + 1}`} className={button} onClick={() => setPoserIndex(index)}>{t("storyNativeStage.openPoser")}</button>
      <div className="grid grid-cols-3 gap-2">{([0, 1, 2] as const).map((axis) => <label key={axis} className="text-sm">{["X", "Y", "Z"][axis]}
        <input className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2" aria-label={`${index === 0 ? "A" : "B"} ${["X", "Y", "Z"][axis]}`}
          type="number" min={-10} max={10} step={0.01} value={placements[index].position[axis]} onChange={(event) => updatePlacement(index, axis, event.currentTarget.valueAsNumber)} /></label>)}</div>
    </fieldset>)}</div>
    {!distinct && actors[0] && actors[1] && <p role="status">{t("storyNativeStage.distinctModels")}</p>}
    <fieldset disabled={busy || nativeOpen} className="space-y-2 rounded-lg border border-line p-3">
      <legend>{t("storyNativeStage.selectedSurfaceHeight")}</legend>
      <p className="text-sm">{t("storyNativeStage.supportInstructions")}</p>
      <div className="flex flex-wrap gap-2">
        <label>{t("storyNativeStage.backgroundPrimitive")}<select aria-label={t("storyNativeStage.backgroundPrimitive")} className={button} value={supportNode} onChange={(event) => setSupportNode(event.target.value)}>
          <option value="">{t("storyNativeStage.selectPrimitive")}</option>{background.nodes.filter((node) => node.kind === "primitive").map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
        <label>{t("storyNativeStage.character")}<select className={button} value={supportActor} onChange={(event) => setSupportActor(event.target.value === "1" ? 1 : 0)}><option value={0}>A</option><option value={1}>B</option></select></label>
        <label>{t("storyNativeStage.contactHeight")}<input className={`${button} w-28 bg-panel`} type="number" min={-10} max={10} step={0.01} value={contactOffset} onChange={(event) => { if (Number.isFinite(event.currentTarget.valueAsNumber)) setContactOffset(event.currentTarget.valueAsNumber); }} /></label>
      </div>
      <output data-testid="story-native-stage-support-height">{support ? `${support.point[1].toFixed(3)} m` : t("storyNativeStage.noSurface")}</output>
      <button type="button" className={button} disabled={!support} onClick={() => {
        if (!support) return;
        const next = placeStoryNativeStageOnSupport(placements[supportActor], support, contactOffset);
        if (!next) return;
        setPlacements(supportActor === 0 ? [next, placements[1]] : [placements[0], next]);
      }}>{t("storyNativeStage.useHeight")}</button>
    </fieldset>
    <button type="button" data-testid="story-native-stage-background" className={button} disabled={busy || nativeOpen || !distinct || session.characters.length !== 2}
      onClick={() => { backgroundRevision.current = props.revision; setBackgroundOpen(true); }}>{t("storyNativeStage.editTogether")}</button>
    {snapshot && <p data-testid="story-native-stage-receipt" className="text-sm">{t("storyNativeStage.savedOriginalSize")}: {snapshot.reference.width} × {snapshot.reference.height}</p>}
    <Suspense fallback={<p role="status">{t("storyNativeStage.loadingNativeSurface")}</p>}>
      {poserIndex !== null && <Poser open onClose={() => setPoserIndex(null)} initialScene={actors[poserIndex]?.scene}
        initialDataUrl={actors[poserIndex]?.preview.dataUrl} onInsert={(result) => acceptActor(poserIndex, result)} />}
      {backgroundOpen && <Background open initialScene={background} initialDataUrl={snapshot?.record.composite.dataUrl}
        sharedSceneSession={session} sharedStageSessionScopeKey={`story-native:${scopeKey}`} recoveryScope={null} validateRecoveryAccess={noBatchRecovery}
        sixPassLtUnavailableReason={t("storyNativeStage.fullPngNotice")}
        operation="insert" onClose={closeBackground} onInsert={acceptBackground} />}
    </Suspense>
  </section>;
}
