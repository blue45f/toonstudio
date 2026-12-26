import type { Mesh } from "three";
import type { DrawingFigure } from "./studio-mannequin-stage-descriptor";
import type { StudioStageInitialCamera } from "../bg3d/studio-bg3d-stage-import";
import {
  parseStudioWorkspaceRoute, studio2dSurfaceNavigationHref,
  type StudioWorkspaceLocationInput, type StudioWorkspaceRoute,
} from "../project/workspace-route";
import type { StudioMannequinMaterialPalette } from "./studio-mannequin-scene-materials";

type Point = readonly [number, number, number];
type View = Pick<StudioStageInitialCamera, "position" | "target" | "fovDegrees" | "sourceFrame">;

export interface MannequinStageSource {
  readonly bodies: readonly { readonly meshes: readonly Mesh[]; readonly figure: DrawingFigure }[];
  readonly palette: StudioMannequinMaterialPalette;
  readonly view: View;
}

export interface PosedStageFigure {
  readonly file: File;
  readonly center: Point;
  readonly height: number;
}

export interface MannequinStageHandoff {
  readonly id: string;
  readonly owner: string | null;
  readonly target: string;
  readonly figures: readonly PosedStageFigure[];
  readonly view: View;
}

// 계정과 원고가 같은 화면 전환 한 건만 허용한다. 주소나 브라우저 저장소에는 모델을 넣지 않는다.
let incoming: MannequinStageHandoff | null = null;

function scope(route: StudioWorkspaceRoute) {
  return JSON.stringify([route.projectId, route.documentId, route.draftId, route.workId, route.remixSourceWorkId]);
}

export function mannequinStageDestination(href: string) {
  if (!href.startsWith("/studio/")) return null;
  const route = parseStudioWorkspaceRoute(new URL(href, "https://studio.invalid"));
  if (!route.valid) return null;
  const next = studio2dSurfaceNavigationHref(route, "bg3d");
  const target = parseStudioWorkspaceRoute(new URL(next, "https://studio.invalid"));
  if (!target.valid || target.surface !== "bg3d" || scope(target) !== scope(route)) return null;
  return { href: next, target: scope(target) };
}

export function offerMannequinStage(handoff: MannequinStageHandoff) {
  incoming = handoff;
}

export function readMannequinStage(
  location: StudioWorkspaceLocationInput & { readonly state: unknown }, owner: string | null,
) {
  const state = location.state;
  if (!incoming || incoming.owner !== owner || !state || typeof state !== "object"
    || !("poseStageId" in state) || state.poseStageId !== incoming.id) return null;
  const route = parseStudioWorkspaceRoute(location);
  return route.valid && route.surface === "bg3d" && scope(route) === incoming.target ? incoming : null;
}

export function releaseMannequinStage(handoff: MannequinStageHandoff) {
  if (incoming === handoff) incoming = null;
}

export function isPendingMannequinStage(handoff: MannequinStageHandoff) {
  return incoming === handoff;
}

type MeasuredBody = { readonly bytes: ArrayBuffer; readonly min: Point; readonly max: Point };

export function posedStageFigures(bodies: readonly MeasuredBody[], view: View) {
  if (bodies.length < 1 || bodies.length > 2) throw new Error("pose-stage-empty");
  const floor = Math.min(...bodies.map(body => body.min[1]));
  const shifted = ([x, y, z]: Point): Point => [x, y - floor, z];
  const figures = bodies.map(({ bytes, min, max }, i): PosedStageFigure => {
    if (!bytes.byteLength || ![...min, ...max].every(Number.isFinite)
      || min[0] >= max[0] || min[1] >= max[1] || min[2] >= max[2]) {
      throw new Error("pose-stage-empty-bounds");
    }
    return {
      file: new File([bytes], i === 0 ? "figure.glb" : "partner.glb", { type: "model/gltf-binary" }),
      center: shifted([(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]),
      height: max[1] - min[1],
    };
  });
  return { figures, view: { ...view, position: shifted(view.position), target: shifted(view.target) } };
}
