import { defineConfig } from "@inlang/paraglide-js";

export default defineConfig({
	strategy: ["cookie", "custom-geo-locale", "baseLocale"],
	// The REST API, MCP, and OAuth metadata stay in the base locale whatever the caller's
	// cookies or geo headers say, and shouldn't pick up a Vary header or a redirect.
	routeStrategies: [
		{ match: "/api/:path(.*)?", exclude: true },
		{ match: "/.well-known/:path(.*)?", exclude: true },
	],
	lazyUrlPatternPolyfill: true,
	emitTsDeclarations: true,
});
