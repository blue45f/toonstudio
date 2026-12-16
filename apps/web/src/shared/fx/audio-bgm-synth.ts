/**
 * 생성형 BGM 합성 빌딩 블록(보이스 · 드럼 · 화음 스케일 · 패드).
 */

/** 연출용 난수 — crypto 우선(S2245), 미지원 환경만 폴백. */
export const secureRandom = (): number => {
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const array = new Uint32Array(1);
    globalThis.crypto.getRandomValues(array);
    return (array[0] ?? 0) / 4294967296; // 2^32 → [0, 1)
  }
  return 0.5;
};

/** MIDI 노트 → 주파수(Hz). A4(69)=440. */
export const midiToFreq = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** 한 마디(beat 묶음) 분량 노트를 스케줄링하는 컨텍스트. */
export interface ScheduleContext {
  ctx: AudioContext;
  /** 이 프리셋의 전용 출력 게인(엔진이 페이드/정리 담당). */
  out: AudioNode;
  /** 이번 묶음 시작 시각(ctx.currentTime 기준 절대 초). */
  startAt: number;
  /** 한 박 길이(초). */
  beatDuration: number;
  /** 이번에 채울 박 수. */
  beats: number;
  /** 프리셋 내부 진행 카운터(코드 진행/완만한 진화에 사용). */
  bar: number;
}

/** BGM 무드 프리셋. */
export interface BgmPreset {
  /** 안정적 식별자(영속/디버그용). */
  id: string;
  /** 사용자에게 보여줄 한글 무드명. */
  name: string;
  /** 무드를 한눈에 보여줄 이모지(라벨 prefix 용, 선택). */
  emoji?: string;
  /** 한 박 길이(초) — 느릴수록 큼(= 템포). 업비트라 모두 짧아요(빠른 BPM). */
  beatDuration: number;
  /** 한 번의 schedule 호출이 채우는 박 수. */
  beatsPerBar: number;
  /** 한 묶음 분량 노트를 스케줄링(순수 합성 + out 연결). */
  schedule: (sc: ScheduleContext) => void;
}

/** soft attack/decay 보이스 — 여러 프리셋이 공유하는 빌딩 블록. */
export const scheduleVoice = (
  ctx: AudioContext,
  out: AudioNode,
  options: {
    type: OscillatorType;
    frequency: number;
    startAt: number;
    duration: number;
    peak: number;
    attackRatio?: number;
    /** 로우패스 컷오프(Hz). 지정 시 필터로 음색을 둥글게. */
    cutoff?: number;
    /** 미세 디튠(cents) — 살짝 풍성하게. */
    detune?: number;
    /** 좌우 공간 배치(-1~1). 패드와 아르페지오가 중앙에서 뭉치는 것을 줄인다. */
    pan?: number;
  },
): void => {
  const { type, frequency, startAt, duration, peak, attackRatio = 0.35, cutoff, detune = 0, pan = 0 } = options;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startAt);
  if (detune) osc.detune.setValueAtTime(detune, startAt);

  let tail: AudioNode = gain;
  osc.connect(gain);
  if (cutoff && cutoff > 0) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, startAt);
    gain.connect(filter);
    tail = filter;
  }
  if (typeof ctx.createStereoPanner === "function" && pan !== 0) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startAt);
    tail.connect(panner);
    tail = panner;
  }

  const attack = Math.max(0.01, duration * attackRatio);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  tail.connect(out);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.05);
};

/* ── 리듬 빌딩 블록 — 가벼운 킥/하이햇(전부 합성, 음원 0개) ──────────────────── */

/** 짧은 화이트노이즈 버퍼(하이햇/스네어용) — 컨텍스트당 1회 생성 후 재사용. */
let noiseBuffer: AudioBuffer | null = null;
export const getNoiseBuffer = (ctx: AudioContext): AudioBuffer => {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = secureRandom() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
};

/** 부드러운 킥 드럼 — 피치 다운 사인 + 빠른 엔벨로프(둥근 '둠'). */
export const scheduleKick = (
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  peak: number,
): void => {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(125, startAt);
  osc.frequency.exponentialRampToValueAtTime(46, startAt + 0.12);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.16);
  osc.connect(gain);
  gain.connect(out);
  osc.start(startAt);
  osc.stop(startAt + 0.2);
};

/** 하이햇 — 하이패스 노이즈 버스트(짧으면 closed, 길면 open). */
export const scheduleHat = (
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  peak: number,
  duration = 0.045,
): void => {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.setValueAtTime(7000, startAt);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(startAt);
  src.stop(startAt + duration + 0.02);
};

/** 스네어/클랩 — 밴드패스 노이즈(2·4박 백비트용). */
export const scheduleSnare = (
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  peak: number,
): void => {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1900, startAt);
  filter.Q.setValueAtTime(0.7, startAt);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.12);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(startAt);
  src.stop(startAt + 0.16);
};

// 스케일(루트 기준 반음 오프셋) — 업비트라 전부 밝은 장조 계열.
export const MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10];
export const DORIAN = [0, 2, 3, 5, 7, 9, 10];
export const PENTATONIC_MAJOR = [0, 2, 4, 7, 9];
export const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10]; // 펑키/그루브용(♭7).
export const LYDIAN = [0, 2, 4, 6, 7, 9, 11]; // 살짝 둥둥 뜨는 밝음(#4).

/** 화음 톤(루트 반음 오프셋 묶음). */
export const MAJOR_TRIAD = [0, 4, 7];
export const MAJOR_SEVENTH = [0, 4, 7, 11];
export const ADD9 = [0, 4, 7, 14];
export const MINOR_ADD9 = [0, 3, 7, 14];

/**
 * 메이저 트라이어드 패드 화음을 한 묶음 길이로 깔아요(공통 헬퍼).
 * 모든 업비트 프리셋의 "코드 베드"로 재사용 — 음색만 type 으로 바꿉니다.
 */
export const scheduleChordBed = (
  sc: ScheduleContext,
  options: {
    rootMidi: number;
    chord: readonly number[];
    type: OscillatorType;
    peak: number;
    cutoff: number;
    attackRatio?: number;
  },
): void => {
  const { ctx, out, startAt, beatDuration, beats } = sc;
  const { rootMidi, chord, type, peak, cutoff, attackRatio = 0.25 } = options;
  chord.forEach((semis, i) => {
    scheduleVoice(ctx, out, {
      type,
      frequency: midiToFreq(rootMidi + semis),
      startAt,
      duration: beatDuration * beats * 0.98,
      peak,
      attackRatio,
      cutoff,
      detune: i === 1 ? 5 : i === 2 ? -5 : 0, // 살짝 코러스감.
      pan: chord.length <= 1 ? 0 : (i / (chord.length - 1) - 0.5) * 0.72,
    });
  });
};


/** 한 묶음(1회 schedule)의 길이(초). */
export const barDuration = (preset: BgmPreset): number => preset.beatDuration * preset.beatsPerBar;
