import {
  parsePromoProject,
  PROMO_ENDING_SECONDS,
  PROMO_FPS,
  promoFrameCount,
  promoKaraokeVtt,
  promoMaxPanels,
  promoShotList,
  promoSrt,
  promoVtt,
} from "./promo-model";

import type { PromoProject } from "./promo-model";

/** Pin every Remotion package to the same version. The web app installs none of these. */
export const PROMO_REMOTION_VERSION = "4.0.545";
export interface PromoRenderSources {
  model: string;
  canvas: string;
  voiceStudioModel: string;
  voiceGenerationModel: string;
}
function extractMedia(src: string): { bytes: Uint8Array; extension: string } {
  const separator = src.indexOf(",");
  const mime = src.slice(5, src.indexOf(";"));
  const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/webm": "webm" };
  const extension = extensions[mime];
  if (!extension) throw new Error("지원하지 않는 미디어 형식이에요.");
  const binary = atob(src.slice(separator + 1));
  return { bytes: Uint8Array.from(binary, (char) => char.charCodeAt(0)), extension };
}
export function promoRemotionFiles(input: PromoProject, sources: PromoRenderSources): Record<string, string | Uint8Array> {
  const project = parsePromoProject(input);
  if (!project.panels.length) throw new Error("내보낼 컷이 없어요.");
  const files: Record<string, string | Uint8Array> = {};
  const panels = project.panels.map((panel, index) => {
    const media = extractMedia(panel.src);
    const path = `panel-${index + 1}.${media.extension}`;
    files[`public/${path}`] = media.bytes;
    if (panel.foregroundSrc) {
      const foreground = extractMedia(panel.foregroundSrc);
      const foregroundPath = `foreground-${index + 1}.${foreground.extension}`;
      files[`public/${foregroundPath}`] = foreground.bytes;
      return { ...panel, src: path, foregroundSrc: foregroundPath };
    }
    return { ...panel, src: path };
  });
  let audio: PromoProject["audio"] = null;
  if (project.audio) {
    const media = extractMedia(project.audio.src);
    const path = `bgm.${media.extension}`;
    files[`public/${path}`] = media.bytes;
    audio = { src: path, volume: project.audio.volume };
  }
  let voiceover = project.voiceover;
  if (voiceover) {
    const media = extractMedia(voiceover.src);
    const path = `narration.${media.extension}`;
    files[`public/${path}`] = media.bytes;
    voiceover = { ...voiceover, src: path };
  }
  files["project.json"] = JSON.stringify({ ...project, panels, audio, voiceover }, null, 2);
  files["captions.vtt"] = promoVtt(project);
  files["captions-karaoke.vtt"] = promoKaraokeVtt(project);
  files["shot-list.json"] = promoShotList(project);
  files["captions.srt"] = promoSrt(project);
  files["src/promo-model.ts"] = sources.model;
  files["src/promo-voice-studio-model.ts"] = sources.voiceStudioModel;
  files["src/promo-voice-generation.ts"] = sources.voiceGenerationModel;
  files["src/promo-canvas.ts"] = sources.canvas;
  files["package.json"] = JSON.stringify({
    name: "toonstudio-promo-render", private: true, version: "1.0.0",
    scripts: { studio: "remotion studio src/index.ts", render: "remotion render src/index.ts WebtoonPromo out/promo.mp4 --codec=h264 --crf=18 --pixel-format=yuv420p" },
    dependencies: { "@remotion/cli": PROMO_REMOTION_VERSION, remotion: PROMO_REMOTION_VERSION, react: "19.2.0", "react-dom": "19.2.0" },
    overrides: {
      "cross-spawn": "^7.1.0",
      "semver@^6.0.0": "^6.3.2",
      "semver@^7.0.0": "^7.8.6",
      "js-yaml@^4.0.0": "4.3.3",
      "@remotion/renderer": { ws: "8.23.4" },
    },
  }, null, 2);
  files["src/index.ts"] = 'import {registerRoot} from "remotion";\nimport {Root} from "./Root";\nregisterRoot(Root);\n';
  files["src/Root.tsx"] = `import React from "react";
import {Composition, staticFile} from "remotion";
import raw from "../project.json";
import {Promo} from "./Promo";
import {PROMO_FPS, promoFrameCount, promoSize, type PromoProject} from "./promo-model";
const input = raw as PromoProject;
const project = {...input, panels: input.panels.map(p => ({...p, src: staticFile(p.src), ...(p.foregroundSrc ? {foregroundSrc: staticFile(p.foregroundSrc)} : {})})), audio: input.audio ? {...input.audio, src: staticFile(input.audio.src)} : null, voiceover: input.voiceover ? {...input.voiceover, src: staticFile(input.voiceover.src)} : null};
const size = promoSize(project.ratio);
export const Root = () => <Composition id="WebtoonPromo" component={Promo} defaultProps={{project}} fps={PROMO_FPS} durationInFrames={promoFrameCount(project)} width={size.width} height={size.height} />;
`;
  files["src/Promo.tsx"] = `import React, {useEffect, useLayoutEffect, useRef, useState} from "react";
import {AbsoluteFill, Html5Audio, Sequence, cancelRender, continueRender, delayRender, useCurrentFrame, useVideoConfig} from "remotion";
import {drawPromoFrame, loadPromoImages, type PromoImages} from "./promo-canvas";
import {PROMO_FPS, promoMusicGain, promoVoiceGain, type PromoProject} from "./promo-model";
export const Promo = ({project}: {project: PromoProject}) => {
  const frame = useCurrentFrame();
  const {width, height, durationInFrames} = useVideoConfig();
  const voiceStart = Math.round((project.voiceover?.startSec ?? 0) * PROMO_FPS);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<PromoImages | null>(null);
  const [handle] = useState(() => delayRender("Load webtoon panels"));
  useEffect(() => {
    const controller = new AbortController();
    loadPromoImages(project, controller.signal).then(loaded => {
      if (controller.signal.aborted) return;
      setImages(loaded);
    }).catch(error => {if (!controller.signal.aborted) cancelRender(error);});
    return () => controller.abort();
  }, [project]);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !images) return;
    drawPromoFrame(ctx, project, images, frame, width, height);
    continueRender(handle);
  }, [project, images, frame, width, height, handle]);
  return <AbsoluteFill><canvas ref={canvas} width={width} height={height} />{project.audio ? <Html5Audio src={project.audio.src} loop loopVolumeCurveBehavior="extend" volume={f => promoMusicGain(project, f)} /> : null}{project.voiceover && voiceStart < durationInFrames ? <Sequence from={voiceStart} durationInFrames={Math.max(1, Math.min(durationInFrames - voiceStart, Math.ceil(project.voiceover.durationSec * PROMO_FPS)))} layout="none"><Html5Audio src={project.voiceover.src} volume={f => promoVoiceGain(project, f + voiceStart)} /></Sequence> : null}</AbsoluteFill>;
};
`;
  files["README.md"] = `# ToonStudio webtoon promo render kit

This is a real Remotion composition, not an MP4 file. Node.js 22+ and internet access for the initial dependency/browser installation are required.

1. Extract this ZIP into a new directory.
2. Run npm install.
3. Run npm run studio to preview, or npm run render to create out/promo.mp4 (H.264, 1080 short-side pixels, 30 fps).

This project renders ${project.seconds} seconds (${promoFrameCount(project)} frames at ${PROMO_FPS} fps). The final ${PROMO_ENDING_SECONDS}-second ending card is included in that length. This length allows at most ${promoMaxPanels(project.seconds)} cuts; src/promo-model.ts enforces the same limit as the editor.

The assets are local and the renderer does not call an AI service. The same frame renderer and timeline are used in ToonStudio's browser preview. A local system font with Korean coverage must be installed (for example Noto Sans CJK); line breaks can differ across operating systems.

This is motion-comic animation of supplied still images (camera moves, fades, captions), not generated character acting, lip sync, voice cloning or newly generated video frames. The ending card is included in the selected total duration. BGM is looped with a one-second fade at each end and ducked during the scheduled narration clip. Narration does not loop. Uploaded transparent foregrounds, transitions, procedural particles, focal crops and caption styling use the same renderer. The kit includes SRT, WebVTT and a frame-accurate generic shot-list JSON (not an editor-specific EDL).

Review the official Remotion license terms for your organization and use case before rendering or hosting a rendering service: https://www.remotion.dev/docs/license
No license purchase, cloud resource provisioning, external AI request, or payment is performed by exporting this ZIP. Rights to supplied artwork and audio remain the user's responsibility.

AI-assisted scene plans are editable suggestions based on the supplied text descriptions; the AI has not seen the images. This package contains original media: share it only with intended collaborators.
`;
  return files;
}
