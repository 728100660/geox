import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { countryRequiresConsent } from "@workspace/ui/lib/cookie-consent";
import { countryCodeFromHeaders } from "@/lib/geo-locale";

/**
 * Whether this request came from somewhere that requires prior consent before
 * analytics cookies. `null` means nothing in front of us said, in which case the
 * browser falls back to the visitor's time zone.
 */
export const getConsentRegion = createServerFn({ method: "GET" }).handler((): boolean | null => {
	const country = countryCodeFromHeaders(getRequest().headers);
	return country ? countryRequiresConsent(country) : null;
});
