export type UiLocale = "zh" | "en";

export interface UiLocaleOption {
	code: UiLocale;
	label: string;
	nativeLabel: string;
	region: string;
	marketLanguage: string;
}

export const UI_LOCALE_OPTIONS: readonly UiLocaleOption[] = [
	{ code: "zh", label: "中文（简体）", nativeLabel: "简体中文", region: "中国", marketLanguage: "zh" },
	{ code: "en", label: "English", nativeLabel: "English", region: "Global", marketLanguage: "en" },
];

export const DEFAULT_UI_LOCALE: UiLocale = "zh";

export function localeOption(code: string): UiLocaleOption {
	return UI_LOCALE_OPTIONS.find((option) => option.code === code) ?? UI_LOCALE_OPTIONS[0];
}
