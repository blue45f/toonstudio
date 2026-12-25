import type { ReactElement } from "react";

import type { CreatorMarketplaceAuthoringRights } from "@/shared/lib/creator-marketplace-authoring-workshop";

const INPUT_CLASS =
  "min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 motion-reduce:transition-none";

const RIGHTS_TOGGLE_KEYS = [
  "commercialUse", "redistribution", "aiTrainingAllowed", "containsThirdPartyContent",
] as const;

const RIGHTS_LABELS: Readonly<Record<(typeof RIGHTS_TOGGLE_KEYS)[number], string>> = {
  commercialUse: "상업적 사용 허용",
  redistribution: "재배포 허용",
  aiTrainingAllowed: "AI 학습 허용",
  containsThirdPartyContent: "제3자 콘텐츠 포함",
};

const LICENSE_OPTIONS = [
  { value: "free", label: "무료 사용" },
  { value: "commercial", label: "상업 사용" },
  { value: "toonstudio-standard", label: "ToonStudio 표준 사용권" },
  { value: "cc0-1.0", label: "CC0 1.0 (퍼블릭 도메인)" },
  { value: "cc-by-4.0", label: "CC BY 4.0 (저작자 표시)" },
  { value: "cc-by-nc-4.0", label: "CC BY-NC 4.0 (비상업·저작자 표시)" },
  { value: "personal", label: "개인 사용" },
  { value: "custom", label: "사용자 정의" },
] as const;

export interface MarketplaceAuthoringRightsPanelProps {
  readonly rights: CreatorMarketplaceAuthoringRights;
  readonly onChange: (
    updater: (current: CreatorMarketplaceAuthoringRights) => CreatorMarketplaceAuthoringRights,
  ) => void;
}

export function MarketplaceAuthoringRightsPanel({
  rights,
  onChange,
}: MarketplaceAuthoringRightsPanelProps): ReactElement {
  const isCcByLicense = rights.license === "cc-by-4.0" || rights.license === "cc-by-nc-4.0";
  const showAttributionField = rights.containsThirdPartyContent || isCcByLicense;

  const handleLicenseChange = (nextLicense: string): void => {
    onChange((current) => {
      if (nextLicense === "cc0-1.0" || nextLicense === "cc-by-4.0") {
        return { ...current, license: nextLicense, commercialUse: true, redistribution: true };
      }
      if (nextLicense === "cc-by-nc-4.0") {
        return { ...current, license: nextLicense, commercialUse: false, redistribution: true };
      }
      if (nextLicense === "toonstudio-standard" || nextLicense === "free" || nextLicense === "commercial") {
        return { ...current, license: nextLicense, commercialUse: true, redistribution: false };
      }
      return { ...current, license: nextLicense };
    });
  };

  return (
    <div id="market-authoring-panel-rights" role="tabpanel" className="space-y-6">
      <div>
        <h3 className="text-xl font-bold text-fg [word-break:keep-all]">라이선스와 권리 확인</h3>
        <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          설치 전에 사용 범위를 구조화하고, 검수 시 원본 권리를 확인해요.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-fg">라이선스</span>
          <select
            value={rights.license}
            onChange={(event) => handleLicenseChange(event.target.value)}
            className={INPUT_CLASS}
          >
            {LICENSE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          {RIGHTS_TOGGLE_KEYS.map((key) => {
            const checked = rights[key];
            return (
              <label
                key={key}
                className={`flex min-h-14 items-center justify-between gap-3 rounded-xl border p-3 text-sm font-semibold [word-break:keep-all] ${
                  checked ? "border-accent/40 bg-accent/5 text-fg" : "border-line bg-card text-fg-2"
                }`}
              >
                <span>{RIGHTS_LABELS[key]}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) =>
                    onChange((current) => ({ ...current, [key]: event.target.checked }))
                  }
                />
              </label>
            );
          })}
        </div>
      </div>
      {showAttributionField && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-fg">출처·저작자 표기</span>
          <textarea
            rows={4}
            value={rights.thirdPartyAttribution}
            onChange={(event) => onChange((current) => ({ ...current, thirdPartyAttribution: event.target.value }))}
            placeholder="원저작자 이름, 출처 또는 허가 범위를 입력하세요."
            className={`${INPUT_CLASS} resize-y`}
          />
        </label>
      )}
      <div className="space-y-2 rounded-xl border border-line bg-raised/30 p-4">
        <label className="flex min-h-11 items-center gap-3 text-sm text-fg [word-break:keep-all]">
          <input
            type="checkbox"
            checked={rights.originalWorkAttested}
            onChange={(event) => onChange((current) => ({ ...current, originalWorkAttested: event.target.checked }))}
          />
          <span>이 소재를 게시할 권리를 보유하고 있어요.</span>
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-fg [word-break:keep-all]">
          <input
            type="checkbox"
            checked={rights.previewRightsAttested}
            onChange={(event) => onChange((current) => ({ ...current, previewRightsAttested: event.target.checked }))}
          />
          <span>미리보기 이미지·영상의 게시 권리를 보유하고 있어요.</span>
        </label>
      </div>
    </div>
  );
}
