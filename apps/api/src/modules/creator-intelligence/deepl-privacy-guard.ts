type EnvLike = Partial<Record<string, string | undefined>>;

export const DEEPL_PRO_DEFAULT_BASE_URL = "https://api.deepl.com";

export function isDeepLFreeConfiguration(apiKey: string, baseUrl: string | URL): boolean {
  const trimmedKey = apiKey.trim();
  if (trimmedKey.endsWith(":fx")) return true;
  try {
    const parsed = baseUrl instanceof URL ? baseUrl : new URL(baseUrl);
    return parsed.hostname.toLowerCase() === "api-free.deepl.com";
  } catch {
    return false;
  }
}

export function deepLFreeTrainingAllowed(
  env: EnvLike,
  body: Readonly<Record<string, unknown>>,
): boolean {
  if (body.allowTrainingProvider === true) return true;
  if (body.allowTrainingProvider === false) return false;
  return env.DEEPL_ALLOW_FREE_TRAINING_ENDPOINT?.trim().toLowerCase() === "true";
}

export const DEEPL_FREE_BLOCK_MESSAGE =
  "DeepL Free API(api-free.deepl.com 또는 :fx 키)는 원고 텍스트가 번역 모델 개선·학습에 사용될 수 있어 미공개 상업 원고 전송을 기본 차단해요. DeepL Pro(api.deepl.com) 키를 사용하거나 학습 가능성을 확인한 뒤 allowTrainingProvider: true로 명시 동의해 주세요.";

export const DEEPL_FREE_OPT_IN_NOTICE =
  "DeepL Free API 경로를 명시적 동의로 사용했습니다. 미공개 상업 원고·개인정보 입력을 피하고 상업 번역에는 DeepL Pro(api.deepl.com)를 권장해요.";
