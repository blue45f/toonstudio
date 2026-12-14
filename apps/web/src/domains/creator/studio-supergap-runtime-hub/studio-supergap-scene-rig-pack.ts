/**
 * 장면·원근·리깅·연출 도메인 지연 팩.
 */
import * as m0 from "../wasm64-wave75-pose-to-fold-multiview-guide";
import * as m1 from "../wasm64-wave81-sketch-to-parametric-scene-lift";
import * as m2 from "../wasm64-wave95-spatial-parallax-depth-theater";
import * as m3 from "../wasm64-wave96-script-to-camera-blocking-solver";
import * as m4 from "../wasm64-wave97-voice-lipsync-viseme-cut-rig";
import * as m5 from "../wasm64-wave103-perspective-crowd-and-foliage-scatter-engine";
import * as m6 from "../wasm64-wave105-action-speedline-impact-fx-engine";
import * as m7 from "../wasm64-wave106-character-turnaround-rig-and-expression-sheet";
import * as m8 from "../wasm64-wave113-3d-background-npr-line-and-gi-bake-solver";
import * as m9 from "../wasm64-wave118-anatomy-foreshortening-and-silhouette-solver";
import * as m10 from "../wasm64-wave121-xpbd-cloth-hair-wind-pose-baker";
import * as m11 from "../wasm64-wave122-cinematic-lens-optics-and-bokeh-pipeline";
import * as m12 from "../wasm64-wave125-eyeline-180-rule-and-screen-direction-solver";
import * as m13 from "../wasm64-wave133-atmospheric-depth-weather-and-particle-field";
import * as m14 from "../wasm64-wave135-three-point-perspective-grid-and-subdivision-engine";
import * as m15 from "../wasm64-wave141-multi-cut-sun-ephemeris-and-shadow-angle-auditor";
import * as m16 from "../wasm64-wave145-action-hitstop-smear-and-motion-arc-solver";
import * as m17 from "../wasm64-wave147-hand-21joint-grasp-and-occlusion-solver";
import * as m18 from "../wasm64-wave151-procedural-cityscape-night-window-and-neon-harmony";
import * as m19 from "../wasm64-wave153-facial-expression-facs-blender-and-tone-auditor";
import * as m20 from "../wasm64-wave157-shot-framing-rule-of-thirds-and-focal-compression-director";
import * as m21 from "../wasm64-wave159-2d-arap-cage-pose-tweak-deformer";

export const SCENE_RIG_DIAGNOSTIC_MODULES = {
  "../wasm64-wave75-pose-to-fold-multiview-guide": m0,
  "../wasm64-wave81-sketch-to-parametric-scene-lift": m1,
  "../wasm64-wave95-spatial-parallax-depth-theater": m2,
  "../wasm64-wave96-script-to-camera-blocking-solver": m3,
  "../wasm64-wave97-voice-lipsync-viseme-cut-rig": m4,
  "../wasm64-wave103-perspective-crowd-and-foliage-scatter-engine": m5,
  "../wasm64-wave105-action-speedline-impact-fx-engine": m6,
  "../wasm64-wave106-character-turnaround-rig-and-expression-sheet": m7,
  "../wasm64-wave113-3d-background-npr-line-and-gi-bake-solver": m8,
  "../wasm64-wave118-anatomy-foreshortening-and-silhouette-solver": m9,
  "../wasm64-wave121-xpbd-cloth-hair-wind-pose-baker": m10,
  "../wasm64-wave122-cinematic-lens-optics-and-bokeh-pipeline": m11,
  "../wasm64-wave125-eyeline-180-rule-and-screen-direction-solver": m12,
  "../wasm64-wave133-atmospheric-depth-weather-and-particle-field": m13,
  "../wasm64-wave135-three-point-perspective-grid-and-subdivision-engine": m14,
  "../wasm64-wave141-multi-cut-sun-ephemeris-and-shadow-angle-auditor": m15,
  "../wasm64-wave145-action-hitstop-smear-and-motion-arc-solver": m16,
  "../wasm64-wave147-hand-21joint-grasp-and-occlusion-solver": m17,
  "../wasm64-wave151-procedural-cityscape-night-window-and-neon-harmony": m18,
  "../wasm64-wave153-facial-expression-facs-blender-and-tone-auditor": m19,
  "../wasm64-wave157-shot-framing-rule-of-thirds-and-focal-compression-director": m20,
  "../wasm64-wave159-2d-arap-cage-pose-tweak-deformer": m21,
} as const;
