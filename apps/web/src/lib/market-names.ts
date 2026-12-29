import { countryName as englishCountryName, languageName as englishLanguageName } from "@workspace/config/markets";
import { getLocale } from "@/paraglide/runtime";

const CHINESE_REGION_NAMES: Record<string, string> = {
	HK: "中国香港",
	MO: "中国澳门",
	TW: "中国台湾",
};

// The English names are curated (e.g. "Turkey", "Hong Kong") and differ from what Intl
// returns for a few codes, so English keeps them and other locales get Intl's names.
function displayName(type: "region" | "language", code: string, english: (code: string) => string): string {
	const locale = getLocale();
	if (locale === "en") return english(code);
	if (type === "region" && locale === "zh" && code in CHINESE_REGION_NAMES) {
		return CHINESE_REGION_NAMES[code];
	}
	return new Intl.DisplayNames([locale], { type }).of(code) ?? english(code);
}

export const countryName = (code: string) => displayName("region", code, englishCountryName);

export const languageName = (code: string) => displayName("language", code, englishLanguageName);

export function sortedByName<T extends { code: string }>(entries: readonly T[], name: (code: string) => string): T[] {
	const locale = getLocale();
	return [...entries].sort((a, b) => name(a.code).localeCompare(name(b.code), locale));
}
