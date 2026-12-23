import { Layers, Scale, Wrench } from "lucide-react";

import type { BenchmarkLocale } from "./benchmark-types";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";

/** 비교 화면의 더보기에 두는 소개 쪽 이웃들. */
export function benchmarkAboutLinks(locale: BenchmarkLocale): readonly MoreItem[] {
  const ko = locale === "ko";
  return [
    { id: "technology", icon: Wrench, label: ko ? "기술과 신뢰" : "Technology & trust", to: "/about/technology" },
    { id: "workflow", icon: Layers, label: ko ? "웹툰 제작 과정" : "Webtoon workflow", to: "/about/workflow" },
    { id: "principles", icon: Scale, label: ko ? "제품 원칙" : "Product principles", to: "/about/principles" },
    { id: "about", label: ko ? "서비스 소개" : "Service", to: "/about" },
  ];
}
