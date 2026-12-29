import { describe, expect, it } from "vitest";
import {
	countryCodeFromHeaders,
	hasLocaleCookie,
	LOCALE_COOKIE_NAME,
	localeForCountry,
	marketForCountry,
} from "@/lib/geo-locale";

const headers = (entries: Record<string, string>) => new Headers(entries);

describe("geo locale resolution", () => {
	it("defaults Chinese visitors to the Chinese locale and China market", () => {
		const country = countryCodeFromHeaders(headers({ "cf-ipcountry": "CN" }));
		expect(country).toBe("CN");
		expect(localeForCountry(country)).toBe("zh");
		expect(marketForCountry(country)).toEqual({ country: "CN", language: "zh" });
	});

	it("defaults to Chinese when no geo header is present", () => {
		expect(countryCodeFromHeaders(headers({}))).toBeNull();
		expect(localeForCountry(null)).toBe("zh");
		expect(marketForCountry(null)).toEqual({ country: "CN", language: "zh" });
	});

	it("uses English for non-Chinese regions while keeping their country as the default market", () => {
		const country = countryCodeFromHeaders(headers({ "x-vercel-ip-country": "DE" }));
		expect(country).toBe("DE");
		expect(localeForCountry(country)).toBe("en");
		expect(marketForCountry(country)).toEqual({ country: "DE", language: "en" });
	});

	it("ignores placeholder and malformed country headers", () => {
		expect(countryCodeFromHeaders(headers({ "cf-ipcountry": "XX", "x-country-code": "T1" }))).toBeNull();
		expect(countryCodeFromHeaders(headers({ "cf-ipcountry": "USA" }))).toBeNull();
	});

	it("reads the country from the first matching edge header", () => {
		expect(countryCodeFromHeaders(headers({ "cf-ipcountry": "xx", "x-vercel-ip-country": "us" }))).toBe("US");
	});

	it("detects an explicit locale cookie", () => {
		expect(hasLocaleCookie(`${LOCALE_COOKIE_NAME}=en; other=1`)).toBe(true);
		expect(hasLocaleCookie("other=1")).toBe(false);
		expect(hasLocaleCookie(null)).toBe(false);
	});
});
