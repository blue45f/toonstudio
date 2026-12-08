/**
 * 공개 크로스-도메인 진입점 — 마케팅/멤버십 등 외부 도메인이 creator/generative
 * 내부 파일을 직접 deep-import하지 않도록 단일 배럴로 노출한다.
 */
export {
  CloudCreditHubDisclosure,
  type CloudCreditHubDisclosureProps,
} from "../generative/CloudCreditHubDisclosure";
