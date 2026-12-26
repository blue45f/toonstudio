/** 납품 목록에 적을 소재와 사용 조건. 작가가 적은 것만 다루고, 원고에서 찾아오지 않는다. */

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  DELIVERY_BOM_ASSET_CATEGORIES,
  DELIVERY_BOM_CATEGORY_LABELS,
  DELIVERY_BOM_LICENSE_STATUSES,
  type DeliveryBomAssetCategory,
  type DeliveryBomLicenseStatus,
  type DeliveryRightsBomAsset,
  type DeliveryRightsBomAuditReport,
} from "./rights-bom-validator";

const INPUT_CLASS =
  "mt-1 min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

const LICENSE_STATUS_LABELS: Readonly<
  Record<DeliveryBomLicenseStatus, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  "commercial-allowed": Object.freeze({ ko: "상업 허용", en: "Commercial allowed" }),
  "commercial-attribution": Object.freeze({ ko: "상업 + 출처 필수", en: "Commercial + attribution" }),
  "non-commercial": Object.freeze({ ko: "비상업 전용 (넣을 수 없음)", en: "Non-commercial (not allowed)" }),
  restricted: Object.freeze({ ko: "사용 제한 (넣을 수 없음)", en: "Restricted (not allowed)" }),
  unknown: Object.freeze({ ko: "아직 모름", en: "Not checked yet" }),
});

const LICENSE_PRESETS: readonly {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly status: DeliveryBomLicenseStatus;
  readonly code: string;
}[] = Object.freeze([
  Object.freeze({ id: "cc0", ko: "CC0 공개", en: "CC0 Public", status: "commercial-allowed", code: "CC0-1.0" }),
  Object.freeze({ id: "cc-by-4", ko: "CC BY 4.0 (출처 표기)", en: "CC BY 4.0 (Attribution)", status: "commercial-attribution", code: "CC-BY-4.0" }),
  Object.freeze({ id: "ofl", ko: "OFL 폰트", en: "OFL Font", status: "commercial-allowed", code: "OFL-1.1" }),
  Object.freeze({ id: "purchased", ko: "상업 구매", en: "Commercial purchase", status: "commercial-allowed", code: "상업 구매 라이선스" }),
]);

export interface DeliveryRightsBomSectionProps {
  readonly assets: readonly DeliveryRightsBomAsset[];
  readonly customAssetIds: ReadonlySet<string>;
  readonly rightsReport: DeliveryRightsBomAuditReport;
  readonly onAddAsset: (asset: DeliveryRightsBomAsset) => void;
  readonly onRemoveAsset: (assetId: string) => void;
  readonly onUpdateLicenseStatus: (assetId: string, nextStatus: DeliveryBomLicenseStatus) => void;
  readonly onUpdateLicenseCode: (assetId: string, licenseCode: string) => void;
  readonly onUpdateAttribution: (assetId: string, attributionText: string) => void;
}

export function DeliveryRightsBomSection({
  assets,
  customAssetIds,
  rightsReport,
  onAddAsset,
  onRemoveAsset,
  onUpdateLicenseStatus,
  onUpdateLicenseCode,
  onUpdateAttribution,
}: DeliveryRightsBomSectionProps) {
  const bt = useBilingual("StudioEpisodeDeliveryPackPanel");
  const [newAssetName, setNewAssetName] = useState<string>("");
  const [newAssetCategory, setNewAssetCategory] = useState<DeliveryBomAssetCategory>("font");
  // 사용 조건은 작가가 고르기 전까지 정해 두지 않는다. 적지 않은 사용권이 목록에 들어가면 안 된다.
  const [newAssetStatus, setNewAssetStatus] = useState<DeliveryBomLicenseStatus>("unknown");
  const [newAssetCode, setNewAssetCode] = useState<string>("");
  const [newAssetAttribution, setNewAssetAttribution] = useState<string>("");
  const [nextSeq, setNextSeq] = useState<number>(1);

  const handleAdd = (): void => {
    const trimmedName = newAssetName.trim();
    if (!trimmedName) return;
    onAddAsset({
      id: `bom-${newAssetCategory}-${nextSeq}`,
      name: trimmedName,
      category: newAssetCategory,
      licenseStatus: newAssetStatus,
      licenseCode: newAssetCode.trim(),
      creatorOrVendor: "",
      requiresAttribution: newAssetStatus === "commercial-attribution",
      attributionText: newAssetAttribution.trim() || null,
    });
    setNextSeq((prev) => prev + 1);
    setNewAssetName("");
    setNewAssetStatus("unknown");
    setNewAssetCode("");
    setNewAssetAttribution("");
  };

  return (
    <div className="mt-4 rounded-2xl border border-line bg-panel/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-fg">
            {bt("쓴 소재 적기", "Materials you used")}
          </h3>
          <p className="mt-0.5 text-xs text-fg-3">
            {bt(
              "여기에 적은 소재만 살펴봐요. 상업 이용이 안 되거나, 사용권이나 출처를 적지 않은 소재가 있으면 목록을 받을 수 없어요. 원고에 놓은 그림의 사용권은 편집기의 «파일 → 소재 권리 감사»에서 모아 볼 수 있어요.",
              "Only the materials listed here are checked. The list stays unavailable while any of them is not cleared for commercial use, or has no license or credit. To review the images placed in your pages, open File → Asset rights audit in the editor.",
            )}
          </p>
        </div>
        <span className="rounded-full border border-line bg-card px-3 py-1 text-xs font-semibold tabular-nums text-fg-2">
          {formatI18nTemplate(bt("적은 소재 {total}개 · 고칠 것 {blocked}개", "{total} listed · {blocked} to fix"), {
            total: rightsReport.totalAssetCount,
            blocked: rightsReport.blockedAssetCount,
          })}
        </span>
      </div>

      <div
        role="group"
        aria-label={bt("자주 쓰는 사용권 빠르게 채우기", "Quick license presets")}
        className="mt-3 flex flex-wrap items-center gap-1.5"
      >
        <span className="mr-1 text-xs font-semibold text-fg-3 [word-break:keep-all]">
          {bt("자주 쓰는 사용권", "Quick presets")}
        </span>
        {LICENSE_PRESETS.map((preset) => {
          const active = newAssetStatus === preset.status && newAssetCode === preset.code;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`delivery-bom-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => {
                setNewAssetStatus(preset.status);
                setNewAssetCode(preset.code);
              }}
              className={cn(
                "min-h-11 rounded-full border px-3 text-xs font-semibold transition-[transform,border-color,background-color,color] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none [word-break:keep-all]",
                active
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              {bt(preset.ko, preset.en)}
            </button>
          );
        })}
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <input
          type="text"
          aria-label={bt("소재명", "Asset name")}
          value={newAssetName}
          onChange={(event) => setNewAssetName(event.target.value)}
          placeholder={bt("소재명 (예: 나눔스퀘어)", "Asset name")}
          className={INPUT_CLASS}
        />
        <select
          aria-label={bt("소재 구분", "Asset category")}
          value={newAssetCategory}
          onChange={(event) => setNewAssetCategory(event.target.value as DeliveryBomAssetCategory)}
          className={INPUT_CLASS}
        >
          {DELIVERY_BOM_ASSET_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {bt(DELIVERY_BOM_CATEGORY_LABELS[category].ko, DELIVERY_BOM_CATEGORY_LABELS[category].en)}
            </option>
          ))}
        </select>
        <select
          aria-label={bt("상업 라이선스 상태", "Commercial license status")}
          value={newAssetStatus}
          onChange={(event) => setNewAssetStatus(event.target.value as DeliveryBomLicenseStatus)}
          className={INPUT_CLASS}
        >
          {DELIVERY_BOM_LICENSE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {bt(LICENSE_STATUS_LABELS[status].ko, LICENSE_STATUS_LABELS[status].en)}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label={bt("라이선스 코드", "License code")}
          value={newAssetCode}
          onChange={(event) => setNewAssetCode(event.target.value)}
          placeholder={bt("예: OFL-1.1, 구매 영수증 번호", "e.g. OFL-1.1, receipt number")}
          className={INPUT_CLASS}
        />
        <input
          type="text"
          aria-label={bt("출처 표기 문구", "Attribution text")}
          value={newAssetAttribution}
          onChange={(event) => setNewAssetAttribution(event.target.value)}
          placeholder={bt("출처 문구 (출처 필수 시)", "Attribution credit")}
          className={INPUT_CLASS}
        />
        <button
          type="button"
          data-testid="delivery-bom-add-asset"
          disabled={!newAssetName.trim()}
          onClick={handleAdd}
          className={buttonClass({
            variant: "outline",
            className: "mt-1 min-h-11 gap-1.5 motion-reduce:transition-none",
          })}
        >
          <Plus size={15} aria-hidden="true" />
          {bt("소재 추가", "Add asset")}
        </button>
      </div>

      {assets.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-label={bt("적은 소재 목록", "Listed materials")}>
          {assets.map((asset) => {
            const isCustom = customAssetIds.has(asset.id);
            const assetBlocker = rightsReport.blockers.find((item) => item.assetId === asset.id);
            return (
              <li
                key={asset.id}
                data-testid={`delivery-bom-row-${asset.id}`}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
                  assetBlocker ? "border-bad/40 bg-bad/5" : "border-line bg-card",
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">
                      {bt(
                        DELIVERY_BOM_CATEGORY_LABELS[asset.category].ko,
                        DELIVERY_BOM_CATEGORY_LABELS[asset.category].en,
                      )}
                    </span>
                    <strong className="text-sm font-bold text-fg">{asset.name}</strong>
                  </div>
                  {assetBlocker ? (
                    <p className="mt-1 text-xs font-semibold text-bad">{bt(assetBlocker.messageKo, assetBlocker.messageEn)}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={formatI18nTemplate(bt("{name} 라이선스 상태", "{name} license status"), { name: asset.name })}
                    value={asset.licenseStatus}
                    onChange={(event) =>
                      onUpdateLicenseStatus(asset.id, event.target.value as DeliveryBomLicenseStatus)
                    }
                    className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {DELIVERY_BOM_LICENSE_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {bt(LICENSE_STATUS_LABELS[status].ko, LICENSE_STATUS_LABELS[status].en)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label={formatI18nTemplate(bt("{name} 라이선스 코드", "{name} license code"), { name: asset.name })}
                    value={asset.licenseCode}
                    placeholder={bt("사용권 이름", "License name")}
                    onChange={(event) => onUpdateLicenseCode(asset.id, event.target.value)}
                    className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                  {asset.requiresAttribution || asset.licenseStatus === "commercial-attribution" ? (
                    <input
                      type="text"
                      aria-label={formatI18nTemplate(bt("{name} 출처 표기", "{name} attribution"), { name: asset.name })}
                      value={asset.attributionText ?? ""}
                      placeholder={bt("필수 출처 문구 입력", "Enter attribution")}
                      onChange={(event) => onUpdateAttribution(asset.id, event.target.value)}
                      className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                  ) : null}
                  {isCustom ? (
                    <button
                      type="button"
                      aria-label={formatI18nTemplate(bt("{name} 제거", "Remove {name}"), { name: asset.name })}
                      onClick={() => onRemoveAsset(asset.id)}
                      className={buttonClass({
                        variant: "quiet",
                        size: "sm",
                        className: "min-h-11 min-w-11 px-2.5 text-fg-3 hover:text-bad",
                      })}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-fg-3">
          {bt(
            "아직 적은 소재가 없어요. 폰트, 브러시, 3D 배경, 효과를 썼다면 위에 적어 주세요.",
            "Nothing listed yet. Add any fonts, brushes, 3D backgrounds or effects you used above.",
          )}
        </p>
      )}
    </div>
  );
}
