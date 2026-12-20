/**
 * 글로벌 웹툰·애니매틱 현지화 출고 엔진:
 * 1) W3C 표준 `WEBVTT` (`.vtt`) 화자 태그(`<v 화자>`) + 카메라 방향 공간 큐 위치(`position:28%..72%`) 타임드 자막 생성기
 * 2) 한·영·일 다국어 식자(Lettering) 줄바꿈 예산 및 한국 만화 의성어·의태어(SFX) 현지화 대역 매트릭스(`.tsv`) 생성기.
 */
import type { PlotrCameraSide, PlotrDocumentState } from "./story-beat-types";
import { breakKoreanBalloonLinesKnuthPlass } from "./story-korean-balloon-typesetter";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface LocalizationLetteringRow {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly entryType: "BALLOON" | "NARRATION" | "SFX";
  readonly speaker: string;
  readonly koSource: string;
  readonly koOpticalLines: string;
  readonly enMaxCharsBudget: number;
  readonly jaVerticalColumns: number;
  readonly localizedEnHint: string;
  readonly localizedJaHint: string;
}

const SFX_LOCALIZATION_LEXICON: ReadonlyArray<{
  readonly koPattern: RegExp;
  readonly en: string;
  readonly ja: string;
}> = Object.freeze([
  { koPattern: /콰앙|쿠궁|폭발/u, en: "CRASH! / KABOOM!", ja: "ドガーン！" },
  { koPattern: /쾅|쿵/u, en: "BOOM! / THUD!", ja: "ドンッ！" },
  { koPattern: /두근|콩닥/u, en: "BA-DUMP… / THUMP…", ja: "ドキッ…" },
  { koPattern: /스윽|슥|사락/u, en: "SWISH / RUSTLE", ja: "スッ…" },
  { koPattern: /번쩍|파앗|반짝/u, en: "FLASH! / GLEAM!", ja: "カッ！" },
  { koPattern: /챙|카앙|쨍/u, en: "CLANG! / SHING!", ja: "キンッ！" },
  { koPattern: /드드득|쿠르르|우르르/u, en: "RUMBLE / GRIND", ja: "ゴゴゴゴ…" },
  { koPattern: /휘이잉|쏴아|우웅/u, en: "WHOOSH / WHIR", ja: "ヒュウウ…" },
  { koPattern: /탁|짝|퍽/u, en: "SNAP! / SMACK!", ja: "パシッ！" },
]);

function lookupSfxLocalization(koSfx: string): { readonly en: string; readonly ja: string } {
  const trimmed = koSfx.trim();
  for (const entry of SFX_LOCALIZATION_LEXICON) {
    if (entry.koPattern.test(trimmed)) {
      return { en: entry.en, ja: entry.ja };
    }
  }
  return { en: "[SFX_TRANSLATE]", ja: "[効果音翻訳]" };
}

function formatWebVttTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const totalMs = Math.round(clamped * 1000);
  const hh = Math.floor(totalMs / 3_600_000);
  const mm = Math.floor((totalMs % 3_600_000) / 60_000);
  const ss = Math.floor((totalMs % 60_000) / 1_000);
  const mmm = totalMs % 1_000;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(mmm).padStart(3, "0")}`;
}

function escapeVttText(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/\r?\n/gu, " ")
    .trim();
}

function cuePositionForCameraSide(side: PlotrCameraSide | undefined): number {
  if (side === "left") return 32;
  if (side === "right") return 68;
  return 50;
}

/**
 * 무비 타임라인과 원고 화자·카메라 방향 정보를 결합해 HTML5 `<track>` · YouTube · Premiere 호환
 * 표준 `WEBVTT` (`.vtt`) 타임드 자막 문자열을 생성한다.
 */
export function buildMovieTimelineWebVtt(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const safeTitle = (projectTitle.trim() || "ToonStudio Animatic").replace(/\r?\n/gu, " ");
  const cutMap = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);

  const lines: string[] = [
    "WEBVTT",
    `NOTE ToonStudio Global Animatic Subtitles · ${safeTitle} · Aspect ${timeline.aspectRatio}`,
    "",
  ];

  let cursorSec = 0;
  let cueNumber = 1;

  for (const clip of timeline.clips) {
    const dur = effectiveClipDurationSec(clip);
    const startSec = cursorSec;
    const endSec = cursorSec + dur;
    cursorSec = endSec;

    const rawSub = clip.cutSubtitleKo.trim();
    if (!rawSub) continue;

    const cut = cutMap.get(clip.sourceCutId);
    const posPct = cuePositionForCameraSide(cut?.cameraSide);

    // "화자: 대사" 패턴 또는 원고 첫 대사 화자를 추출해 W3C `<v 화자>` 보이스 스팬 부여
    const colonMatch = /^([^:：]{1,16})\s*[:：]\s*(.+)$/u.exec(rawSub);
    const speaker =
      colonMatch?.[1]?.trim() ??
      cut?.dialogues[0]?.speaker.trim() ??
      "";
    const spokenBody = colonMatch?.[2]?.trim() ?? rawSub.replace(/^["“]|["”]$/gu, "");

    lines.push(`cue-${cueNumber}`);
    lines.push(
      `${formatWebVttTimestamp(startSec)} --> ${formatWebVttTimestamp(endSec)} line:86% position:${posPct}% align:center`,
    );
    if (speaker) {
      lines.push(`<v ${escapeVttText(speaker)}>${escapeVttText(spokenBody)}</v>`);
    } else {
      lines.push(escapeVttText(spokenBody));
    }
    lines.push("");
    cueNumber += 1;
  }

  for (const gsub of timeline.globalSubtitles) {
    const text = gsub.textKo.trim();
    if (!text || gsub.endSec <= gsub.startSec) continue;
    lines.push(`global-${cueNumber}`);
    lines.push(
      `${formatWebVttTimestamp(gsub.startSec)} --> ${formatWebVttTimestamp(gsub.endSec)} line:14% position:50% align:center`,
    );
    lines.push(escapeVttText(text));
    lines.push("");
    cueNumber += 1;
  }

  return lines.join("\n");
}

/**
 * 전체 컷의 대사·내레이션·효과음(SFX)에서 Knuth-Plass 광학 줄바꿈, 영문 글자 수 확장 상한(EN budget),
 * 일본어 세로쓰기 열 예산(JA cols), 의성어·의태어 한·영·일 대역 가이드를 추출한다.
 */
export function buildLocalizationLetteringRows(
  doc: PlotrDocumentState,
): readonly LocalizationLetteringRow[] {
  const rows: LocalizationLetteringRow[] = [];

  doc.cuts.forEach((cut, idx) => {
    const cutNumber = idx + 1;
    for (const dlg of cut.dialogues) {
      const src = dlg.text.trim();
      if (!src) continue;
      const kp = breakKoreanBalloonLinesKnuthPlass(src);
      const koCleanLen = Math.max(1, kp.totalChars);
      // 한국어 1음절당 영문 평균 2.15자 풍선 면적 상한, 일본어 세로쓰기 1열당 9~11자 기준 열 수 계산
      const enMaxCharsBudget = Math.max(14, Math.round(koCleanLen * 2.15));
      const jaVerticalColumns = Math.max(1, Math.min(5, Math.ceil((koCleanLen * 1.35) / 10)));

      rows.push({
        cutNumber,
        cutId: cut.id,
        sceneTitle: cut.sceneTitle,
        entryType: dlg.kind === "narration" ? "NARRATION" : "BALLOON",
        speaker: dlg.speaker.trim() || (dlg.kind === "narration" ? "NARRATION" : "SPEAKER"),
        koSource: src,
        koOpticalLines: kp.lines.join(" / "),
        enMaxCharsBudget,
        jaVerticalColumns,
        localizedEnHint: "",
        localizedJaHint: "",
      });
    }

    const sfx = cut.sfxText.trim();
    if (sfx) {
      const hint = lookupSfxLocalization(sfx);
      rows.push({
        cutNumber,
        cutId: cut.id,
        sceneTitle: cut.sceneTitle,
        entryType: "SFX",
        speaker: "SFX",
        koSource: sfx,
        koOpticalLines: sfx,
        enMaxCharsBudget: 16,
        jaVerticalColumns: 1,
        localizedEnHint: hint.en,
        localizedJaHint: hint.ja,
      });
    }
  });

  return rows;
}

function sanitizeTsvCell(val: string | number): string {
  return String(val).replace(/[\t\r\n]+/gu, " ").trim();
}

/**
 * 글로벌 웹툰 현지화 식자·번역 스튜디오 인계용 UTF-8 `.tsv` 시트를 직렬화한다.
 */
export function buildGlobalLetteringLocalizationTsv(doc: PlotrDocumentState): string {
  const rows = buildLocalizationLetteringRows(doc);
  const header = [
    "cut_no",
    "cut_id",
    "scene_title",
    "entry_type",
    "speaker",
    "ko_source",
    "ko_optical_lines",
    "en_max_chars_budget",
    "ja_vertical_columns",
    "en_sfx_or_draft",
    "ja_sfx_or_draft",
  ].join("\t");

  const body = rows.map((r) =>
    [
      r.cutNumber,
      sanitizeTsvCell(r.cutId),
      sanitizeTsvCell(r.sceneTitle),
      r.entryType,
      sanitizeTsvCell(r.speaker),
      sanitizeTsvCell(r.koSource),
      sanitizeTsvCell(r.koOpticalLines),
      r.enMaxCharsBudget,
      r.jaVerticalColumns,
      sanitizeTsvCell(r.localizedEnHint),
      sanitizeTsvCell(r.localizedJaHint),
    ].join("\t"),
  );

  return [header, ...body].join("\n") + "\n";
}
