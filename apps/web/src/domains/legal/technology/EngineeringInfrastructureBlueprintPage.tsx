import { Network, Sparkles } from "lucide-react";
import { useLocation } from "react-router-dom";

import { DocumentToneSurface } from "../document-tone-surface";
import { downloadEngineeringInfraCatalogCsv } from "./engineering-infra-blueprint-csv";
import { copyAddressItem, csvItem, neighborItems, relatedItems } from "./engineering-page-menu";

import { StudioInfraArchitecturePage } from "@/domains/creator/public/studio-zero-overage-infra";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { Container } from "@/shared/components/section";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringInfrastructureBlueprintPage", ko, en);

/** `/about/technology/infrastructure`(옛 주소 `/docs/infrastructure`·`/tech/infrastructure`): 분산 인프라 구성도와 공급자 목록. 장면·제목·메뉴는 다른 기술 문서와 같다. */
export function EngineeringInfrastructureBlueprintPage() {
  useBilingualI18nRevision();
  const { pathname, search, hash } = useLocation();
  const label = bi("인프라", "Infrastructure");

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className="py-4 sm:py-6">
        <div className="mx-auto grid min-w-0 max-w-5xl gap-6">
          <SceneHead
            scene="map"
            size="strip"
            title={label}
            corner={(
              <SceneSwitch
                label={bi("기술 문서", "Engineering documents")}
                items={[{ label, icon: Network, to: "/about/technology/infrastructure", active: true }, ...neighborItems("architecture", "")]}
              />
            )}
            moreLabel={bi("더보기", "More")}
            more={[
              copyAddressItem(`${pathname}${search}${hash}`),
              csvItem(() => downloadEngineeringInfraCatalogCsv()),
              { label: bi("기술 쇼케이스", "Tech showcase"), icon: Sparkles, to: "/tech" },
              ...relatedItems(),
            ]}
          />
          <PageExtra>
            <p className="text-sm leading-7 text-fg-2">
              {bi("작품을 기기에 먼저 저장하고, 서버 요금은 상한에서 멈추게 한 구성도입니다.", "A blueprint that saves work on the device first and stops server costs at a fixed cap.")}
            </p>
          </PageExtra>
          <StudioInfraArchitecturePage />
        </div>
      </Container>
    </DocumentToneSurface>
  );
}
