import { isStudioFreeImageRelightSettings, type StudioFreeImageRelightSettings } from "./studio-free-image-relight-settings";

import { useT } from "@/shared/lib/i18n";

import "./studio-free-image-relight-i18n";

export function StudioFreeImageRelightControls({ settings, onChange, disabled }: {
  readonly settings: StudioFreeImageRelightSettings;
  readonly onChange: (settings: StudioFreeImageRelightSettings) => void;
  readonly disabled: boolean;
}) {
  const t = useT();
  const update = (patch: Partial<Record<keyof StudioFreeImageRelightSettings, string>>) => {
    const next = { ...settings, ...patch };
    if (isStudioFreeImageRelightSettings(next)) onChange(next);
  };
  const field = "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
  return <fieldset disabled={disabled} className="space-y-3 [word-break:keep-all]" data-studio-ai-relighting="true">
    <legend className="mb-2 text-sm font-semibold">{t("studio.aiRelighting.settings", "조명 보정 설정")}</legend>
    <label className="block space-y-1 text-xs text-fg-2">
      <span>{t("studio.aiRelighting.preset", "빛의 분위기")}</span>
      <select value={settings.preset} onChange={(event) => update({ preset: event.target.value })} className={field}>
        <option value="daylight">{t("studio.aiRelighting.daylight", "부드러운 낮빛")}</option>
        <option value="sunset">{t("studio.aiRelighting.sunset", "따뜻한 노을")}</option>
        <option value="moonlight">{t("studio.aiRelighting.moonlight", "차가운 달빛")}</option>
        <option value="rim">{t("studio.aiRelighting.rim", "윤곽을 밝히는 역광")}</option>
      </select>
    </label>
    <label className="block space-y-1 text-xs text-fg-2">
      <span>{t("studio.aiRelighting.direction", "빛이 오는 쪽 · 그림 원본 기준")}</span>
      <select value={settings.direction} onChange={(event) => update({ direction: event.target.value })} className={field}>
        <option value="top-left">{t("studio.aiRelighting.topLeft", "왼쪽 위")}</option>
        <option value="top-right">{t("studio.aiRelighting.topRight", "오른쪽 위")}</option>
        <option value="left">{t("studio.aiRelighting.left", "왼쪽")}</option>
        <option value="right">{t("studio.aiRelighting.right", "오른쪽")}</option>
        <option value="front">{t("studio.aiRelighting.front", "앞")}</option>
        <option value="back">{t("studio.aiRelighting.back", "뒤")}</option>
      </select>
    </label>
    <label className="block space-y-1 text-xs text-fg-2">
      <span>{t("studio.aiRelighting.strength", "보정 강도")}</span>
      <select value={settings.strength} onChange={(event) => update({ strength: event.target.value })} className={field}>
        <option value="subtle">{t("studio.aiRelighting.subtle", "은은하게")}</option>
        <option value="balanced">{t("studio.aiRelighting.balanced", "균형 있게")}</option>
        <option value="strong">{t("studio.aiRelighting.strong", "강하게")}</option>
      </select>
    </label>
  </fieldset>;
}
