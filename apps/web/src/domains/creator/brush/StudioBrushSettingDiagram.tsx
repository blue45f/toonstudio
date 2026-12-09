import { useId } from "react";

/** 설정값의 크기·농도를 비교하는 도식이다. 프리셋 재질이나 문서 픽셀을 재현하지 않는다. */
export function StudioBrushSettingDiagram({ kind, value, color = "currentColor" }: {
  readonly kind: "size" | "opacity";
  readonly value: number;
  readonly color?: string;
}) {
  const checkerId = useId();
  const safeValue = Number.isFinite(value) ? value : 0;
  const width = Math.min(22, Math.max(1, Math.sqrt(Math.max(0, safeValue)) * 2));
  const opacity = Math.min(1, Math.max(0, safeValue));
  return <svg viewBox="0 0 280 60" aria-hidden="true" focusable="false"
    className="studio-brush-setting-diagram" data-studio-brush-setting-diagram={kind}
    data-preview-kind="schematic" data-setting-value={value}>
    {kind === "opacity" ? <>
      <defs><pattern id={checkerId} width="12" height="12" patternUnits="userSpaceOnUse">
        <rect width="12" height="12" fill="var(--color-card)" />
        <path d="M0 0h6v6H0zM6 6h6v6H6z" fill="var(--color-line)" />
      </pattern></defs>
      <rect x="14" y="3" width="252" height="30" rx="7" fill={`url(#${checkerId})`} />
      <path d="M28 18C72 3 104 31 143 18S215 6 252 18" fill="none"
        stroke={color} strokeWidth="16" strokeLinecap="round" opacity={opacity}
        data-studio-brush-setting-sample="opacity" />
    </> : <>
      <path d="M16 18h248" stroke="var(--color-line)" strokeDasharray="2 5" />
      <path d="M28 18C72 5 104 30 143 18S215 7 252 18" fill="none"
        stroke={color} strokeWidth={width} strokeLinecap="round"
        data-studio-brush-setting-sample="size" />
    </>}
  </svg>;
}
