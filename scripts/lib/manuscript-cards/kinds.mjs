// 그림 종류별 판형 — viewBox·시트 크기·판 안쪽 영역·기울기·안내선·용량 상한.
// 진입·빈 화면만 기울인다(앞장 −1.7°, 뒷장 +2.4°). 구역 머리·장르 컷은 0°.

const KB = 1024;

/** 종류 → 방향별 판형. 방향이 하나뿐인 종류는 "single" 만 둔다. */
export const KINDS = {
  entry: {
    maxBytes: 40 * KB,
    guides: "full",
    formats: {
      wide: { W: 960, H: 720, sheet: { w: 800, h: 590 }, margin: { x: 48, y: 44 }, tilt: -1.7, backTilt: 2.4 },
      tall: { W: 720, H: 960, sheet: { w: 590, h: 800 }, margin: { x: 44, y: 48 }, tilt: -1.4, backTilt: 2.1 },
    },
  },
  empty: {
    maxBytes: 24 * KB,
    guides: "corners",
    formats: {
      single: { W: 480, H: 360, sheet: { w: 400, h: 290 }, margin: { x: 30, y: 30 }, tilt: -1.7, backTilt: 2.4 },
    },
  },
  head: {
    maxBytes: 20 * KB,
    guides: "corners",
    formats: {
      single: { W: 960, H: 300, sheet: { w: 920, h: 262 }, margin: { x: 26, y: 24 }, tilt: 0, backTilt: 0 },
    },
  },
  genre: {
    maxBytes: 20 * KB,
    guides: "corners",
    formats: {
      single: { W: 480, H: 360, sheet: { w: 444, h: 324 }, margin: { x: 22, y: 22 }, tilt: 0, backTilt: 0 },
    },
  },
};

/** 예전 진입 그림 16장(펜·붓·콘티 등 망점이 많은 그림)은 생성기의 기존 상한 60KB 를 지킨다. */
export const LEGACY_ENTRY_MAX_BYTES = 60 * KB;

/** 종류·방향 → 판형과 시트가 viewBox 안에 놓이는 자리. */
export function kindLayout(kind, orient) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`알 수 없는 그림 종류: ${kind}`);
  const format = spec.formats[orient];
  if (!format) throw new Error(`${kind} 종류에는 ${orient} 판형이 없습니다`);
  const { W, H, sheet, margin, tilt, backTilt } = format;
  const area = { x: margin.x, y: margin.y, w: sheet.w - margin.x * 2, h: sheet.h - margin.y * 2 };
  const cx = W / 2;
  const cy = H / 2 + (kind === "entry" ? 6 : 0);
  return {
    kind,
    orient,
    wide: orient !== "tall",
    W,
    H,
    sheet,
    area,
    tilt,
    backTilt,
    guides: spec.guides,
    origin: { cx, cy, sx: cx - sheet.w / 2, sy: cy - sheet.h / 2 },
    /** 960 폭 기준 선 굵기를 이 판형에 맞춘 배율. */
    unit: Math.min(W, H) / 720,
  };
}

/** 종류의 방향 목록(파일 이름 꼬리). single 은 꼬리 없이 `<이름>.svg`. */
export function kindOrients(kind) {
  return Object.keys(KINDS[kind].formats);
}

export function fileNameFor(name, orient) {
  return orient === "single" ? `${name}.svg` : `${name}-${orient}.svg`;
}
