import { studioCoreBrushCatalogItemById } from "../studio-brush-catalog-core";
import { studioBrushPackDescriptorById } from "../studio-brush-pack-index";
import {
  studioBrushPreviewDashArray,
  studioBrushPreviewDotCenters,
  studioBrushPreviewPathD,
  studioBrushPreviewRibbonD,
  studioBrushPreviewStrokeWidth,
} from "../studio-brush-visual";

const WIDTH = 36;
const HEIGHT = 16;

/** 시작 브러시가 긋는 획. 브러시 선택 화면과 같은 획 모양 자료를 쓴다. 지우개는 칠한 자리를 걷어 낸 모습으로 그린다. */
export function StarterBrushStroke({ brushId, erase = false }: { readonly brushId: string; readonly erase?: boolean }) {
  const source = studioBrushPackDescriptorById(brushId) ?? studioCoreBrushCatalogItemById(brushId);
  const style = source?.previewStyle ?? "solid";
  const weight = Math.min(1, 0.3 + (source?.previewWeight ?? 0.4) * 0.9);
  const path = studioBrushPreviewPathD(style, WIDTH, HEIGHT);
  const ribbon = studioBrushPreviewRibbonD(style, WIDTH, HEIGHT, weight);
  const strokeWidth = studioBrushPreviewStrokeWidth(weight, style);
  const dots = studioBrushPreviewDotCenters(style === "dashed" ? "texture" : style, WIDTH, HEIGHT);
  const diffuse = style === "soft" || style === "glow" || style === "neon";
  // 옅게 긋는 붓은 옅게 보이되, 그림에서 사라지지는 않게 한다.
  const opacity = erase ? 1 : Math.max(0.45, source?.defaultOpacity ?? 1);
  const stroke = erase ? "var(--color-panel)" : "currentColor";
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      focusable="false"
      data-starter-brush-stroke={style}
      className="block h-16 w-full text-fg"
    >
      {erase ? <rect x={3} y={2} width={WIDTH - 6} height={HEIGHT - 4} rx={2} fill="currentColor" fillOpacity={0.55} /> : null}
      {dots.length > 0 ? (
        <g fill={stroke} fillOpacity={opacity}>
          {dots.map((dot, index) => <circle key={index} cx={dot.x} cy={dot.y} r={dot.r} />)}
        </g>
      ) : (
        <>
          {diffuse ? (
            <path d={path} fill="none" stroke={stroke} strokeWidth={strokeWidth * 2.1} strokeLinecap="round" opacity={0.18} />
          ) : null}
          {ribbon ? <path d={ribbon} fill={stroke} fillOpacity={opacity} /> : (
            <path
              d={path}
              fill="none"
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={studioBrushPreviewDashArray(style)}
              opacity={diffuse ? opacity * 0.8 : opacity}
            />
          )}
        </>
      )}
    </svg>
  );
}
