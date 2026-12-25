import { Text as KText } from "react-konva/lib/ReactKonvaCore";

import { turnStudioShadowWithView } from "../render/studio-view-shadow";
import { konvaGradientProps } from "../workspace/gradient-engine";

import type { StudioGradientSpec } from "../workspace/gradient-engine";
import type { StudioLineLayout } from "./studio-line-layout";
import type Konva from "konva";

export interface StudioKonvaLineLettersProps {
  layout: StudioLineLayout;
  fontFamily: string;
  letterSpacing: number;
  /** 색을 따로 정하지 않은 글자와 루비의 색. */
  fill: string;
  /** 글 전체에 걸친 그라데이션. 색을 따로 정한 글자와 루비에는 쓰지 않는다. */
  gradient?: { spec: StudioGradientSpec; width: number; height: number } | null;
  /** 외곽선과 그림자. */
  finish?: Partial<Konva.TextConfig>;
}

/** 줄과 자리를 미리 정한 글. 글자를 나눠 그리므로 누르기와 끌기는 바깥 묶음이 맡는다. */
export function StudioKonvaLineLetters({ layout, fontFamily, letterSpacing, fill, gradient, finish }: StudioKonvaLineLettersProps) {
  return (
    <>
      {layout.lines.flatMap(({ pieces }) => pieces).map((piece) => (
        <KText
          key={piece.start}
          ref={finish?.shadowEnabled ? turnStudioShadowWithView : undefined}
          text={piece.text}
          x={piece.x}
          y={piece.y}
          wrap="none"
          fontSize={piece.fontSize}
          fontFamily={fontFamily}
          fontStyle={piece.fontStyle}
          letterSpacing={letterSpacing}
          fill={piece.color ?? (gradient ? undefined : fill)}
          {...(gradient && piece.color === undefined
            ? konvaGradientProps(gradient.spec, { x: -piece.x, y: -piece.y, width: gradient.width, height: gradient.height })
            : {})}
          {...finish}
        />
      ))}
      {layout.ruby.map((ruby) => (
        <KText
          key={`ruby-${ruby.y}-${ruby.x}`}
          text={ruby.text}
          // 폭을 주면 캔버스 라이브러리가 넘치는 글자를 잘라 버린다. 가운데 자리는 직접 셈한다.
          x={ruby.x + (ruby.width - ruby.textWidth) / 2}
          y={ruby.y}
          wrap="none"
          fontSize={ruby.fontSize}
          fontFamily={fontFamily}
          fontStyle={layout.lines[0]?.pieces[0]?.fontStyle}
          fill={fill}
          listening={false}
        />
      ))}
    </>
  );
}
