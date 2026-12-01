/**
 * 필터 갤러리 · QR 코드 그리기(`render.qr-code`) — 글자(주소·계정 이름 등)를 QR 코드로 만들어 그림 위 정한 자리에 그린다.
 *
 * ibisPaint 강좌 145 "Filter (Draw): QR Code"(https://ibispaint.com/lecture/index.jsp?no=145 — 글자를 넣고 QR 코드 크기와 색을
 * 고른 뒤 위치를 정한다)의 공개 설명을 기능 설명으로 삼아 새로 구현했다. 기호(모듈 행렬)는 ISO/IEC 18004 를 구현한 `qrcode`
 * 패키지(MIT, 이미 제품 의존성)의 `create` 가 만들고, 이 파일은 그 행렬을 그림에 그리는 일만 한다.
 *   - 크기는 짧은 변의 %, 위치는 QR 가운데의 가로·세로 %다. 여백(조용한 영역)은 모듈 칸 수로 받는다(표준 권장 4칸).
 *   - 픽셀 한 칸이 덮는 모듈 칸 넓이를 정확히 나눠(상자 적분) 어두운 몫·밝은 몫을 구하고, 그 색을 원래 그림 위에 덮어 그린다.
 *     모듈이 픽셀보다 작거나 경계가 픽셀 가운데 걸려도 계단 없이 그린다. 밝은 칸 칠하기를 끄면 어두운 모듈만 그린다.
 *   - 글자가 비었거나 너무 길어 기호를 만들 수 없으면 그림을 바꾸지 않는다. 무작위성은 없고, 크기·위치가 %라 미리보기 배율과
 *     상관없이 같은 자리에 그린다.
 *
 * "QR Code" 는 DENSO WAVE INCORPORATED 의 등록상표다.
 *
 * cost 0.2 는 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림, 기본값 약 0.17단위 × 1.15). QR 사각형 안 픽셀만 다루고 픽셀마다
 * 모듈 몇 칸만 보므로 작업량은 QR 넓이(크기의 제곱)에 비례한다(크기 100% 실측 1.06 → costFor 1.15). 아주 긴 글자는 기호
 * 만들기(마스크 8개 평가)에 그림 크기와 상관없이 몇 ms 가 들어 작은 그림에서 픽셀당 몫이 커지지만, 큰 그림에서는 작아져 모델에
 * 넣지 않았다.
 */
import { create } from "qrcode";

import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramText,
  paramToggle,
  readColor,
  readSelect,
  readSlider,
  readText,
  readToggle,
} from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type QrLevel = "L" | "M" | "Q" | "H";

const QR_TEXT = paramText("text", "글자", "https://toonstudio.cloud", 300);
const QR_LEVEL = paramSelect<QrLevel>(
  "level",
  "오류 정정",
  paramChoices(["L", "L · 7%"], ["M", "M · 15%"], ["Q", "Q · 25%"], ["H", "H · 30%"]),
  "M",
);
const QR_SIZE = paramSlider("size", "크기", 5, 100, 35, "%");
const QR_CENTER_X = paramSlider("centerX", "가로 위치", 0, 100, 50, "%");
const QR_CENTER_Y = paramSlider("centerY", "세로 위치", 0, 100, 50, "%");
const QR_MARGIN = paramSlider("margin", "여백", 0, 8, 4, "칸");
const QR_DARK = paramColor("dark", "어두운 칸 색", "#000000");
const QR_LIGHT = paramColor("light", "밝은 칸 색", "#ffffff");
const QR_FILL_LIGHT = paramToggle("fillLight", "밝은 칸·여백 칠하기", true);

/** 작업량: 0.05 + 1.1 × (크기 비율)², 0.05 단위로 올림, 최소 0.2(기본값 크기 35% 에서 cost 와 같다). */
function qrCost(params: StudioFilterGalleryParams): number {
  const side = readSlider(params, QR_SIZE) / 100;
  return Math.max(0.2, Math.ceil((0.05 + 1.1 * side * side) * 20 - 1e-9) / 20);
}

/** 여백을 포함한 한 변 칸 수와 칸별 어두움(1)·밝음(0). 기호를 만들 수 없으면 null. */
function qrGrid(text: string, level: QrLevel, margin: number): { readonly total: number; readonly dark: Uint8Array } | null {
  let modules: { readonly size: number; get(row: number, column: number): number | boolean };
  try {
    modules = create(text, { errorCorrectionLevel: level }).modules;
  } catch {
    // 표준 용량(오류 정정 단계별 최대 바이트)을 넘는 글자는 기호를 만들 수 없다.
    return null;
  }
  const count = modules.size;
  const total = count + margin * 2;
  const dark = new Uint8Array(total * total);
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (modules.get(row, column)) dark[(row + margin) * total + column + margin] = 1;
    }
  }
  return { total, dark };
}

const qrCode: StudioFilterGalleryEffectDef = {
  id: "render.qr-code",
  category: "render",
  label: "QR 코드",
  description: "글자나 주소를 QR 코드로 만들어 그림 위에 그려요. 크기·위치·색과 오류 정정 단계를 고를 수 있어요.",
  references: ["ibisPaint · 그리기 필터 QR 코드(Filter (Draw): QR Code)"],
  params: [QR_TEXT, QR_LEVEL, QR_SIZE, QR_CENTER_X, QR_CENTER_Y, QR_MARGIN, QR_DARK, QR_LIGHT, QR_FILL_LIGHT],
  cost: 0.2,
  costFor: qrCost,
  apply(image, params) {
    const { width, height, data } = image;
    if (width === 0 || height === 0) return;
    const text = readText(params, QR_TEXT);
    if (text.length === 0) return;
    const grid = qrGrid(text, readSelect(params, QR_LEVEL), Math.round(readSlider(params, QR_MARGIN)));
    if (!grid) return;
    const { total, dark: darkCells } = grid;
    const side = (readSlider(params, QR_SIZE) / 100) * Math.min(width, height);
    const cell = side / total;
    if (!(cell > 0)) return;
    const left = (readSlider(params, QR_CENTER_X) / 100) * width - side / 2;
    const top = (readSlider(params, QR_CENTER_Y) / 100) * height - side / 2;
    const darkColor = readColor(params, QR_DARK), lightColor = readColor(params, QR_LIGHT);
    const fillLight = readToggle(params, QR_FILL_LIGHT);
    const cellArea = cell * cell;
    const x0 = Math.max(0, Math.floor(left)), x1 = Math.min(width, Math.ceil(left + side));
    const y0 = Math.max(0, Math.floor(top)), y1 = Math.min(height, Math.ceil(top + side));
    for (let y = y0; y < y1; y += 1) {
      // 픽셀 한 칸 [y, y+1] 을 모듈 좌표로 옮긴 세로 구간과 겹치는 행.
      const v0 = (y - top) / cell, v1 = (y + 1 - top) / cell;
      const r0 = Math.max(0, Math.floor(v0)), r1 = Math.min(total - 1, Math.ceil(v1) - 1);
      for (let x = x0; x < x1; x += 1) {
        const u0 = (x - left) / cell, u1 = (x + 1 - left) / cell;
        const c0 = Math.max(0, Math.floor(u0)), c1 = Math.min(total - 1, Math.ceil(u1) - 1);
        let darkArea = 0, lightArea = 0;
        for (let row = r0; row <= r1; row += 1) {
          const overlapY = Math.min(v1, row + 1) - Math.max(v0, row);
          if (overlapY <= 0) continue;
          for (let column = c0; column <= c1; column += 1) {
            const overlapX = Math.min(u1, column + 1) - Math.max(u0, column);
            if (overlapX <= 0) continue;
            if (darkCells[row * total + column]) darkArea += overlapX * overlapY;
            else lightArea += overlapX * overlapY;
          }
        }
        // 모듈 좌표 넓이 × 칸 넓이 = 픽셀 넓이(0..1) 중 어두운·밝은 몫.
        const coverDark = darkArea * cellArea, coverLight = fillLight ? lightArea * cellArea : 0;
        const sourceAlpha = Math.min(1, coverDark + coverLight);
        if (sourceAlpha <= 0) continue;
        const scaleToAlpha = sourceAlpha / (coverDark + coverLight);
        const offset = (y * width + x) * 4;
        const destinationAlpha = data[offset + 3]! / 255;
        const keep = destinationAlpha * (1 - sourceAlpha);
        const outAlpha = sourceAlpha + keep;
        for (let channel = 0; channel < 3; channel += 1) {
          // 미리 곱한 원본 색(어두운 몫 + 밝은 몫)을 원래 색 위에 덮는다(source-over).
          const source = (darkColor[channel]! * coverDark + lightColor[channel]! * coverLight) * scaleToAlpha;
          data[offset + channel] = Math.round((source + data[offset + channel]! * keep) / outAlpha);
        }
        data[offset + 3] = Math.round(outAlpha * 255);
      }
    }
  },
};

export const STUDIO_FILTER_GALLERY_QR_CODE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [qrCode];
