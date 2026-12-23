import {
  DOMAIN_SCORE_META,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";

/** 화면 읽기용 한 줄. 예: "말풍선: CSP 5/5 (업계 기준), Canva 2/5 (기본/연동)" */
export function describeAxisScores(
  axis: DomainBenchmarkAxis,
  services: readonly DomainServiceProfile[],
  locale: DomainBenchmarkLocale,
): string {
  const scores = services.map((service) => {
    const score = service.scores[axis.id] ?? 0;
    return `${service.shortName} ${score}/5 (${pickDomainText(DOMAIN_SCORE_META[score], locale)})`;
  });
  return `${pickDomainText(axis.label, locale)}: ${scores.join(", ")}`;
}
