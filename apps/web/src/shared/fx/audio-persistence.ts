/** 오디오 설정 영속화 키 및 순수 보정 헬퍼. */
export const SFX_KEY = "ts_fx_sfx_enabled";
export const BGM_KEY = "ts_fx_bgm_enabled";
export const BGM_VOL_KEY = "ts_fx_bgm_volume";
export const MUTE_KEY = "ts_fx_muted";
export const VOL_KEY = "ts_fx_volume";

export const hasWindow = (): boolean => typeof window !== "undefined";

export const readStoredBool = (key: string): boolean | null => {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    return raw === "1" || raw === "true";
  } catch {
    return null;
  }
};

export const writeStoredBool = (key: string, value: boolean): void => {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // 무시(프라이빗 모드 등).
  }
};

export const readStoredNumber = (key: string): number | null => {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const n = Number.parseFloat(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
};

export const writeStoredNumber = (key: string, value: number): void => {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // 무시.
  }
};

export const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

/** mp3 URL → 사람이 읽을 라벨(파일명 베이스). */
export const labelFromUrl = (url: string): string => {
  try {
    const base = url.split("/").pop() ?? url;
    return decodeURIComponent(base.replace(/\.[a-z0-9]+$/i, "")).replace(/[-_]+/g, " ").trim() || "트랙";
  } catch {
    return "트랙";
  }
};
