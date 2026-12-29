import { DEFAULT_MARKET, type Market, normalizeCountry } from "@workspace/config/markets";
import type { UiLocale } from "@/lib/locale-config";

export const LOCALE_COOKIE_NAME = "PARAGLIDE_LOCALE";
export const GEO_LOCALE_STRATEGY = "custom-geo-locale";

const COUNTRY_HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "x-country-code", "x-geo-country"];
const UNKNOWN_COUNTRY_CODES = new Set(["XX", "T1"]);
const CHINESE_LOCALE_COUNTRIES = new Set(["CN", "HK", "MO", "TW"]);

export function hasLocaleCookie(cookieHeader: string | null): boolean {
	return (cookieHeader ?? "").split(";").some((part) => part.trim().startsWith(`${LOCALE_COOKIE_NAME}=`));
}

export function countryCodeFromHeaders(headers: Headers): string | null {
	for (const name of COUNTRY_HEADERS) {
		const raw = headers.get(name)?.trim().toUpperCase();
		if (!raw || UNKNOWN_COUNTRY_CODES.has(raw) || !/^[A-Z]{2}$/.test(raw)) continue;
		return raw;
	}
	return null;
}

export function localeForCountry(country: string | null): UiLocale {
	if (!country || CHINESE_LOCALE_COUNTRIES.has(country)) return "zh";
	return "en";
}

export function marketForCountry(country: string | null): Market {
	return {
		country: country ? (normalizeCountry(country) ?? DEFAULT_MARKET.country) : DEFAULT_MARKET.country,
		language: localeForCountry(country) === "zh" ? DEFAULT_MARKET.language : "en",
	};
}
