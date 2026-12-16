import type { StudioVrmPoserFullHost } from "./StudioVrmPoserHost";

/** 훅을 모두 마운트하지 않는 테스트에서 필요한 포트만 대역으로 공급한다. */
export type PoserTestPorts = Partial<Record<keyof StudioVrmPoserFullHost, unknown>>;

export function poserTestHost(ports: PoserTestPorts): StudioVrmPoserFullHost {
  return ports as StudioVrmPoserFullHost;
}
