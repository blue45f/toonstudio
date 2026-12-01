/**
 * 공개 크로스-도메인 진입점 — legal/technology 및 앱 라우터가 creator 내부 경로를
 * 직접 deep-import하지 않도록 단일 배럴로 노출한다.
 */
export {
  StudioInfraArchitecturePage,
  type StudioInfraArchitecturePageProps,
} from "../studio-zero-overage-infra/StudioInfraArchitecturePage";
export {
  BACKEND_API_SIX_LANES,
  COMMERCIAL_FREE_INFRA_CATALOG,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
} from "../studio-zero-overage-infra/commercial-free-infra-catalog";
