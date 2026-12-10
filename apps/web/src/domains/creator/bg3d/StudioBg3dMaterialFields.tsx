import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialRow } from "./studio-bg3d-material-editing-plan";
import { STUDIO_BG3D_CONTROL_BUTTON } from "./studio-bg3d-editor-ui";

const INPUT = "min-h-11 min-w-0 w-full rounded-lg border border-line bg-field px-2 text-sm";
function number(data: FormData, name: string): number {
  const value = data.get(name);
  if (typeof value !== "string" || !value.trim() || !Number.isFinite(Number(value))) throw new Error("숫자 값을 확인해 주세요.");
  return Number(value);
}
function optionalNumber(data: FormData, name: string): number | null {
  return data.get(name) === "" ? null : number(data, name);
}
function color(data: FormData, name: string): string {
  const value = data.get(name);
  if (typeof value !== "string" || !/^#[a-f0-9]{6}$/iu.test(value)) throw new Error("재질 색상을 확인해 주세요.");
  return value.toLowerCase();
}
function readStudioBg3dMaterialForm(data: FormData, original: StudioBg3dMaterialDefinition): StudioBg3dMaterialDefinition {
  const colorMode = data.get("colorMode");
  if (colorMode !== "original" && colorMode !== "multiply" && colorMode !== "replace") throw new Error("색상 방식을 선택해 주세요.");
  const { image: previousImage, ...definition } = original;
  return { ...definition, ...(previousImage && data.get("removeImage") !== "on" ? { image: previousImage } : {}),
    settings: { ...original.settings, colorMode, color: color(data, "color"), colorStrength: number(data, "colorStrength"),
      opacityMultiplier: data.has("opacityMultiplier") ? number(data, "opacityMultiplier") : original.settings.opacityMultiplier,
      roughness: data.has("roughness") ? optionalNumber(data, "roughness") : original.settings.roughness,
      metalness: data.has("metalness") ? optionalNumber(data, "metalness") : original.settings.metalness,
      emissiveColor: data.has("emissiveColor") ? color(data, "emissiveColor") : original.settings.emissiveColor,
      emissiveIntensity: data.has("emissiveIntensity") ? optionalNumber(data, "emissiveIntensity") : original.settings.emissiveIntensity,
      wireframe: data.get("wireframe") === "on", doubleSided: data.get("doubleSided") === "on" },
    uv: { scaleX: number(data, "scaleX"), scaleY: number(data, "scaleY"), offsetX: number(data, "offsetX"),
      offsetY: number(data, "offsetY"), rotationDegrees: number(data, "rotationDegrees") } };
}

export function StudioBg3dMaterialFields({ row, disabled, onApply }: {
  readonly row: StudioBg3dMaterialRow;
  readonly disabled: boolean;
  readonly onApply: (definition: StudioBg3dMaterialDefinition, imageFile?: File) => Promise<boolean>;
}) {
  const copy = useBilingual("bg3d-material-fields");
  const [error, setError] = useState<string | null>(null);
  const material = row.definition;
  const numberField = (name: string, label: string, value: number | null, min: number, max: number, step: number,
    unavailable = false) => <label className="flex min-w-0 flex-col gap-1 text-xs">
      <span>{label}</span><input className={INPUT} name={name} type="number" min={min} max={max} step={step}
        defaultValue={value ?? ""} disabled={unavailable} placeholder={copy("원본 값", "Source value")} />
    </label>;
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (disabled) return;
    const data = new FormData(event.currentTarget);
    try {
      const definition = readStudioBg3dMaterialForm(data, material);
      const file = data.get("image");
      if (file instanceof File && file.size > 0 && data.get("removeImage") === "on") throw new Error("이미지 교체와 제거 중 하나를 선택해 주세요.");
      setError(null);
      void onApply(definition, file instanceof File && file.size > 0 ? file : undefined);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "재질 값을 확인해 주세요."); }
  }}>
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3">
      <legend className="sr-only">{copy("선택한 재질 편집", "Edit selected material")}</legend>
      <label className="flex flex-col gap-1 text-xs"><span>{copy("색상 방식", "Color mode")}</span>
        <select name="colorMode" defaultValue={material.settings.colorMode} className={INPUT}>
          <option value="original">{copy("원본 색상", "Source color")}</option><option value="multiply">{copy("곱하기", "Multiply")}</option>
          <option value="replace">{copy("색상 덮어쓰기", "Replace color")}</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs"><span>{copy("재질 색상", "Material color")}</span>
          <input type="color" name="color" defaultValue={material.settings.color} className={INPUT} /></label>
        {numberField("colorStrength", copy("색상 강도", "Color strength"), material.settings.colorStrength, 0, 1, 0.01)}
        {numberField("opacityMultiplier", copy("불투명도", "Opacity"), material.settings.opacityMultiplier, 0, 1, 0.01, !row.supportsOpacity)}
        {numberField("roughness", copy("거칠기", "Roughness"), material.settings.roughness, 0, 1, 0.01, !row.supportsPbr)}
        {numberField("metalness", copy("금속성", "Metalness"), material.settings.metalness, 0, 1, 0.01, !row.supportsPbr)}
        {numberField("emissiveIntensity", copy("발광 강도", "Emission strength"), material.settings.emissiveIntensity, 0, 20, 0.1, !row.supportsEmission)}
        <label className="flex flex-col gap-1 text-xs"><span>{copy("발광 색상", "Emission color")}</span>
          <input type="color" name="emissiveColor" defaultValue={material.settings.emissiveColor} disabled={!row.supportsEmission} className={INPUT} /></label>
      </div>
      {!row.supportsOpacity ? <p className="text-xs text-fg-3">{copy("원본에 투명도가 있는 재질이나 교체 이미지에서 불투명도를 조절할 수 있어요.", "Opacity is available for transparent source materials or a replacement image.")}</p> : null}
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-2 text-xs font-bold">{copy("텍스처 좌표", "Texture coordinates")}</legend>
        {numberField("scaleX", copy("가로 반복", "Horizontal repeat"), material.uv.scaleX, 0.01, 100, 0.01)}
        {numberField("scaleY", copy("세로 반복", "Vertical repeat"), material.uv.scaleY, 0.01, 100, 0.01)}
        {numberField("offsetX", copy("가로 이동", "Horizontal offset"), material.uv.offsetX, -100, 100, 0.01)}
        {numberField("offsetY", copy("세로 이동", "Vertical offset"), material.uv.offsetY, -100, 100, 0.01)}
        {numberField("rotationDegrees", copy("텍스처 회전 (도)", "Texture rotation (degrees)"), material.uv.rotationDegrees, -360, 360, 1)}
      </fieldset>
      <label className="flex flex-col gap-1 text-xs"><span>{copy("재질 이미지 교체", "Replace material image")}</span>
        <input type="file" name="image" accept="image/png,image/jpeg,image/webp" className={INPUT} />
        <span className="text-fg-3">{copy("128 KiB·2048px 이하 PNG, JPEG, WebP. 이미지가 장면과 함께 저장돼요.", "PNG, JPEG or WebP up to 128 KiB and 2048 px. The image is saved with the scene.")}</span>
      </label>
      {material.image ? <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" name="removeImage" />
        {copy("교체 이미지 제거", "Remove replacement image")}</label> : null}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" name="doubleSided" defaultChecked={material.settings.doubleSided} />{copy("양면 표시", "Double sided")}</label>
        <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" name="wireframe" defaultChecked={material.settings.wireframe} />{copy("와이어프레임", "Wireframe")}</label>
      </div>
      <button type="submit" className={`${STUDIO_BG3D_CONTROL_BUTTON} min-h-11`}>{copy("공유 재질에 적용", "Apply to shared material")}</button>
    </fieldset>
    {error ? <p role="alert" className="mt-2 text-xs text-danger">{copy(error, "Check the material values and choose either image replacement or removal.")}</p> : null}
  </form>;
}
