import {
  ADD9,
  DORIAN,
  LYDIAN,
  MAJOR,
  MAJOR_SEVENTH,
  MAJOR_TRIAD,
  MINOR_ADD9,
  MIXOLYDIAN,
  NATURAL_MINOR,
  PENTATONIC_MAJOR,
  midiToFreq,
  scheduleChordBed,
  scheduleHat,
  scheduleKick,
  scheduleSnare,
  scheduleVoice,
  secureRandom,
  type BgmPreset,
} from "./audio-bgm-synth";

/**
 * **애니메이션 OST·웹툰 장르·사이트 작업용** 생성형 무드 카탈로그.
 * 기존 id는 저장 설정 호환을 위해 유지하고, 저자극 읽기·창작·미스터리·로판 테마를 확장한다.
 */
export const BGM_PRESETS: readonly BgmPreset[] = [
  {
    // 🌅 청춘 오프닝 — C 메이저 I–V–vi–IV + 질주하는 펜타토닉 리드.
    id: "pop",
    name: "청춘 오프닝",
    emoji: "🌅",
    beatDuration: 0.3, // ≈100 BPM(8분음표 그리드).
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 60; // C4
      // I–V–vi–IV — 마디마다 루트 이동(C·G·Am·F 느낌).
      const progression = [0, 7, 9, 5];
      const rootShift = progression[bar % progression.length] ?? 0;
      // 메이저7 패드(따뜻+밝음).
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: MAJOR_SEVENTH,
        type: "triangle",
        peak: 0.05,
        cutoff: 2200,
      });
      // 둥근 베이스(루트 한 옥타브 아래, 4분음표).
      for (let b = 0; b < beats; b += 4) {
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root - 12 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 3.4,
          peak: 0.11,
          attackRatio: 0.1,
          cutoff: 600,
        });
      }
      // 통통 튀는 리드 아르페지오(메이저 펜타토닉, 8분음표).
      for (let b = 0; b < beats; b++) {
        const degree = PENTATONIC_MAJOR[(bar * 2 + b) % PENTATONIC_MAJOR.length] ?? 0;
        const octave = b % 4 === 0 ? 12 : 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + rootShift + degree + octave),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 0.85,
          peak: 0.024,
          attackRatio: 0.06,
          cutoff: 2600,
        });
      }
      // 비트: 4-on-the-floor 킥 + 8분 하이햇 + 2·4박 클랩.
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.16);
      for (let b = 0; b < beats; b += 2) {
        scheduleHat(ctx, out, startAt + b * beatDuration, b % 4 === 0 ? 0.05 : 0.035);
      }
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.06);
    },
  },
  {
    // ✦ 별빛 마법소녀 — D 메이저, 종소리 같은 빠른 아르페지오와 가벼운 펄스.
    id: "chiptune",
    name: "별빛 마법소녀",
    emoji: "✦",
    beatDuration: 0.2,
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 62; // D4
      // I–vi–IV–V(밝고 신나는 진행).
      const progression = [0, 9, 5, 7];
      const rootShift = progression[bar % progression.length] ?? 0;
      // 펄스 베이스(8분음표 펌프).
      for (let b = 0; b < beats; b += 2) {
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 24 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.6,
          peak: 0.045,
          attackRatio: 0.04,
          cutoff: 900,
        });
      }
      // 메인 칩튠 아르페지오 — 트라이어드를 빠르게 훑어요.
      const arp = MAJOR_TRIAD;
      for (let b = 0; b < beats; b++) {
        const semis = arp[b % arp.length] ?? 0;
        const octave = b % 6 >= 3 ? 12 : 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + rootShift + semis + octave),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 0.95,
          peak: 0.025,
          attackRatio: 0.02,
          cutoff: 3000,
        });
      }
      // 윗 멜로디 카운터라인(메이저, 듬성듬성).
      for (let b = 0; b < beats; b += 4) {
        const degree = MAJOR[(bar + b) % MAJOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + rootShift + 12 + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 3,
          peak: 0.035,
          attackRatio: 0.05,
          cutoff: 3400,
        });
      }
      // 가벼운 비트(빠른 템포라 4박 킥 + 오프비트 하이햇).
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.13);
      for (let b = 2; b < beats; b += 4) scheduleHat(ctx, out, startAt + b * beatDuration, 0.03);
    },
  },
  {
    // 🌸 로맨스 산책 — E 믹솔리디안, 살짝 엇박인 발걸음과 부드러운 코드 스탭.
    id: "funky",
    name: "로맨스 산책",
    emoji: "🌸",
    beatDuration: 0.25,
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 64; // E4
      const progression = [0, 0, 5, 7]; // I–I–IV–V 그루브 루프.
      const rootShift = progression[bar % progression.length] ?? 0;
      // 당김음(syncopated) 펑크 베이스 — 16분 자리 일부만 때려 그루브를 만들어요.
      const bassHits = [0, 3, 6, 7, 10, 11, 14];
      bassHits.forEach((b) => {
        const degree = MIXOLYDIAN[(bar + b) % MIXOLYDIAN.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 24 + rootShift + (b % 7 === 0 ? 0 : degree % 12)),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.4,
          peak: 0.06,
          attackRatio: 0.04,
          cutoff: 1100,
        });
      });
      // 와카(wah) 코드 스탭 — 오프비트에 짧게 끊어 치는 메이저 화음.
      const stabAt = [2, 6, 10, 14];
      stabAt.forEach((b) => {
        MAJOR_TRIAD.forEach((semis, i) => {
          scheduleVoice(ctx, out, {
            type: "triangle",
            frequency: midiToFreq(root + rootShift + semis),
            startAt: startAt + b * beatDuration,
            duration: beatDuration * 1.1,
            peak: 0.022,
            attackRatio: 0.05,
            cutoff: 2400,
            detune: i === 1 ? 6 : 0,
          });
        });
      });
      // 디스코 비트: 4-on-the-floor 킥 + 백비트 스네어 + 오픈 하이햇 오프비트.
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.15);
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.07);
      for (let b = 2; b < beats; b += 4) scheduleHat(ctx, out, startAt + b * beatDuration, 0.05, 0.08);
    },
  },
  {
    // ⚔️ 판타지 모험 — A 리디안, 넓은 add9 패드 + 옥타브 베이스 + 영웅적인 리드.
    id: "synthwave",
    name: "판타지 모험",
    emoji: "⚔️",
    beatDuration: 0.34, // ≈88 BPM, 8분 펄스.
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 69; // A4
      const progression = [0, 5, 7, 4]; // I–IV–V–iii(살짝 드라마틱한 밝음).
      const rootShift = progression[bar % progression.length] ?? 0;
      // 넓은 saw add9 패드.
      scheduleChordBed(sc, {
        rootMidi: root - 12 + rootShift,
        chord: ADD9,
        type: "triangle",
        peak: 0.035,
        cutoff: 1500,
        attackRatio: 0.3,
      });
      // 신스웨이브 옥타브 베이스 펄스(8분음표, 루트↔옥타브).
      for (let b = 0; b < beats; b += 2) {
        const oct = (b / 2) % 2 === 0 ? 0 : 12;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 24 + rootShift + oct),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.7,
          peak: 0.05,
          attackRatio: 0.05,
          cutoff: 800,
        });
      }
      // 반짝이는 리드 아르페지오(리디안 #4 가 레트로 느낌).
      for (let b = 0; b < beats; b++) {
        if (b % 2 === 0 || secureRandom() > 0.6) {
          const degree = LYDIAN[(bar * 2 + b) % LYDIAN.length] ?? 0;
          scheduleVoice(ctx, out, {
            type: "triangle",
            frequency: midiToFreq(root + rootShift + degree + (b % 8 >= 4 ? 12 : 0)),
            startAt: startAt + b * beatDuration,
            duration: beatDuration * 1.3,
            peak: 0.03,
            attackRatio: 0.04,
            cutoff: 3600,
          });
        }
      }
      // 가벼운 비트: 4박 킥 + 백비트 스네어 + 8분 하이햇.
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.14);
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.05);
      for (let b = 1; b < beats; b += 2) scheduleHat(ctx, out, startAt + b * beatDuration, 0.03);
    },
  },
  {
    // 🌈 엔딩 크레딧 — F 메이저, 여운 있는 add9와 웃으며 돌아보는 상승 멜로디.
    id: "happy",
    name: "엔딩 크레딧",
    emoji: "🌈",
    beatDuration: 0.27, // ≈110 BPM, 8분 그리드.
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 65; // F4
      // I–IV–V–I(가장 밝고 결정적인 진행).
      const progression = [0, 5, 7, 0];
      const rootShift = progression[bar % progression.length] ?? 0;
      // add9 패드로 활기.
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: ADD9,
        type: "triangle",
        peak: 0.045,
        cutoff: 2600,
      });
      // 점프하는 베이스(루트→5도 바운스).
      for (let b = 0; b < beats; b += 2) {
        const fifth = (b / 2) % 2 === 1 ? 7 : 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 12 + rootShift + fifth),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.5,
          peak: 0.08,
          attackRatio: 0.08,
          cutoff: 900,
        });
      }
      // 밝은 멜로디 아르페지오(트라이어드 + 옥타브 점프, 신나게).
      const jump = [...MAJOR_TRIAD, 12, 7, 4];
      for (let b = 0; b < beats; b++) {
        const semis = jump[(bar + b) % jump.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + rootShift + semis),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 0.9,
          peak: 0.03,
          attackRatio: 0.05,
          cutoff: 2900,
        });
      }
      // 축제 비트: 4박 킥 + 2·4박 박수(스네어×2 살짝 겹쳐 박수감) + 8분 하이햇.
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.15);
      for (let b = 4; b < beats; b += 8) {
        scheduleSnare(ctx, out, startAt + b * beatDuration, 0.06);
        scheduleSnare(ctx, out, startAt + b * beatDuration + 0.02, 0.04); // 박수 더블.
      }
      for (let b = 2; b < beats; b += 2) scheduleHat(ctx, out, startAt + b * beatDuration, 0.035);
    },
  },
  {
    // ⚡ 열혈 배틀 — E 마이너 / 왕도 펜타토닉, 강렬한 리프와 하이텐션 비트.
    id: "battle",
    name: "열혈 배틀",
    emoji: "⚡",
    beatDuration: 0.22, // 쾌속 BPM
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 64; // E4
      const progression = [0, 3, 5, 7]; // i-III-iv-V 강렬한 배틀 루프
      const rootShift = progression[bar % progression.length] ?? 0;
      // 옥타브 파워 듀얼 베이스
      for (let b = 0; b < beats; b += 2) {
        scheduleVoice(ctx, out, {
          type: "sawtooth",
          frequency: midiToFreq(root - 24 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.5,
          peak: 0.06,
          attackRatio: 0.02,
          cutoff: 1400,
        });
      }
      // 배틀 펜타토닉 질주 리드
      const riff = [0, 3, 5, 7, 10, 12, 10, 7];
      for (let b = 0; b < beats; b++) {
        const semis = riff[b % riff.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "square",
          frequency: midiToFreq(root + rootShift + semis),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 0.8,
          peak: 0.025,
          attackRatio: 0.03,
          cutoff: 2800,
        });
      }
      // 드럼 타격감 (헤비 킥 + 연속 하이햇 + 백비트 스네어)
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.18);
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.08);
      for (let b = 1; b < beats; b += 2) scheduleHat(ctx, out, startAt + b * beatDuration, 0.045);
    },
  },
  {
    // 🎐 일상 코미디 — G 메이저, 목금/글록켄슈필 같은 톡톡 튀는 멜로디.
    id: "slice_of_life",
    name: "일상 코미디",
    emoji: "🎐",
    beatDuration: 0.24,
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 67; // G4
      const progression = [0, 5, 7, 0];
      const rootShift = progression[bar % progression.length] ?? 0;
      // 통통 튀는 바운스 베이스
      for (let b = 0; b < beats; b += 4) {
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 19 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.5,
          peak: 0.07,
          attackRatio: 0.05,
          cutoff: 900,
        });
      }
      // 맑은 16분음표 목금/벨 아르페지오
      for (let b = 0; b < beats; b++) {
        if (b % 3 !== 0) {
          const degree = PENTATONIC_MAJOR[(b + bar) % PENTATONIC_MAJOR.length] ?? 0;
          scheduleVoice(ctx, out, {
            type: "sine",
            frequency: midiToFreq(root + 12 + rootShift + degree),
            startAt: startAt + b * beatDuration,
            duration: beatDuration * 0.7,
            peak: 0.035,
            attackRatio: 0.02,
            cutoff: 4000,
          });
        }
      }
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.12);
      for (let b = 2; b < beats; b += 4) scheduleHat(ctx, out, startAt + b * beatDuration, 0.03);
    },
  },
  {
    // 🌌 감성 시티팝 — A 메이저 7th, 플랑크톤 빛나는 레트로 레전드 OST 분위기.
    id: "citypop",
    name: "감성 시티팝",
    emoji: "🌌",
    beatDuration: 0.28,
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 69; // A4
      const progression = [0, 5, 2, 7]; // IV-V-iii-vi 변형
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root - 12 + rootShift,
        chord: MAJOR_SEVENTH,
        type: "triangle",
        peak: 0.04,
        cutoff: 1800,
        attackRatio: 0.3,
      });
      // 슬랩 느낌의 엇박 신스 베이스
      const bassPattern = [0, 3, 6, 10, 12, 14];
      bassPattern.forEach((b) => {
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 24 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.2,
          peak: 0.055,
          attackRatio: 0.04,
          cutoff: 1200,
        });
      });
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.14);
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.06);
      for (let b = 2; b < beats; b += 4) scheduleHat(ctx, out, startAt + b * beatDuration, 0.045, 0.09);
    },
  },
  {
    // 🏆 영웅의 각성 — D 클라이맥스, 벅차오르는 하모닉 팡파레와 웅장한 아르페지오.
    id: "climax",
    name: "영웅의 각성",
    emoji: "🏆",
    beatDuration: 0.26,
    beatsPerBar: 16,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 62; // D4
      const progression = [0, 7, 9, 5]; // 벅차오르는 왕도 진행
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: ADD9,
        type: "triangle",
        peak: 0.05,
        cutoff: 2400,
        attackRatio: 0.2,
      });
      for (let b = 0; b < beats; b += 2) {
        scheduleVoice(ctx, out, {
          type: "sawtooth",
          frequency: midiToFreq(root - 12 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.6,
          peak: 0.06,
          attackRatio: 0.05,
          cutoff: 1000,
        });
      }
      for (let b = 0; b < beats; b++) {
        const semis = MAJOR[(bar + b) % MAJOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + 12 + rootShift + semis),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 0.9,
          peak: 0.03,
          attackRatio: 0.04,
          cutoff: 3200,
        });
      }
      for (let b = 0; b < beats; b += 4) scheduleKick(ctx, out, startAt + b * beatDuration, 0.16);
      for (let b = 4; b < beats; b += 8) scheduleSnare(ctx, out, startAt + b * beatDuration, 0.07);
      for (let b = 1; b < beats; b += 2) scheduleHat(ctx, out, startAt + b * beatDuration, 0.04);
    },
  },
  {
    // 🎨 작가의 작업실 — 낮은 피아노 질감과 넓은 메이저7 패드. 긴 작업 세션용 저자극 포커스.
    id: "atelier_focus",
    name: "작가의 작업실",
    emoji: "🎨",
    beatDuration: 0.42,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 60; // C4
      const progression = [0, 5, 9, 7];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root - 12 + rootShift,
        chord: MAJOR_SEVENTH,
        type: "sine",
        peak: 0.026,
        cutoff: 1450,
        attackRatio: 0.42,
      });
      for (let b = 0; b < beats; b += 3) {
        const degree = PENTATONIC_MAJOR[(bar + b / 3) % PENTATONIC_MAJOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.2,
          peak: 0.027,
          attackRatio: 0.05,
          cutoff: 2100,
          pan: b % 6 === 0 ? -0.22 : 0.22,
        });
      }
      for (let b = 1; b < beats; b += 4) {
        scheduleHat(ctx, out, startAt + b * beatDuration, 0.009, 0.08);
      }
    },
  },
  {
    // 📚 밤의 자료실 — 느린 add9 패드와 드문 벨. 검색·학습·자료 읽기에 맞춘 정적 앰비언스.
    id: "library_night",
    name: "밤의 자료실",
    emoji: "📚",
    beatDuration: 0.5,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 62; // D4
      const progression = [0, 7, 5, 9];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root - 12 + rootShift,
        chord: ADD9,
        type: "sine",
        peak: 0.022,
        cutoff: 1250,
        attackRatio: 0.48,
      });
      scheduleVoice(ctx, out, {
        type: "sine",
        frequency: midiToFreq(root - 24 + rootShift),
        startAt,
        duration: beatDuration * beats * 0.92,
        peak: 0.035,
        attackRatio: 0.28,
        cutoff: 520,
      });
      for (let b = 2; b < beats; b += 4) {
        const degree = LYDIAN[(bar + b) % LYDIAN.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root + 12 + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.8,
          peak: 0.018,
          attackRatio: 0.04,
          cutoff: 3800,
          pan: b % 8 === 2 ? -0.38 : 0.38,
        });
      }
    },
  },
  {
    // 👑 로판 무도회 — 3박 왈츠 펄스와 실내악풍 화음. 로맨스 판타지·캐릭터 페이지용.
    id: "royal_waltz",
    name: "로판 무도회",
    emoji: "👑",
    beatDuration: 0.34,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 67; // G4
      const progression = [0, 5, 9, 7];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root - 12 + rootShift,
        chord: MAJOR_SEVENTH,
        type: "triangle",
        peak: 0.032,
        cutoff: 2300,
        attackRatio: 0.24,
      });
      for (let b = 0; b < beats; b += 3) {
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root - 24 + rootShift),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.5,
          peak: 0.055,
          attackRatio: 0.06,
          cutoff: 700,
        });
        for (const offset of [1, 2]) {
          MAJOR_TRIAD.forEach((semitone, index) => {
            scheduleVoice(ctx, out, {
              type: "triangle",
              frequency: midiToFreq(root + rootShift + semitone),
              startAt: startAt + (b + offset) * beatDuration,
              duration: beatDuration * 0.78,
              peak: 0.012,
              attackRatio: 0.05,
              cutoff: 2600,
              pan: (index - 1) * 0.24,
            });
          });
        }
      }
      for (let b = 0; b < beats; b += 3) {
        const degree = MAJOR[(bar + b / 3) % MAJOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root + 12 + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.4,
          peak: 0.024,
          attackRatio: 0.08,
          cutoff: 3900,
          pan: b % 6 === 0 ? -0.3 : 0.3,
        });
      }
    },
  },
  {
    // 🔍 비밀의 복선 — D 도리안 기반의 저역 펄스와 유리성 단서음. 미스터리·운세·분석 페이지용.
    id: "mystery_noir",
    name: "비밀의 복선",
    emoji: "🔍",
    beatDuration: 0.4,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 50; // D3
      const progression = [0, 3, 7, 5];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: MINOR_ADD9,
        type: "sine",
        peak: 0.026,
        cutoff: 1050,
        attackRatio: 0.5,
      });
      for (let b = 0; b < beats; b += 2) {
        const degree = DORIAN[(bar + b) % DORIAN.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 12 + rootShift + (b % 4 === 0 ? 0 : degree)),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.25,
          peak: 0.032,
          attackRatio: 0.08,
          cutoff: 780,
          pan: b % 4 === 0 ? -0.12 : 0.12,
        });
      }
      for (const b of [3, 8, 11]) {
        const degree = NATURAL_MINOR[(bar + b) % NATURAL_MINOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root + 24 + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.9,
          peak: 0.018,
          attackRatio: 0.03,
          cutoff: 4200,
          pan: b === 8 ? 0.4 : -0.4,
        });
      }
      for (let b = 1; b < beats; b += 4) scheduleHat(ctx, out, startAt + b * beatDuration, 0.008, 0.11);
    },
  },
  {
    // 🌿 힐링 산책 — 따뜻한 펜타토닉 플럭과 숨 쉬는 저역. 소개·지원·휴식 페이지용.
    id: "healing_walk",
    name: "힐링 산책",
    emoji: "🌿",
    beatDuration: 0.38,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 57; // A3
      const progression = [0, 5, 2, 7];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: ADD9,
        type: "sine",
        peak: 0.024,
        cutoff: 1650,
        attackRatio: 0.38,
      });
      for (let b = 0; b < beats; b += 3) {
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root - 12 + rootShift + (b % 6 === 0 ? 0 : 7)),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.4,
          peak: 0.04,
          attackRatio: 0.08,
          cutoff: 850,
        });
      }
      for (let b = 1; b < beats; b += 2) {
        const degree = PENTATONIC_MAJOR[(bar * 2 + b) % PENTATONIC_MAJOR.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "triangle",
          frequency: midiToFreq(root + 12 + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 1.18,
          peak: 0.018,
          attackRatio: 0.04,
          cutoff: 2500,
          pan: b % 4 === 1 ? -0.32 : 0.32,
        });
      }
    },
  },
  {
    // 🌠 세계관 항해 — 리디안 장패드와 먼 별빛 아르페지오. 세계관·기술·3D 탐색 페이지용.
    id: "worldbuilding",
    name: "세계관 항해",
    emoji: "🌠",
    beatDuration: 0.52,
    beatsPerBar: 12,
    schedule: (sc) => {
      const { ctx, out, startAt, beatDuration, beats, bar } = sc;
      const root = 53; // F3
      const progression = [0, 7, 5, 2];
      const rootShift = progression[bar % progression.length] ?? 0;
      scheduleChordBed(sc, {
        rootMidi: root + rootShift,
        chord: ADD9,
        type: "sine",
        peak: 0.028,
        cutoff: 1350,
        attackRatio: 0.55,
      });
      scheduleVoice(ctx, out, {
        type: "triangle",
        frequency: midiToFreq(root - 12 + rootShift),
        startAt,
        duration: beatDuration * beats * 0.94,
        peak: 0.028,
        attackRatio: 0.35,
        cutoff: 560,
      });
      for (let b = 0; b < beats; b += 2) {
        const degree = LYDIAN[(bar + b / 2) % LYDIAN.length] ?? 0;
        scheduleVoice(ctx, out, {
          type: "sine",
          frequency: midiToFreq(root + 24 + rootShift + degree),
          startAt: startAt + b * beatDuration,
          duration: beatDuration * 2.3,
          peak: 0.014,
          attackRatio: 0.08,
          cutoff: 4300,
          pan: b % 4 === 0 ? -0.46 : 0.46,
        });
      }
    },
  },
];
