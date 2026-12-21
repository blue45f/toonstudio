/**
 * 홍보 애니 PV · 모션 웹툰(Aegisub · FFmpeg libass · CapCut · Premiere) 조판용
 * SubStation Alpha v4.00+ (`.ass`) 화자별 OKLCH 컬러 스타일 및
 * 한글 받침(종성) 음절 가중 센티초(`1/100s`) 노래방 타이밍(`\k`) 컴파일러 & 무결성 검증기.
 *
 * - 캐릭터 바이블의 OKLCH 스워치를 정확한 OKLab -> 선형 sRGB -> 감마 sRGB ->
 *   ASS 리틀엔디안 BGR(`&H00BBGGRR&`) 스타일(`[V4+ Styles]`)로 변환한다.
 * - 대사 각 글자를 한글 종성(받침 `1.35x`) · 구두점 휴지(`1.85x`) · 개음절(`1.0x`) 가중치로 배분하고
 *   최대 잔여법(Largest-Remainder) 정수 보정을 적용해 `\k<cs>` 합계가
 *   해당 이벤트의 `End - Start` 센티초와 오차 0으로 정확히 일치하도록 보장한다.
 */
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieClip,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface AssDialogueInspectionEntry {
  readonly layer: number;
  readonly startAssTime: string;
  readonly endAssTime: string;
  readonly durationCs: number;
  readonly karaokeSumCs: number;
  readonly styleName: string;
  readonly speaker: string;
  readonly rawText: string;
}

export interface SubStationAlphaInspectionReport {
  readonly scriptResX: number;
  readonly scriptResY: number;
  readonly styleNames: readonly string[];
  readonly events: readonly AssDialogueInspectionEntry[];
  readonly zeroKaraokeDrift: boolean;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function linearToSrgbByte(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const gamma =
    clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return clampByte(gamma * 255);
}

/**
 * `oklch(L C H)` 문자열을 SubStation Alpha 표준 `&H00BBGGRR&`(알파 00 = 불투명, BGR 순서) 색상 코드로 변환한다.
 */
export function oklchToAssBgrHex(oklchRaw: string, alphaByte = 0): string {
  const nums = oklchRaw.match(/-?\d+(?:\.\d+)?%?/gu);
  let L = 0.88;
  let C = 0.08;
  let H = 250;
  if (nums && nums.length >= 3) {
    const lToken = nums[0]!;
    const lVal = Number.parseFloat(lToken);
    L = lToken.endsWith("%") ? lVal / 100 : lVal;
    C = Number.parseFloat(nums[1]!);
    H = Number.parseFloat(nums[2]!);
  }
  // 자막 가독성을 위해 지나치게 어두운 스워치는 명도 하한(L >= 0.72) 보정
  const readableL = Math.max(0.72, Math.min(0.97, Number.isFinite(L) ? L : 0.88));
  const safeC = Math.max(0, Math.min(0.24, Number.isFinite(C) ? C : 0.08));
  const hRad = ((Number.isFinite(H) ? H : 250) * Math.PI) / 180;
  const a = safeC * Math.cos(hRad);
  const b = safeC * Math.sin(hRad);

  const l_ = readableL + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = readableL - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = readableL - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const rByte = linearToSrgbByte(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3);
  const gByte = linearToSrgbByte(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3);
  const bByte = linearToSrgbByte(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3);
  const aHex = clampByte(alphaByte).toString(16).toUpperCase().padStart(2, "0");
  const bHex = bByte.toString(16).toUpperCase().padStart(2, "0");
  const gHex = gByte.toString(16).toUpperCase().padStart(2, "0");
  const rHex = rByte.toString(16).toUpperCase().padStart(2, "0");
  return `&H${aHex}${bHex}${gHex}${rHex}&`;
}

function sanitizeAssIdentifier(raw: string): string {
  const cleaned = raw.replace(/[,\\\r\n{}]+/gu, " ").trim();
  return cleaned || "Default";
}

/** 센티초(1/100s) 정수를 ASS 타임스탬프 `H:MM:SS.CC`로 포맷한다. */
export function formatAssCentiseconds(totalCsRaw: number): string {
  const totalCs = Math.max(0, Math.round(totalCsRaw));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.min(9, Math.floor(totalMin / 60));
  return `${hr}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export function parseAssTimestampToCs(ts: string): number {
  const m = ts.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{2})$/u);
  if (!m) return 0;
  const hr = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const cs = Number(m[4]);
  return ((hr * 60 + min) * 60 + sec) * 100 + cs;
}

function computeSyllablePhoneticWeight(ch: string): number {
  if (/\s/u.test(ch)) return 0.35;
  if (/[!?.,…~—]/u.test(ch)) return 1.85;
  const code = ch.codePointAt(0) ?? 0;
  // 한글 완성형 음절 U+AC00..U+D7A3: 종성(받침) 유무에 따른 발화 지속시간 가중
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jongseong = (code - 0xac00) % 28;
    return jongseong > 0 ? 1.35 : 1.0;
  }
  return 0.95;
}

/**
 * 대사 문자열을 음운 가중치 기반 센티초 `\k<cs>` 태그 시퀀스로 분할한다.
 * 최대 잔여법(Largest-Remainder) 보정으로 모든 `\k` 정수의 합이 `durationCs`와 100% 일치한다.
 */
export function buildExactKaraokeTaggedText(utteranceRaw: string, durationCsRaw: number): string {
  const clean = utteranceRaw.replace(/\r?\n/gu, " ").replace(/[{}]/gu, "").trim();
  const durationCs = Math.max(1, Math.round(durationCsRaw));
  if (!clean) return `{\\k${durationCs}}`;

  // 글자와 뒤따르는 공백을 한 토큰으로 묶어 ASS 공백 병합 깨짐 방지
  const tokens = clean.match(/\S+\s*|\s+/gu)?.flatMap((word) => {
    const chars = Array.from(word.trimEnd());
    const trailing = word.slice(word.trimEnd().length);
    if (chars.length === 0) return [word];
    return chars.map((c, idx) => (idx === chars.length - 1 ? `${c}${trailing}` : c));
  }) ?? [clean];

  const n = tokens.length;
  const weights = new Float64Array(n);
  let weightSum = 0;
  for (let i = 0; i < n; i += 1) {
    let w = 0;
    for (const ch of tokens[i]!) {
      w += computeSyllablePhoneticWeight(ch);
    }
    weights[i] = Math.max(0.25, w);
    weightSum += weights[i]!;
  }

  const alloc = new Int32Array(n);
  const remainders = new Float64Array(n);
  let usedCs = 0;

  if (durationCs <= n) {
    // 극단적으로 짧은 구간: 앞 토큰부터 1cs씩 배분하고 나머지는 0cs
    for (let i = 0; i < n; i += 1) {
      alloc[i] = i < durationCs ? 1 : 0;
    }
  } else {
    const distributable = durationCs - n;
    for (let i = 0; i < n; i += 1) {
      const exactExtra = ((weights[i] ?? 1) / Math.max(1e-6, weightSum)) * distributable;
      const fl = Math.floor(exactExtra);
      alloc[i] = 1 + fl;
      remainders[i] = exactExtra - fl;
      usedCs += 1 + fl;
    }
    const leftover = durationCs - usedCs;
    // 잔여 소수점이 큰 음절 순서대로 1cs씩 배분
    const order = Array.from({ length: n }, (_, idx) => idx).sort(
      (a, b) => (remainders[b] ?? 0) - (remainders[a] ?? 0) || a - b,
    );
    for (let k = 0; k < leftover; k += 1) {
      const target = order[k % n]!;
      alloc[target] = (alloc[target] ?? 0) + 1;
    }
  }

  let tagged = "";
  for (let i = 0; i < n; i += 1) {
    tagged += `{\\k${alloc[i] ?? 0}}${tokens[i]!}`;
  }
  return tagged;
}

function splitSpeakerAndBody(subtitleKo: string): { speaker: string; body: string } {
  const match = subtitleKo.match(/^([^:：]{1,18})[:：]\s*(.+)$/u);
  if (match) {
    return { speaker: match[1]!.trim(), body: match[2]!.trim() };
  }
  return { speaker: "", body: subtitleKo.trim() };
}

function resolvePlayResolution(
  aspectRatio: StoryMovieTimelineState["aspectRatio"],
): readonly [number, number] {
  if (aspectRatio === "9:16") return [1080, 1920];
  if (aspectRatio === "1:1") return [1080, 1080];
  return [1920, 1080];
}

function buildCharacterStyles(
  assets: readonly PlotrConsistencyAsset[],
  fontSize: number,
): {
  readonly styleLines: readonly string[];
  readonly speakerToStyle: ReadonlyMap<string, string>;
} {
  const darkOutline = "&H0018161A&";
  const softShadow = "&H800A0A0E&";
  const styleLines: string[] = [
    `Style: Default,Pretendard,${fontSize},&H00F8FAFC&,&H007DD3FC&,${darkOutline},${softShadow},1,0,0,0,100,100,0,0,1,3.2,1.6,2,48,48,68,1`,
    `Style: Narration,Pretendard,${Math.round(fontSize * 0.94)},&H00E2E8F0&,&H00CBD5E1&,${darkOutline},${softShadow},0,1,0,0,100,100,0,0,1,2.8,1.4,2,56,56,74,1`,
    `Style: GlobalCue,Pretendard,${Math.round(fontSize * 0.88)},&H0093C5FD&,&H00DBEAFE&,${darkOutline},${softShadow},1,0,0,0,100,100,0,0,1,2.6,1.2,8,48,48,54,1`,
  ];

  const speakerToStyle = new Map<string, string>();
  for (const asset of assets) {
    if (asset.category !== "character" || !asset.name.trim()) continue;
    const cleanSpeaker = sanitizeAssIdentifier(asset.name);
    const styleName = `Dialogue_${cleanSpeaker.replace(/\s+/gu, "_")}`;
    if (speakerToStyle.has(asset.name.trim())) continue;

    const primaryOklch = asset.characterBible?.palette.hairOklch ?? asset.swatchOklch;
    const secondaryOklch = asset.characterBible?.palette.outfitOklch ?? "oklch(0.95 0.03 90)";
    const primaryAss = oklchToAssBgrHex(primaryOklch, 0);
    const secondaryAss = oklchToAssBgrHex(secondaryOklch, 0);

    styleLines.push(
      `Style: ${styleName},Pretendard,${fontSize},${primaryAss},${secondaryAss},${darkOutline},${softShadow},1,0,0,0,100,100,0,0,1,3.4,1.6,2,48,48,68,1`,
    );
    speakerToStyle.set(asset.name.trim(), styleName);
  }

  return { styleLines, speakerToStyle };
}

function resolveClipAlignmentTag(clip: StoryMovieClip): string {
  const pan = clip.stereoPan ?? 0;
  if (pan <= -0.25) return "\\an1";
  if (pan >= 0.25) return "\\an3";
  return "\\an2";
}

/**
 * 무비 타임라인과 작품 원고로부터 표준 SubStation Alpha v4.00+ (`.ass`) 노래방 자막 스크립트를 컴파일한다.
 */
export function buildMovieSubStationAlphaAss(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const [resX, resY] = resolvePlayResolution(timeline.aspectRatio);
  const fontSize = timeline.aspectRatio === "9:16" ? 56 : 50;
  const { styleLines, speakerToStyle } = buildCharacterStyles(doc?.assets ?? [], fontSize);
  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));

  const eventLines: string[] = [];
  let cursorCs = 0;

  for (const clip of timeline.clips) {
    const durCs = Math.max(10, Math.round(effectiveClipDurationSec(clip) * 100));
    const startCs = cursorCs;
    const endCs = cursorCs + durCs;
    cursorCs = endCs;

    const cut = cutById.get(clip.sourceCutId);
    const primaryDlg = cut?.dialogues[0];
    const rawSub = clip.cutSubtitleKo.trim();
    if (!rawSub && !primaryDlg) continue;

    const parsed = primaryDlg
      ? {
          speaker: primaryDlg.kind === "narration" ? "" : primaryDlg.speaker.trim(),
          body: primaryDlg.text.trim(),
          isNarration: primaryDlg.kind === "narration",
        }
      : { ...splitSpeakerAndBody(rawSub), isNarration: false };

    if (!parsed.body) continue;

    const styleName = parsed.isNarration
      ? "Narration"
      : (parsed.speaker ? speakerToStyle.get(parsed.speaker) : undefined) ?? "Default";
    const speakerCol = sanitizeAssIdentifier(parsed.speaker || (parsed.isNarration ? "내레이션" : ""));
    const fadeInMs = clip.fadeIn ? 220 : 60;
    const fadeOutMs = clip.fadeOut ? 240 : 60;
    const overrideHeader = `{${resolveClipAlignmentTag(clip)}\\fad(${fadeInMs},${fadeOutMs})}`;
    const karaokeBody = buildExactKaraokeTaggedText(parsed.body, durCs);
    const prefixLabel = parsed.speaker ? `${sanitizeAssIdentifier(parsed.speaker)}: ` : "";

    eventLines.push(
      `Dialogue: 0,${formatAssCentiseconds(startCs)},${formatAssCentiseconds(endCs)},${styleName},${speakerCol},0,0,0,,${overrideHeader}${prefixLabel}${karaokeBody}`,
    );
  }

  for (const gsub of timeline.globalSubtitles) {
    const startCs = Math.max(0, Math.round(gsub.startSec * 100));
    const endCs = Math.max(startCs + 10, Math.round(gsub.endSec * 100));
    const durCs = endCs - startCs;
    const karaokeBody = buildExactKaraokeTaggedText(gsub.textKo, durCs);
    eventLines.push(
      `Dialogue: 1,${formatAssCentiseconds(startCs)},${formatAssCentiseconds(endCs)},GlobalCue,전역자막,0,0,0,,{\\an8\\fad(150,150)}${karaokeBody}`,
    );
  }

  return [
    "[Script Info]",
    "; Generated by ToonStudio Story Atelier SubStation Alpha Karaoke Compiler",
    `Title: ${sanitizeAssIdentifier(projectTitle || doc?.title || "Story Atelier Animatic")}`,
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    `PlayResX: ${resX}`,
    `PlayResY: ${resY}`,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    ...styleLines,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...eventLines,
    "",
  ].join("\n");
}

/**
 * 생성된 `.ass` 스크립트를 파싱하여 해상도·스타일 목록 및 모든 `Dialogue:` 줄의
 * `\k<cs>` 노래방 센티초 합계와 타임스탬프 구간 길이 일치 여부를 감사한다.
 */
export function inspectSubStationAlphaScript(assText: string): SubStationAlphaInspectionReport {
  let scriptResX = 0;
  let scriptResY = 0;
  const styleNames: string[] = [];
  const events: AssDialogueInspectionEntry[] = [];
  let zeroKaraokeDrift = true;

  for (const rawLine of assText.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.startsWith("PlayResX:")) {
      scriptResX = Number.parseInt(line.slice(9).trim(), 10) || 0;
    } else if (line.startsWith("PlayResY:")) {
      scriptResY = Number.parseInt(line.slice(9).trim(), 10) || 0;
    } else if (line.startsWith("Style:")) {
      const firstComma = line.indexOf(",");
      if (firstComma > 6) {
        styleNames.push(line.slice(6, firstComma).trim());
      }
    } else if (line.startsWith("Dialogue:")) {
      const rest = line.slice(9).trimStart();
      // Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text(나머지 전체)
      const parts: string[] = [];
      let cursor = 0;
      for (let col = 0; col < 9; col += 1) {
        const commaIdx = rest.indexOf(",", cursor);
        if (commaIdx < 0) break;
        parts.push(rest.slice(cursor, commaIdx));
        cursor = commaIdx + 1;
      }
      if (parts.length === 9) {
        const rawText = rest.slice(cursor);
        const startAssTime = parts[1]!.trim();
        const endAssTime = parts[2]!.trim();
        const durationCs = parseAssTimestampToCs(endAssTime) - parseAssTimestampToCs(startAssTime);
        let karaokeSumCs = 0;
        const kMatches = rawText.matchAll(/\\k(\d+)/gu);
        for (const m of kMatches) {
          karaokeSumCs += Number.parseInt(m[1] ?? "0", 10);
        }
        if (karaokeSumCs !== durationCs) {
          zeroKaraokeDrift = false;
        }
        events.push({
          layer: Number.parseInt(parts[0]!, 10) || 0,
          startAssTime,
          endAssTime,
          durationCs,
          karaokeSumCs,
          styleName: parts[3]!.trim(),
          speaker: parts[4]!.trim(),
          rawText,
        });
      }
    }
  }

  return {
    scriptResX,
    scriptResY,
    styleNames,
    events,
    zeroKaraokeDrift,
  };
}
