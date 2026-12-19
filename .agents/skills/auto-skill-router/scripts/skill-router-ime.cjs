'use strict';
/**
 * skill-router-ime.cjs: Deterministic Bidirectional 2-Beolsik (두벌식) Hangul <-> QWERTY IME Transducer.
 * Recovers Korean/English IME toggle mistypes in <15 us with zero overhead on normal queries:
 *  - Hangul/Jamo -> QWERTY: "ㅈ듀헤ㅕ" / "ㅈㄷㅠㅎㅔㅕ" -> "webgpu", "ㅔㅣ묮갸홋" -> "playwright", "ㅠㅣ둥ㄷㄱ" -> "blender"
 *  - QWERTY -> Hangul: "tkdjqrPghlrtj" -> "사업계획서", "qmfjtl" -> "브러시", "akwcnaqjq" -> "맞춤법", "dbsans" -> "윤문"
 */
const CHO_QWERTY = [
  'r', 'R', 's', 'e', 'E', 'f', 'a', 'q', 'Q', 't',
  'T', 'd', 'w', 'W', 'c', 'z', 'x', 'v', 'g',
];
const JUNG_QWERTY = [
  'k', 'o', 'i', 'O', 'j', 'p', 'u', 'P', 'h', 'hk', 'ho',
  'hl', 'y', 'n', 'nj', 'np', 'nl', 'b', 'm', 'ml', 'l',
];
const JONG_QWERTY = [
  '', 'r', 'R', 'rt', 's', 'sw', 'sg', 'e', 'f', 'fr', 'fa', 'fq', 'ft', 'fx',
  'fv', 'fg', 'a', 'q', 'qt', 't', 'T', 'd', 'w', 'c', 'z', 'x', 'v', 'g',
];
const COMPAT_CONSONANT_QWERTY = [
  'r', 'R', 'rt', 's', 'sw', 'sg', 'e', 'E', 'f', 'fr', 'fa', 'fq', 'ft', 'fx', 'fv',
  'fg', 'a', 'q', 'Q', 'qt', 't', 'T', 'd', 'w', 'W', 'c', 'z', 'x', 'v', 'g',
];
const CHO_COMPAT_CODE = [
  0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145,
  0x3146, 0x3147, 0x3148, 0x3149, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e,
];
// Key -> { isVowel, cho, jung, jong }
const SHIFT_DISTINCT = new Set(['Q', 'W', 'E', 'R', 'T', 'O', 'P']);
const KEY_SPECS = {
  r: [0, 0, 1], R: [0, 1, 2], s: [0, 2, 4], e: [0, 3, 7], E: [0, 4, 0],
  f: [0, 5, 8], a: [0, 6, 16], q: [0, 7, 17], Q: [0, 8, 0], t: [0, 9, 19],
  T: [0, 10, 20], d: [0, 11, 21], w: [0, 12, 22], W: [0, 13, 0], c: [0, 14, 23],
  z: [0, 15, 24], x: [0, 16, 25], v: [0, 17, 26], g: [0, 18, 27],
  k: [1, 0, 0], o: [1, 1, 0], i: [1, 2, 0], O: [1, 3, 0], j: [1, 4, 0],
  p: [1, 5, 0], u: [1, 6, 0], P: [1, 7, 0], h: [1, 8, 0], y: [1, 12, 0],
  n: [1, 13, 0], b: [1, 17, 0], m: [1, 18, 0], l: [1, 20, 0],
};
// Single jongseong -> choseong index when a vowel follows (도깨비불 연음 분리)
const JONG_TO_CHO = new Int8Array(28).fill(-1);
JONG_TO_CHO[1] = 0; JONG_TO_CHO[2] = 1; JONG_TO_CHO[4] = 2; JONG_TO_CHO[7] = 3;
JONG_TO_CHO[8] = 5; JONG_TO_CHO[16] = 6; JONG_TO_CHO[17] = 7; JONG_TO_CHO[19] = 9;
JONG_TO_CHO[20] = 10; JONG_TO_CHO[21] = 11; JONG_TO_CHO[22] = 12; JONG_TO_CHO[23] = 14;
JONG_TO_CHO[24] = 15; JONG_TO_CHO[25] = 16; JONG_TO_CHO[26] = 17; JONG_TO_CHO[27] = 18;
// Compound jongseong split: jongIdx -> [remainJong, nextCho]
const COMPOUND_JONG_SPLIT = {
  3: [1, 9], 5: [4, 12], 6: [4, 18], 9: [8, 0], 10: [8, 6], 11: [8, 7],
  12: [8, 9], 13: [8, 16], 14: [8, 17], 15: [8, 18], 18: [17, 9],
};
function combineJung(j1, j2) {
  if (j1 === 8) { if (j2 === 0) return 9; if (j2 === 1) return 10; if (j2 === 20) return 11; }
  if (j1 === 13) { if (j2 === 4) return 14; if (j2 === 5) return 15; if (j2 === 20) return 16; }
  if (j1 === 18 && j2 === 20) return 19;
  return -1;
}
function combineJong(jong1, nextCho) {
  if (jong1 === 1 && nextCho === 9) return 3;
  if (jong1 === 4) { if (nextCho === 12) return 5; if (nextCho === 18) return 6; }
  if (jong1 === 8) {
    if (nextCho === 0) return 9; if (nextCho === 6) return 10; if (nextCho === 7) return 11;
    if (nextCho === 9) return 12; if (nextCho === 16) return 13; if (nextCho === 17) return 14;
    if (nextCho === 18) return 15;
  }
  if (jong1 === 17 && nextCho === 9) return 18;
  return -1;
}
function hasCompatJamo(str) {
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    if (c >= 0x3131 && c <= 0x3163) return true;
  }
  return false;
}
function hangulToQwerty(str) {
  let out = '';
  let converted = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const sIdx = code - 0xac00;
      const jong = sIdx % 28;
      const jung = ((sIdx - jong) / 28) % 21;
      const cho = Math.trunc((sIdx - jong) / 28 / 21);
      out += CHO_QWERTY[cho] + JUNG_QWERTY[jung] + JONG_QWERTY[jong];
      converted += 1;
    } else if (code >= 0x3131 && code <= 0x314e) {
      out += COMPAT_CONSONANT_QWERTY[code - 0x3131];
      converted += 1;
    } else if (code >= 0x314f && code <= 0x3163) {
      out += JUNG_QWERTY[code - 0x314f];
      converted += 1;
    } else {
      out += str[i];
    }
  }
  return converted > 0 ? out.toLowerCase() : null;
}
function qwertyToHangul(str) {
  if (!str || str.length < 4 || !/^[A-Za-z]+$/.test(str)) return null;
  let out = '';
  let cho = -1;
  let jung = -1;
  let jong = 0;
  const flush = () => {
    if (cho >= 0 && jung >= 0) out += String.fromCharCode(0xac00 + (cho * 21 + jung) * 28 + jong);
    else if (cho >= 0) out += String.fromCharCode(CHO_COMPAT_CODE[cho]);
    else if (jung >= 0) out += String.fromCharCode(0x314f + jung);
    cho = -1; jung = -1; jong = 0;
  };
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    const key = SHIFT_DISTINCT.has(ch) ? ch : ch.toLowerCase();
    const spec = KEY_SPECS[key];
    if (!spec) { flush(); out += ch; continue; }
    if (spec[0] === 0) {
      const cCho = spec[1];
      const cJong = spec[2];
      if (cho < 0) { cho = cCho; }
      else if (jung < 0) { flush(); cho = cCho; }
      else if (jong === 0) {
        if (cJong > 0) jong = cJong;
        else { flush(); cho = cCho; }
      } else {
        const comp = combineJong(jong, cCho);
        if (comp > 0) jong = comp;
        else { flush(); cho = cCho; }
      }
    } else {
      const vJung = spec[1];
      if (cho < 0) {
        if (jung >= 0) {
          const compV = combineJung(jung, vJung);
          if (compV >= 0) { jung = compV; flush(); }
          else { flush(); jung = vJung; }
        } else { jung = vJung; }
      } else if (jung < 0) {
        jung = vJung;
      } else if (jong === 0) {
        const compV = combineJung(jung, vJung);
        if (compV >= 0) jung = compV;
        else { flush(); jung = vJung; }
      } else {
        const split = COMPOUND_JONG_SPLIT[jong];
        if (split) {
          jong = split[0];
          const nextCho = split[1];
          flush();
          cho = nextCho;
          jung = vJung;
        } else {
          const nextCho = JONG_TO_CHO[jong];
          jong = 0;
          flush();
          cho = nextCho;
          jung = vJung;
        }
      }
    }
  }
  flush();
  return out;
}
module.exports = { hasCompatJamo, hangulToQwerty, qwertyToHangul };
