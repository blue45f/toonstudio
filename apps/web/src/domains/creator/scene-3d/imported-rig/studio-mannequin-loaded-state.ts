import { normalizeStudioMannequinPerspective, type StudioMannequinPerspectiveSettings } from "../perspective/studio-mannequin-perspective-settings";
import { applyStudioMannequinBreathingParams } from ".././studio-mannequin-gesture-dynamics";
import { buildStudioMannequinSpec } from ".././studio-mannequin-model";
import { STUDIO_MANNEQUIN_FOV_DEFAULT_DEG } from ".././studio-mannequin-quad-view";
import { canonicalizeStudioMannequinRigState } from ".././studio-mannequin-poses";
import { hasActiveStudioMannequinSemanticContacts, retargetStudioMannequinSemanticPose } from ".././studio-mannequin-semantic-persistence";
import { type StudioMannequinPoseSemanticMeta } from ".././studio-pose-history";
import type { StudioMannequinHandState } from "../studio-mannequin-ecorche-anatomy";
import type { StudioMannequinBodyParams } from "../studio-mannequin-model";
import type { StudioMannequinPersistentPartner, StudioMannequinPersistentRigState, StudioMannequinPersistentState, StudioMannequinPose } from "../studio-mannequin-poses";
import type { StudioMannequinProjection, StudioMannequinSceneHandle } from "../studio-mannequin-scene";

type Ref<T> = { current: T };
type Contacts = NonNullable<StudioMannequinPersistentRigState["handContacts"]>;
type Contrapposto = NonNullable<StudioMannequinPersistentRigState["contrapposto"]> | null;
export interface StudioMannequinLoadedStateContext {
  readonly handsRef: Ref<StudioMannequinHandState>;
  readonly breathPhaseRef: Ref<number>;
  readonly projectionRef: Ref<StudioMannequinProjection>;
  readonly quadViewRef: Ref<boolean>;
  readonly cameraFovDegRef: Ref<number>;
  readonly perspectiveExaggerationRef?: Ref<StudioMannequinPerspectiveSettings>;
  readonly setPerspectiveExaggeration?: (value: StudioMannequinPerspectiveSettings) => void;
  readonly activeHandContactsRef: Ref<Contacts>;
  readonly activeContrappostoRef: Ref<Contrapposto>;
  readonly morphBaseParamsRef: Ref<StudioMannequinBodyParams | null>;
  readonly poseRef: Ref<StudioMannequinPose>;
  readonly duoPartnerRef: Ref<StudioMannequinPersistentPartner | null>;
  readonly stateRevisionRef: Ref<number>;
  readonly stateRef: Ref<StudioMannequinPersistentState>;
  readonly sceneRef: Ref<StudioMannequinSceneHandle | null>;
  readonly composePersistentState: (state: Pick<StudioMannequinPersistentState, "params" | "pose" | "rig">, partner: StudioMannequinPersistentPartner | null) => StudioMannequinPersistentState;
  readonly setProjection: (value: StudioMannequinProjection) => void;
  readonly setQuadView: (value: boolean) => void;
  readonly setCameraFovDeg: (value: number) => void;
  readonly restoreExpression: (value: NonNullable<StudioMannequinPersistentRigState["expression"]>) => void;
  readonly setActiveHandContacts: (value: Contacts) => void;
  readonly setActiveContrapposto: (value: Contrapposto) => void;
  readonly setParams: (value: StudioMannequinBodyParams) => void;
  readonly setPose: (value: StudioMannequinPose) => void;
  readonly restoreDuoPartner: (partner: StudioMannequinPersistentPartner | null, options: { userEdit: boolean }) => void;
}

/** 기존 정본 hydrate 본문을 그대로 분리해 새 모델 복원과 같은 commit 시점에 호출한다. */
export function applyStudioMannequinLoadedState(context: StudioMannequinLoadedStateContext, loaded: StudioMannequinPersistentState, userEdit = false) {
  const { handsRef, breathPhaseRef, projectionRef, quadViewRef, cameraFovDegRef, activeHandContactsRef,
    activeContrappostoRef, morphBaseParamsRef, poseRef, duoPartnerRef, stateRevisionRef, stateRef,
    sceneRef, composePersistentState, setProjection, setQuadView, setCameraFovDeg, setActiveHandContacts,
    setActiveContrapposto, setParams, setPose, restoreDuoPartner } = context;

      const rig = canonicalizeStudioMannequinRigState(loaded.rig);
      const nextProjection: StudioMannequinProjection = rig?.projection === "orthographic" ? "orthographic" : "perspective";
      const nextQuadView = rig?.quadView === true;
      const nextFov = rig?.cameraFovDeg ?? STUDIO_MANNEQUIN_FOV_DEFAULT_DEG;
      const nextHandContacts = rig?.handContacts ?? {};
      const nextContrapposto = rig?.contrapposto ?? null;
      const nextMeta: StudioMannequinPoseSemanticMeta = {
        ...(nextHandContacts.left || nextHandContacts.right ? { handContacts: nextHandContacts } : {}),
        ...(nextContrapposto ? { contrapposto: nextContrapposto } : {}),
      };
      // 두 인물은 상대와의 거리·시선에 맞춰 저장했다. 주인공만 재배치하면 접촉과 구도가 어긋난다.
      const nextPose = userEdit && !loaded.partner && !loaded.imported?.lead && hasActiveStudioMannequinSemanticContacts(nextMeta)
        ? retargetStudioMannequinSemanticPose(
            buildStudioMannequinSpec(applyStudioMannequinBreathingParams(loaded.params, breathPhaseRef.current), handsRef.current.fingerPose),
            loaded.pose,
            nextMeta,
            {},
          )
        : loaded.pose;

      projectionRef.current = nextProjection;
      quadViewRef.current = nextQuadView;
      cameraFovDegRef.current = nextFov;
      context.restoreExpression(rig?.expression ?? "calm");
      const perspective = normalizeStudioMannequinPerspective(rig?.perspectiveExaggeration);
      if (context.perspectiveExaggerationRef) context.perspectiveExaggerationRef.current = perspective;
      context.setPerspectiveExaggeration?.(perspective);
      activeHandContactsRef.current = nextHandContacts;
      activeContrappostoRef.current = nextContrapposto;
      morphBaseParamsRef.current = loaded.params;
      poseRef.current = nextPose;
      duoPartnerRef.current = loaded.partner ?? null;
      if (userEdit) stateRevisionRef.current += 1;
      stateRef.current = composePersistentState({ params: loaded.params, pose: nextPose, rig }, loaded.partner ?? null);
      setProjection(nextProjection);
      setQuadView(nextQuadView);
      setCameraFovDeg(nextFov);
      setActiveHandContacts(nextHandContacts);
      setActiveContrapposto(nextContrapposto);
      setParams(loaded.params);
      setPose(nextPose);
      sceneRef.current?.setProjection(nextProjection);
      sceneRef.current?.setQuadView?.(nextQuadView);
      sceneRef.current?.setCameraFovDeg?.(nextFov);
      sceneRef.current?.setPerspectiveExaggeration?.(perspective);
      restoreDuoPartner(loaded.partner ?? null, { userEdit });

}
