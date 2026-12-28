import type { EasyComicFormatId, EasyComicPanel, EasyComicProject } from "./easy-comic-catalog";
import { getEasyComicFormat } from "./easy-comic-catalog";
import { assertEasyComicVisualDialogueFits, renderComicPanelSvg } from "./easy-comic-svg-renderer";

/** 웹툰 예고편 제작실(/showcase/promo)로 이어지는 안전한 링크를 생성한다. */
export function buildPromoHandoffUrl(project: EasyComicProject): string {
  const emotion = project.panels[0]?.emotion ?? "warmth";
  const hook =
    emotion === "shock" || emotion === "tension"
      ? "cliffhanger-0to3s"
      : emotion === "anger"
        ? "action-beat-drop"
        : emotion === "flutter"
          ? "character-voice-tease"
          : "worldview-lore-reveal";
  const params = new URLSearchParams({
    hook,
    quality: "1080",
    source: "easy-comic",
    title: project.title,
    panels: String(project.panels.length),
  });
  return `/showcase/promo?${params.toString()}`;
}

export const PENDING_EASY_COMIC_HANDOFF_KEY = "toonstudio.easy-comic.pending-handoff.v1";

export interface EasyComicProHandoffPanelSeed {
  readonly panelNumber: number;
  readonly shotAngle: string;
  readonly backgroundId: string;
  readonly speakerSlot: string;
  readonly expressionId: string;
  readonly poseId: string;
  readonly dialogueText: string;
  readonly sfxText: string;
}

export interface EasyComicProHandoffSnapshot {
  readonly title: string;
  readonly formatId: EasyComicFormatId;
  readonly studioPreset: string;
  readonly scriptText: string;
  readonly cutCount: number;
  readonly dialogueCount: number;
  readonly panels: readonly EasyComicProHandoffPanelSeed[];
  readonly stagedAtIso: string;
}

/** 쉬운 웹툰 콘티(컷·대사·효과음)를 세션 스토리지에 직렬화해 프로 에디터로 인계한다. */
export function stageEasyComicProHandoff(
  project: EasyComicProject,
  storage?: Storage | null,
): EasyComicProHandoffSnapshot {
  const format = getEasyComicFormat(project.formatId);
  const panels: EasyComicProHandoffPanelSeed[] = project.panels.map((panel, index) => {
    const primaryCast =
      panel.cast.find((c) => c.slot === panel.bubble.speakerSlot) ?? panel.cast[0];
    return {
      panelNumber: index + 1,
      shotAngle: panel.shotAngle,
      backgroundId: panel.backgroundId,
      speakerSlot: panel.bubble.speakerSlot,
      expressionId: primaryCast?.expression ?? "neutral",
      poseId: primaryCast?.pose ?? "stand",
      dialogueText: panel.bubble.text.trim(),
      sfxText: panel.sfxText.trim(),
    };
  });
  const dialogueCount = panels.filter((p) => p.dialogueText.length > 0).length;
  const scriptText = project.panels
    .map((panel, index) => {
      const seed = panels[index]!;
      const lines = [`[컷 ${index + 1} - ${seed.shotAngle} · ${seed.backgroundId} · ${seed.expressionId}]`];
      if (panel.caption.trim()) lines.push(`지문: ${panel.caption.trim()}`);
      if (seed.dialogueText) lines.push(`${seed.speakerSlot}: ${seed.dialogueText}`);
      if (seed.sfxText) lines.push(`효과음: ${seed.sfxText}`);
      return lines.join("\n");
    })
    .join("\n\n");
  const snapshot: EasyComicProHandoffSnapshot = Object.freeze({
    title: project.title,
    formatId: project.formatId,
    studioPreset: format.studioPreset,
    scriptText,
    cutCount: project.panels.length,
    dialogueCount,
    panels: Object.freeze(panels.map((p) => Object.freeze(p))),
    stagedAtIso: new Date().toISOString(),
  });
  try {
    const targetStorage = storage ?? (typeof window !== "undefined" ? window.sessionStorage : null);
    targetStorage?.setItem(PENDING_EASY_COMIC_HANDOFF_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private-mode restrictions; URL metadata still survives.
  }
  return snapshot;
}

/** 대기 중인 쉬운 웹툰 인계 스냅샷을 1회 읽고 소비(삭제)한다. */
export function consumeEasyComicProHandoff(storage?: Storage | null): EasyComicProHandoffSnapshot | null {
  try {
    const targetStorage = storage ?? (typeof window !== "undefined" ? window.sessionStorage : null);
    const raw = targetStorage?.getItem(PENDING_EASY_COMIC_HANDOFF_KEY);
    if (!raw) return null;
    targetStorage?.removeItem(PENDING_EASY_COMIC_HANDOFF_KEY);
    const parsed = JSON.parse(raw) as Partial<EasyComicProHandoffSnapshot>;
    if (!parsed || typeof parsed.scriptText !== "string" || typeof parsed.cutCount !== "number") return null;
    return {
      title: typeof parsed.title === "string" ? parsed.title : "쉬운 웹툰 초안",
      formatId: (parsed.formatId ?? "vertical-webtoon") as EasyComicFormatId,
      studioPreset: typeof parsed.studioPreset === "string" ? parsed.studioPreset : "webtoon-standard",
      scriptText: parsed.scriptText,
      cutCount: parsed.cutCount,
      dialogueCount: typeof parsed.dialogueCount === "number" ? parsed.dialogueCount : 0,
      panels: Array.isArray(parsed.panels) ? parsed.panels : [],
      stagedAtIso: typeof parsed.stagedAtIso === "string" ? parsed.stagedAtIso : "",
    };
  } catch {
    return null;
  }
}

export const PENDING_MOTION_SEED_STORAGE_KEY = "toonstudio:pending-motion-timeline-seed";
export const PENDING_MOTION_SEED_EVENT_NAME = "toonstudio:pending-motion-timeline-seed-updated";

function mapEasyEmotionToMotionMood(emotion: EasyComicPanel["emotion"]): {
  readonly mood: "battle" | "tension" | "romance" | "daily" | "sad" | "mystery" | "comedy" | "horror";
  readonly camera: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "shake" | "static";
  readonly transition: "cut" | "fade" | "wipe-left" | "blur" | "flash";
} {
  switch (emotion) {
    case "shock":
      return { mood: "tension", camera: "zoom-in", transition: "flash" };
    case "anger":
      return { mood: "battle", camera: "shake", transition: "flash" };
    case "tension":
      return { mood: "mystery", camera: "zoom-in", transition: "cut" };
    case "flutter":
      return { mood: "romance", camera: "pan-right", transition: "fade" };
    case "comic":
      return { mood: "comedy", camera: "zoom-out", transition: "wipe-left" };
    case "warmth":
    default:
      return { mood: "daily", camera: "pan-left", transition: "fade" };
  }
}

/** 쉬운 웹툰 컷을 SVG 프레임+카메라 무브+BGM+SFX가 포함된 모션 웹툰 시드(/studio/motion-webtoon)로 직결한다. */
export function stageEasyComicMotionSeed(
  project: EasyComicProject,
  assetDataUrls: Readonly<Record<string, string>> = {},
): Record<string, unknown> {
  assertEasyComicVisualDialogueFits(project);
  const stagedAtIso = new Date().toISOString();
  const characters = project.characters.map((ch, idx) => ({
    id: ch.id,
    nameKo: ch.name,
    nameEn: ch.name,
    presetId: idx % 2 === 0 ? "hero-bright" : "warm-mentor",
  }));
  const srtLines: string[] = [];
  let cursorSec = 0;

  const cuts = project.panels.map((panel, index) => {
    const dir = mapEasyEmotionToMotionMood(panel.emotion);
    const durationSeconds = panel.emotion === "shock" || panel.emotion === "anger" ? 4 : 5;
    const svg = renderComicPanelSvg(panel, project.characters, project.formatId, index + 1, { assetDataUrls });
    const imageUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    const primaryCast =
      panel.cast.find((c) => c.slot === panel.bubble.speakerSlot) ?? panel.cast[0];
    const speakerId = primaryCast?.characterId ?? characters[0]?.id ?? "easy-speaker";
    const dialogueText = panel.bubble.text.trim();
    const dialogues = dialogueText
      ? [{ id: `easy-dlg-${panel.id}`, text: dialogueText, characterId: speakerId, startOffsetSeconds: 0.6 }]
      : [];

    if (dialogueText) {
      const startSec = cursorSec + 0.6;
      const endSec = Math.min(cursorSec + durationSeconds, startSec + 3.2);
      const fmtSrt = (sec: number) => {
        const s = Math.max(0, sec);
        const mm = String(Math.floor(s / 60)).padStart(2, "0");
        const ss = String(Math.floor(s % 60)).padStart(2, "0");
        const ms = String(Math.round((s % 1) * 1000)).padStart(3, "0");
        return `00:${mm}:${ss},${ms}`;
      };
      srtLines.push(`${srtLines.length + 1}\n${fmtSrt(startSec)} --> ${fmtSrt(endSec)}\n${dialogueText}`);
    }
    cursorSec += durationSeconds;

    return {
      id: `easy-motion-cut-${index + 1}`,
      imageUrl,
      altKo: `컷 ${index + 1} · ${panel.shotAngle}`,
      altEn: `Cut ${index + 1} (${panel.shotAngle})`,
      direction: {
        cameraMove: dir.camera,
        durationSeconds,
        intensity: panel.emotion === "shock" || panel.emotion === "anger" ? 0.72 : 0.45,
        easing: "ease-in-out",
      },
      transitionIn: dir.transition,
      bgm: {
        sceneMood: dir.mood,
        crossfadeSeconds: 1.5,
        ...(dialogues.length > 0 ? { duckingDb: -4 } : {}),
      },
      dialogues,
      ...(panel.sfxText.trim() ? { sfxCues: [{ kind: "whoosh", atSeconds: 0.2 }] } : {}),
    };
  });

  const payload = {
    seedId: `easy-comic-motion-${Date.now()}`,
    packetId: project.id,
    sourceTitleKo: project.title,
    lensIndexTag: "EASY",
    lensAngleKo: "쉬운 웹툰 직결",
    cutCountOption: (project.panels.length <= 3 ? 3 : 4) as 3 | 4,
    episode: {
      id: `motion-${project.id}`,
      titleKo: `${project.title} (모션 웹툰)`,
      titleEn: `${project.title} (Motion)`,
      characters,
      cuts,
    },
    srtCaptionsKo: srtLines.join("\n\n"),
    totalDurationSeconds: cursorSec,
    transitionBridgeCount: Math.max(0, cuts.length - 1),
    sfxCueCount: cuts.filter((c) => Array.isArray(c.sfxCues) && c.sfxCues.length > 0).length,
    cutMetas: cuts.map((_, idx) => ({
      cutNumber: idx + 1,
      beatRoleKo: `컷 ${idx + 1}`,
      cameraShotCode: "MS",
      dwellSeconds: idx === 0 ? 4 : 5,
    })),
    stagedAtIso,
  };

  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(PENDING_MOTION_SEED_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // 저장소 제한 환경에서도 CustomEvent로 즉시 전달 시도
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(PENDING_MOTION_SEED_EVENT_NAME, { detail: payload }));
  }
  return payload;
}

/** 전문 웹툰 에디터(/studio/new)로 넘기는 핸드오프 링크를 생성한다. */
export function buildProStudioHandoffUrl(project: EasyComicProject): string {
  const format = getEasyComicFormat(project.formatId);
  const params = new URLSearchParams({
    lane: "storyboard",
    preset: format.studioPreset,
    title: project.title,
    handoff: "easy-comic",
  });
  return `/studio/new?${params.toString()}`;
}
