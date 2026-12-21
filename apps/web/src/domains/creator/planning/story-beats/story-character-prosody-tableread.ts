/**
 * 등장인물별 고유 성도(Vocal Tract F0 기저 피치 · 성도 길이 배율 · 스테레오 무대 배치) 및
 * Fujisaki 억양 곡선(의문문 종결 상승 `?`, 감탄/고텐션 강세 `!`, 차분한 내레이션 흉성) 기반
 * Rosenberg 성문 펄스 + 3-포먼트 바이쿼드 공명기(F1/F2/F3) 다중 배역 대본 리딩(Table-Read) 스테레오 WAV 합성기 &
 * 성우 더빙 녹음 큐시트(`.tsv`) 직렬화 엔진.
 */
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  PlotrExpressionLockId,
} from "./story-beat-types";

export interface CharacterVocalTractProfile {
  readonly speakerName: string;
  readonly baseF0Hz: number;
  readonly vocalTractScale: number;
  readonly breathiness: number;
  readonly defaultPan: number;
  readonly archetypeKo: string;
}

export interface DubbingCueSheetRow {
  readonly cueNumber: number;
  readonly cutNumber: number;
  readonly startTimecode: string;
  readonly endTimecode: string;
  readonly speaker: string;
  readonly baseF0Hz: number;
  readonly emotionDirectionKo: string;
  readonly syllableCount: number;
  readonly lineText: string;
}

export interface EpisodeTableReadResult {
  readonly wavBytes: Uint8Array;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly profiles: readonly CharacterVocalTractProfile[];
  readonly cueRows: readonly DubbingCueSheetRow[];
}

// 한국어 중성(모음 21종: ㅏ..ㅣ) 대표 제1·제2·제3 포먼트 주파수 (Hz)
const VOWEL_F1_F2_F3: readonly (readonly [number, number, number])[] = [
  [760, 1260, 2550], [580, 1820, 2600], [710, 1480, 2580], [560, 1900, 2620], [530, 980, 2520],
  [460, 1960, 2640], [500, 1180, 2540], [440, 2040, 2660], [400, 760, 2480], [560, 1080, 2500],
  [520, 1620, 2580], [430, 1720, 2600], [380, 920, 2500], [330, 720, 2420], [470, 940, 2480],
  [450, 1680, 2580], [320, 1960, 2650], [310, 880, 2460], [360, 1440, 2520], [340, 1820, 2620],
  [290, 2260, 2850],
];

// 초성 격음·마찰음 무성 기식 노이즈 강도 (ㄱ..ㅎ 19종)
const CHOSEONG_ASPIRATION: readonly number[] = [
  0.04, 0.02, 0.03, 0.04, 0.02, 0.03, 0.03, 0.04, 0.02,
  0.22, 0.26, 0.02, 0.14, 0.02, 0.24, 0.28, 0.26, 0.24, 0.34,
];

function deterministicNameHash(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i += 1) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 등장인물 설정(이름·외형 노트·표정 잠금)으로부터 서로 뚜렷이 구별되는
 * 기저 피치(`baseF0Hz`), 성도 스케일, 기식성 및 기본 스테레오 배치를 결정론적으로 배정한다.
 */
export function buildCastVocalTractProfiles(
  doc: PlotrDocumentState,
): readonly CharacterVocalTractProfile[] {
  const speakers = new Set<string>();
  const charAssets = new Map<string, PlotrConsistencyAsset>();
  for (const asset of doc.assets) {
    if (asset.category === "character" && asset.name.trim()) {
      speakers.add(asset.name.trim());
      charAssets.set(asset.name.trim(), asset);
    }
  }
  for (const cut of doc.cuts) {
    for (const dlg of cut.dialogues) {
      if (dlg.kind === "speech" && dlg.speaker.trim()) {
        speakers.add(dlg.speaker.trim());
      }
    }
  }

  const presetPitches = [212, 128, 238, 146, 184, 116];
  const presetScales = [1.08, 0.91, 1.13, 0.95, 1.02, 0.88];
  const presetPans = [-0.36, 0.36, -0.52, 0.52, -0.18, 0.18];

  const profiles: CharacterVocalTractProfile[] = [
    {
      speakerName: "내레이션",
      baseF0Hz: 152,
      vocalTractScale: 0.96,
      breathiness: 0.08,
      defaultPan: 0,
      archetypeKo: "중저음 해설 톤",
    },
  ];

  Array.from(speakers).forEach((name, idx) => {
    const asset = charAssets.get(name);
    const note = `${name} ${asset?.visualNote ?? ""} ${asset?.costumeOrMaterial ?? ""}`;
    const hashJitter = ((deterministicNameHash(name) % 19) - 9) * 1.4;

    let baseF0 = (presetPitches[idx % presetPitches.length] ?? 175) + hashJitter;
    let tractScale = presetScales[idx % presetScales.length] ?? 1.0;
    let archetypeKo = "표준 주연 톤";

    if (/대공|황제|기사|남주|청년|사내|장군|헌터/u.test(note)) {
      baseF0 = 124 + ((idx * 13) % 24);
      tractScale = 0.91;
      archetypeKo = "중저음 남성 리드";
    } else if (/공녀|황녀|여주|소녀|영애|성녀|마녀/u.test(note)) {
      baseF0 = 216 + ((idx * 11) % 26);
      tractScale = 1.09;
      archetypeKo = "선명한 여성 리드";
    } else if (/아이|어린|요정|마스코트/u.test(note)) {
      baseF0 = 256;
      tractScale = 1.16;
      archetypeKo = "경쾌한 하이톤";
    }

    const expr: PlotrExpressionLockId | undefined = asset?.characterBible?.expressionLock;
    const breathiness = expr === "calm" ? 0.11 : expr === "angry" ? 0.05 : 0.08;

    profiles.push({
      speakerName: name,
      baseF0Hz: Math.round(Math.max(105, Math.min(275, baseF0))),
      vocalTractScale: Number(tractScale.toFixed(3)),
      breathiness,
      defaultPan: presetPans[idx % presetPans.length] ?? 0,
      archetypeKo,
    });
  });

  return profiles;
}

function formatTimecodeMmSsMs(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function countKoreanSyllables(text: string): number {
  let c = 0;
  for (const ch of text) {
    if (!/\s/u.test(ch)) c += 1;
  }
  return Math.max(1, c);
}

function encodeStereoPcm16Wav(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array {
  const frames = left.length;
  const dataBytes = frames * 4;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) buf[offset + i] = str.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // Stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i] ?? 0));
    const r = Math.max(-1, Math.min(1, right[i] ?? 0));
    view.setInt16(offset, Math.round(l * 32767), true);
    view.setInt16(offset + 2, Math.round(r * 32767), true);
    offset += 4;
  }
  return buf;
}

function resolveEmotionDirection(cut: PlotrCutCard, text: string): {
  readonly labelKo: string;
  readonly pitchScale: number;
  readonly terminalRiseRatio: number;
  readonly vibratoDepth: number;
} {
  const isQuestion = /\?\s*$/u.test(text);
  const isExclaim = /!\s*$/u.test(text) || cut.tensionScore >= 80;
  if (isQuestion) {
    return {
      labelKo: `${cut.emotionBeat || "의문"} · 끝음 상승(?)`,
      pitchScale: 1.04,
      terminalRiseRatio: 0.34,
      vibratoDepth: 0.014,
    };
  }
  if (isExclaim) {
    return {
      labelKo: `${cut.emotionBeat || "격앙"} · 강세 발성(!)`,
      pitchScale: 1.16,
      terminalRiseRatio: -0.06,
      vibratoDepth: 0.026,
    };
  }
  return {
    labelKo: `${cut.emotionBeat || "차분"} · 자연 하강`,
    pitchScale: 1.0,
    terminalRiseRatio: -0.11,
    vibratoDepth: 0.012,
  };
}

/**
 * 회차 전체 대사를 배역별 고유 피치·성도 포먼트·Fujisaki 억양 곡선으로 합성한
 * 다중 배역 대본 리딩(Table-Read) 스테레오 16-bit WAV와 성우 더빙 큐시트 행을 생성한다.
 */
export function synthesizeEpisodeTableReadWavBytes(
  doc: PlotrDocumentState,
  options?: { readonly sampleRate?: number; readonly maxDurationSec?: number },
): EpisodeTableReadResult {
  const sampleRate = Math.max(8000, Math.min(24000, Math.round(options?.sampleRate ?? 11_025)));
  const maxSec = Math.max(2, Math.min(90, options?.maxDurationSec ?? 45));
  const profiles = buildCastVocalTractProfiles(doc);
  const profileMap = new Map(profiles.map((p) => [p.speakerName, p]));
  const narrationProfile = profiles[0]!;

  const scheduledLines: {
    readonly cut: PlotrCutCard;
    readonly cutNumber: number;
    readonly speaker: string;
    readonly profile: CharacterVocalTractProfile;
    readonly text: string;
    readonly startSec: number;
    readonly durSec: number;
    readonly pan: number;
  }[] = [];

  let cursorSec = 0.12;
  doc.cuts.forEach((cut, cIdx) => {
    for (const dlg of cut.dialogues) {
      const clean = dlg.text.trim();
      if (!clean || cursorSec >= maxSec - 0.3) continue;
      const isNarr = dlg.kind === "narration";
      const speaker = isNarr ? "내레이션" : dlg.speaker.trim() || "등장인물";
      const profile =
        profileMap.get(speaker) ??
        profiles[(cIdx % Math.max(1, profiles.length - 1)) + 1] ??
        narrationProfile;
      const sylCount = countKoreanSyllables(clean);
      const durSec = Math.min(maxSec - cursorSec, Math.max(0.45, Math.min(3.8, sylCount * 0.13)));
      const sideBias = cut.cameraSide === "left" ? -0.22 : cut.cameraSide === "right" ? 0.22 : 0;
      const pan = isNarr ? 0 : Math.max(-0.8, Math.min(0.8, profile.defaultPan + sideBias));

      scheduledLines.push({
        cut,
        cutNumber: cIdx + 1,
        speaker,
        profile,
        text: clean,
        startSec: Number(cursorSec.toFixed(3)),
        durSec: Number(durSec.toFixed(3)),
        pan,
      });
      cursorSec += durSec + 0.18;
    }
  });

  const totalSec = Number(Math.max(0.6, cursorSec + 0.1).toFixed(3));
  const totalFrames = Math.max(64, Math.round(totalSec * sampleRate));
  const leftBuf = new Float32Array(totalFrames);
  const rightBuf = new Float32Array(totalFrames);
  const cueRows: DubbingCueSheetRow[] = [];

  let lfsr = 0x9e3779b9;
  const nextWhiteNoise = (): number => {
    lfsr ^= lfsr << 13;
    lfsr ^= lfsr >>> 17;
    lfsr ^= lfsr << 5;
    return ((lfsr >>> 0) / 0xffffffff) * 2 - 1;
  };

  scheduledLines.forEach((item, lineIdx) => {
    const emotion = resolveEmotionDirection(item.cut, item.text);
    const chars = Array.from(item.text).filter((c) => !/\s/u.test(c));
    const sylCount = Math.max(1, chars.length);

    cueRows.push({
      cueNumber: lineIdx + 1,
      cutNumber: item.cutNumber,
      startTimecode: formatTimecodeMmSsMs(item.startSec),
      endTimecode: formatTimecodeMmSsMs(item.startSec + item.durSec),
      speaker: item.speaker,
      baseF0Hz: Math.round(item.profile.baseF0Hz * emotion.pitchScale),
      emotionDirectionKo: emotion.labelKo,
      syllableCount: sylCount,
      lineText: item.text,
    });

    const startFrame = Math.min(totalFrames - 1, Math.round(item.startSec * sampleRate));
    const endFrame = Math.min(totalFrames, Math.round((item.startSec + item.durSec) * sampleRate));
    const spanFrames = Math.max(1, endFrame - startFrame);

    // 3개 2차 바이쿼드 공명기 상태 변수 (힙 할당 0)
    let y1a = 0;
    let y2a = 0;
    let y1b = 0;
    let y2b = 0;
    let y1c = 0;
    let y2c = 0;
    let glottalPhase = 0;

    // Equal-power stereo panning
    const angle = ((item.pan + 1) * 0.25) * Math.PI;
    const gainL = Math.cos(angle);
    const gainR = Math.sin(angle);

    for (let f = 0; f < spanFrames; f += 1) {
      const u = f / spanFrames;
      const sylPos = u * sylCount;
      const sylIdx = Math.min(sylCount - 1, Math.floor(sylPos));
      const sylLocal = sylPos - sylIdx;
      const ch = chars[sylIdx] ?? "아";
      const cp = ch.codePointAt(0) ?? 0;

      let f1 = 540;
      let f2 = 1480;
      let f3 = 2550;
      let aspiration = item.profile.breathiness;
      let isSilencePunct = false;

      if (cp >= 0xac00 && cp <= 0xd7a3) {
        const offset = cp - 0xac00;
        const choseong = Math.floor(offset / 588);
        const jungseong = Math.floor((offset % 588) / 28);
        const tuple = VOWEL_F1_F2_F3[jungseong] ?? VOWEL_F1_F2_F3[0]!;
        f1 = tuple[0] * item.profile.vocalTractScale;
        f2 = tuple[1] * item.profile.vocalTractScale;
        f3 = tuple[2] * item.profile.vocalTractScale;
        if (sylLocal < 0.22) {
          aspiration += CHOSEONG_ASPIRATION[choseong] ?? 0.05;
        }
      } else if (/[,.!?…~—]/u.test(ch)) {
        isSilencePunct = true;
      }

      if (isSilencePunct) continue;

      // Fujisaki 구절 아치 + 의문문/평서문 종결 피치 곡선 + 자연 비브라토
      const phraseArch = 1 + 0.1 * Math.sin(Math.PI * Math.min(1, u * 1.15));
      const terminalContour = u > 0.68 ? 1 + emotion.terminalRiseRatio * ((u - 0.68) / 0.32) : 1;
      const vibrato = 1 + emotion.vibratoDepth * Math.sin(2 * Math.PI * 5.4 * (f / sampleRate));
      const instF0 = item.profile.baseF0Hz * emotion.pitchScale * phraseArch * terminalContour * vibrato;

      glottalPhase += instF0 / sampleRate;
      if (glottalPhase >= 1) glottalPhase -= Math.floor(glottalPhase);

      // Rosenberg 성문 개폐 파형 (배음 풍부, 앨리어싱 억제)
      let glottal: number;
      if (glottalPhase < 0.42) {
        glottal = 0.5 * (1 - Math.cos((Math.PI * glottalPhase) / 0.42));
      } else if (glottalPhase < 0.58) {
        glottal = Math.cos((Math.PI * (glottalPhase - 0.42)) / (2 * 0.16));
      } else {
        glottal = 0;
      }
      const exc = (glottal - 0.28) * 0.85 + nextWhiteNoise() * aspiration * 0.35;

      // 3-포먼트 직렬/병렬 공명 필터
      const r1 = Math.exp((-Math.PI * 95) / sampleRate);
      const c1 = 2 * r1 * Math.cos((2 * Math.PI * Math.min(sampleRate * 0.44, f1)) / sampleRate);
      const out1 = (1 - r1) * exc + c1 * y1a - r1 * r1 * y2a;
      y2a = y1a;
      y1a = out1;

      const r2 = Math.exp((-Math.PI * 130) / sampleRate);
      const c2 = 2 * r2 * Math.cos((2 * Math.PI * Math.min(sampleRate * 0.45, f2)) / sampleRate);
      const out2 = (1 - r2) * exc + c2 * y1b - r2 * r2 * y2b;
      y2b = y1b;
      y1b = out2;

      const r3 = Math.exp((-Math.PI * 175) / sampleRate);
      const c3 = 2 * r3 * Math.cos((2 * Math.PI * Math.min(sampleRate * 0.46, f3)) / sampleRate);
      const out3 = (1 - r3) * exc + c3 * y1c - r3 * r3 * y2c;
      y2c = y1c;
      y1c = out3;

      const sylEnv = Math.sin(Math.PI * Math.min(1, Math.max(0.04, sylLocal))) * 0.82 + 0.18;
      const lineEnv =
        f < sampleRate * 0.025
          ? f / (sampleRate * 0.025)
          : spanFrames - f < sampleRate * 0.035
            ? (spanFrames - f) / (sampleRate * 0.035)
            : 1;
      const sample = (out1 * 0.58 + out2 * 0.3 + out3 * 0.12) * sylEnv * lineEnv * 0.52;

      const dst = startFrame + f;
      leftBuf[dst] = (leftBuf[dst] ?? 0) + sample * gainL;
      rightBuf[dst] = (rightBuf[dst] ?? 0) + sample * gainR;
    }
  });

  return {
    wavBytes: encodeStereoPcm16Wav(leftBuf, rightBuf, sampleRate),
    sampleRate,
    durationSec: totalSec,
    profiles,
    cueRows,
  };
}

/** 성우 녹음실·오디오 드라마 연출용 탭 구분 더빙 큐시트 `.tsv`를 생성한다. */
export function buildVoiceActorDubbingCueSheetTsv(doc: PlotrDocumentState): string {
  const tableRead = synthesizeEpisodeTableReadWavBytes(doc, { sampleRate: 8000 });
  const header = "Cue\tCut\tStart\tEnd\tSpeaker\tTargetPitchHz\tDirection\tSyllables\tDialogue";
  const cleanCell = (s: string | number) => String(s).replace(/[\t\r\n]+/gu, " ").trim();
  const rows = tableRead.cueRows.map((r) =>
    [r.cueNumber, `#${r.cutNumber}`, r.startTimecode, r.endTimecode, r.speaker, `${r.baseF0Hz}Hz`, r.emotionDirectionKo, r.syllableCount, r.lineText]
      .map(cleanCell)
      .join("\t"),
  );
  return [header, ...rows].join("\n") + "\n";
}
