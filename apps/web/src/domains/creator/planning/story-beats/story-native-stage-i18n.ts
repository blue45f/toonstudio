// 기능을 처음 불러올 때 한국어 사전과 번역용 영어 원문을 함께 등록한다.
import { registerI18nEnglishSourceEntries, registerI18nLocaleEntries } from "@/shared/lib/i18n-dictionary";
import dictionaries from "./i18n/generated/i18n-story-native-stage-builtins.json";

registerI18nLocaleEntries("ko", dictionaries.ko);
registerI18nEnglishSourceEntries(dictionaries.en);
