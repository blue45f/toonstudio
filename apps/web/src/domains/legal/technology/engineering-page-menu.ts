import { Compass, Download, GitCompareArrows, Info, LayoutGrid, Link2, Route } from "lucide-react";

import { hubTrackForPageId, hubTrackItemHref, hubTrackItemIcon, hubTrackItemLabel } from "./engineering-hub-tracks";
import type { EngineeringPageId } from "./engineering-tech-pages";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { copyText } from "@/shared/lib/copy-text";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("engineeringPageMenu", ko, en);

export const COPY_ADDRESS_ITEM_ID = "copy-address";

/** 주소를 복사하고 결과를 토스트로 알린다. 실패하면 주소를 그대로 보여 직접 옮길 수 있게 한다. */
export async function copyEngineeringAddress(address: string): Promise<boolean> {
  const copied = await copyText(address);
  if (copied) toast(bi("주소를 복사했어요", "Link copied"), { tone: "success" });
  else toast(bi(`복사하지 못했어요: ${address}`, `Could not copy: ${address}`), { tone: "error" });
  return copied;
}

/** 더보기 안의 "주소 복사". 지금 거른 상태가 담긴 경로(`/about/…?q=…#…`)를 받는다. */
export function copyAddressItem(path: string): MoreItem {
  return {
    id: COPY_ADDRESS_ITEM_ID,
    label: bi("주소 복사", "Copy link"),
    icon: Link2,
    onSelect: () => void copyEngineeringAddress(`${window.location.origin}${path}`),
  };
}

/** 지금 문서와 이웃한 문서들. 마지막 줄은 모든 문서가 있는 기술 허브다. */
export function neighborItems(pageId: EngineeringPageId, activeHref: string): MoreItem[] {
  return [
    ...hubTrackForPageId(pageId).items.map((item): MoreItem => {
      const label = hubTrackItemLabel(item);
      const to = hubTrackItemHref(item);
      return { label: bi(label.ko, label.en), icon: hubTrackItemIcon(item), to, active: to === activeHref };
    }),
    { label: bi("모든 문서", "All documents"), icon: LayoutGrid, to: "/about/technology" },
  ];
}

export function relatedItems(): MoreItem[] {
  return [
    { label: bi("서비스 소개", "About"), icon: Info, to: "/about" },
    { label: bi("제작 과정", "Workflow"), icon: Route, to: "/about/workflow" },
    { label: bi("제품 원칙", "Principles"), icon: Compass, to: "/about/principles" },
    { label: bi("경쟁 비교", "Compare tools"), icon: GitCompareArrows, to: "/about/compare" },
  ];
}

/** 더보기 안의 "CSV 받기". */
export function csvItem(onSelect: () => void): MoreItem {
  return { id: "csv", label: bi("CSV 받기", "Download CSV"), icon: Download, onSelect };
}
