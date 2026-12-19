/**
 * 비선형 영상 편집기(DaVinci Resolve · Final Cut Pro · Adobe Premiere Pro · Avid) 직접 임포트용
 * Apple FCPXML v1.10(`.fcpxml` · 24fps 유리수 프레임 정밀도) 및 SMPTE CMX 3600 EDL(`.edl`) 직렬화 엔진.
 */
import {
  MOVIE_CAMERA_MOTION_LABELS,
  MOVIE_SFX_PRESET_LABELS,
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

const NLE_FPS = 24;

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function sanitizeEdlAsciiTitle(raw: string): string {
  const cleaned = raw.replace(/[\r\n\t]+/gu, " ").trim();
  return cleaned.slice(0, 64) || "TOONSTUDIO_STORY_ANIMATIC";
}

function resolveAspectDimensions(aspectRatio: StoryMovieTimelineState["aspectRatio"]): {
  readonly width: number;
  readonly height: number;
} {
  if (aspectRatio === "9:16") return { width: 1080, height: 1920 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

/** 프레임 인덱스(`0..N`, `24fps` 비드롭)를 표준 SMPTE 타임코드 `HH:MM:SS:FF`로 포맷한다. */
export function framesToSmpteTimecode24(totalFramesRaw: number): string {
  const totalFrames = Math.max(0, Math.round(totalFramesRaw));
  const ff = totalFrames % NLE_FPS;
  const totalSeconds = Math.floor(totalFrames / NLE_FPS);
  const ss = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mm = totalMinutes % 60;
  const hh = Math.floor(totalMinutes / 60) % 24;
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

/**
 * 무비 타임라인을 Final Cut Pro / DaVinci Resolve 표준 FCPXML v1.10 문서로 직렬화한다.
 * 모든 시간 값은 부동소수 오차가 없는 `N/24s` 유리수 프레임 표기를 사용한다.
 */
export function buildMovieTimelineFcpxml(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): string {
  const safeTitle = escapeXml(projectTitle.trim() || "ToonStudio Story Animatic");
  const dims = resolveAspectDimensions(timeline.aspectRatio);

  let cursorFrames = 0;
  const assetResources: string[] = [];
  const spineItems: string[] = [];

  timeline.clips.forEach((clip, idx) => {
    const durSec = effectiveClipDurationSec(clip);
    const durFrames = Math.max(6, Math.round(durSec * NLE_FPS));
    const resId = `r${idx + 2}`;
    const safeClipName = escapeXml(clip.labelKo || `Cut_${idx + 1}`);
    const fileSlug = `cut-${String(idx + 1).padStart(3, "0")}.png`;

    assetResources.push(
      `    <asset id="${resId}" name="${safeClipName}" start="0s" duration="${durFrames}/24s" hasVideo="1" format="r1">` +
        `<media-rep kind="original-media" src="file://./renders/${fileSlug}"/></asset>`,
    );

    const noteParts = [
      `카메라: ${MOVIE_CAMERA_MOTION_LABELS[clip.cameraMotion] ?? "고정 샷"}`,
      clip.sfxPresetId !== "none"
        ? `음향: ${MOVIE_SFX_PRESET_LABELS[clip.sfxPresetId] ?? "효과음"}`
        : "",
      clip.cutSubtitleKo.trim() ? `대사: ${clip.cutSubtitleKo.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    const markersXml =
      idx === 0
        ? timeline.globalSubtitles
            .map((gsub) => {
              const mStart = Math.max(0, Math.round(gsub.startSec * NLE_FPS));
              const mDur = Math.max(6, Math.round((gsub.endSec - gsub.startSec) * NLE_FPS));
              return `\n              <chapter-marker start="${mStart}/24s" duration="${mDur}/24s" value="${escapeXml(gsub.textKo)}"/>`;
            })
            .join("")
        : "";

    spineItems.push(
      `            <asset-clip ref="${resId}" offset="${cursorFrames}/24s" name="${safeClipName}" start="0s" duration="${durFrames}/24s" format="r1">` +
        (noteParts ? `\n              <note>${escapeXml(noteParts)}</note>` : "") +
        markersXml +
        `\n            </asset-clip>`,
    );

    cursorFrames += durFrames;
  });

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE fcpxml>`,
    `<fcpxml version="1.10">`,
    `  <resources>`,
    `    <format id="r1" name="FFVideoFormatRate24" frameDuration="1/24s" width="${dims.width}" height="${dims.height}"/>`,
    ...assetResources,
    `  </resources>`,
    `  <library>`,
    `    <event name="${safeTitle}">`,
    `      <project name="${safeTitle}">`,
    `        <sequence format="r1" duration="${cursorFrames}/24s" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    `          <spine>`,
    ...spineItems,
    `          </spine>`,
    `        </sequence>`,
    `      </project>`,
    `    </event>`,
    `  </library>`,
    `</fcpxml>`,
  ].join("\n");
}

/**
 * 무비 타임라인을 Adobe Premiere Pro · DaVinci Resolve · Avid 호환 SMPTE 24fps CMX 3600 EDL(`.edl`)로 직렬화한다.
 */
export function buildMovieTimelineCmx3600Edl(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
): string {
  const lines: string[] = [
    `TITLE: ${sanitizeEdlAsciiTitle(projectTitle)}`,
    `FCM: NON-DROP FRAME`,
    "",
  ];

  // 표준 방송·편집 마스터 시작 타임코드 01:00:00:00 (86,400 프레임 @ 24fps)
  let recordCursorFrames = 24 * 3600;

  timeline.clips.forEach((clip, idx) => {
    const eventNum = String(idx + 1).padStart(3, "0");
    const durFrames = Math.max(6, Math.round(effectiveClipDurationSec(clip) * NLE_FPS));
    const srcIn = framesToSmpteTimecode24(0);
    const srcOut = framesToSmpteTimecode24(durFrames);
    const recIn = framesToSmpteTimecode24(recordCursorFrames);
    const recOut = framesToSmpteTimecode24(recordCursorFrames + durFrames);
    recordCursorFrames += durFrames;

    const editKind = clip.fadeIn && idx > 0 ? "D    008" : "C       ";
    lines.push(`${eventNum}  AX       V     ${editKind} ${srcIn} ${srcOut} ${recIn} ${recOut}`);
    lines.push(`* FROM CLIP NAME: cut-${String(idx + 1).padStart(3, "0")}.png (${sanitizeEdlAsciiTitle(clip.labelKo)})`);
    lines.push(
      `* CAMERA_MOTION: ${MOVIE_CAMERA_MOTION_LABELS[clip.cameraMotion] ?? "고정 샷"} | SPEED: ${clip.speed}x`,
    );
    if (clip.cutSubtitleKo.trim()) {
      lines.push(`* DIALOGUE: ${sanitizeEdlAsciiTitle(clip.cutSubtitleKo)}`);
    }
    if (clip.sfxPresetId !== "none") {
      lines.push(`* AUDIO_CUE: ${MOVIE_SFX_PRESET_LABELS[clip.sfxPresetId] ?? clip.sfxPresetId}`);
    }
    lines.push("");
  });

  return lines.join("\n").trimEnd();
}
