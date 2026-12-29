import { z } from "zod";
import { getCredential } from "../../secrets";
import { API_PROVIDER_MAX_OUTPUT_TOKENS, configuredWhen, reportedWebQueries, warnIfOutputCapped } from "../config";
import type {
	Provider,
	ProviderOptions,
	ScrapeResult,
	StructuredResearchOptions,
	StructuredResearchResult,
} from "../types";
import { parseSchemaJson } from "./ai-sdk";

export interface OpenAICompatibleConfig {
	id: string;
	name: string;
	envKey: string;
	baseUrl: string;
	baseUrlEnv?: string;
	defaultModel?: string;
	researchModel?: string;
	researchModelEnv?: string;
	supportsWebSearch?: boolean;
	/** Body fields that turn on parameter-based web search (e.g. DashScope's `enable_search`). */
	webSearchBody?: Record<string, unknown>;
	/** Server-side search tools declared in the chat body (e.g. DeepSeek's `deepseek_web_search`). */
	webSearchTools?: unknown[];
	/**
	 * Providers whose grounded runs use a different endpoint (Moonshot's Responses API).
	 * Used only by `run`, not by structured research, which stays on Chat Completions.
	 */
	webSearchRequest?: (
		model: string,
		prompt: string,
		maxOutputTokens: number,
	) => { path: string; body: Record<string, unknown> };
	/** The queries the provider ran during a grounded run, when it reports them. */
	webQueries?: (data: any) => string[];
	requiresVersion?: boolean;
}

function baseUrl(config: OpenAICompatibleConfig): string {
	const override = config.baseUrlEnv ? process.env[config.baseUrlEnv]?.trim() : undefined;
	return (override || config.baseUrl).replace(/\/+$/, "");
}

async function chat(config: OpenAICompatibleConfig, body: object, path = "/chat/completions"): Promise<any> {
	const res = await fetch(`${baseUrl(config)}${path}`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${getCredential(config.envKey)}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});
	if (!res.ok) {
		throw new Error(`${config.name} error (${res.status}): ${await res.text()}`);
	}
	return res.json();
}

function withSchemaInstructions(prompt: string, schema: z.ZodType): string {
	return `${prompt}\n\nRespond with a single JSON object, and nothing else, that conforms to this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}`;
}

function asArray(value: unknown): any[] {
	return Array.isArray(value) ? value : [];
}

function searchProven(data: any): boolean {
	const usage = data?.usage;
	const count =
		usage?.x_tools?.search?.count ??
		usage?.tool_usage?.web_search ??
		usage?.tool_usage?.web_search_call ??
		usage?.prompt_tokens_details?.web_search ??
		usage?.server_tool_use?.tool_search;
	if (Number(count) > 0) return true;
	return (
		asArray(data?.output).some((item: any) => item?.type === "web_search_call") ||
		asArray(data?.choices?.[0]?.message?.server_tool_calls).length > 0
	);
}

function requestFor(
	config: OpenAICompatibleConfig,
	version: string,
	prompt: string,
	maxOutputTokens: number,
	webSearch: boolean,
): { path: string; body: Record<string, unknown> } {
	if (webSearch && config.webSearchRequest) {
		return config.webSearchRequest(version, prompt, maxOutputTokens);
	}
	return {
		path: "/chat/completions",
		body: {
			model: version,
			messages: [{ role: "user", content: prompt }],
			max_tokens: maxOutputTokens,
			...(webSearch
				? { ...(config.webSearchBody ?? {}), ...(config.webSearchTools ? { tools: config.webSearchTools } : {}) }
				: {}),
		},
	};
}

export function openaiCompatibleProvider(config: OpenAICompatibleConfig): Provider {
	const defaultModel = config.defaultModel ?? "";
	const researchModel = () =>
		(config.researchModelEnv ? process.env[config.researchModelEnv]?.trim() : undefined) ||
		config.researchModel ||
		defaultModel;
	const maxOutputTokens = API_PROVIDER_MAX_OUTPUT_TOKENS[config.id] ?? 8000;

	return {
		id: config.id,
		name: config.name,
		access: "api",
		docsAnchor: "direct-model-apis",
		isConfigured: configuredWhen(config.envKey),
		localizes: config.supportsWebSearch ? (target) => target.webSearch : undefined,
		validateTarget: config.requiresVersion
			? (target) => (target.version ? null : `${config.id} requires a model or endpoint id in SCRAPE_TARGETS`)
			: undefined,

		async run(_model: string, prompt: string, options?: ProviderOptions): Promise<ScrapeResult> {
			const version = options?.version ?? defaultModel;
			if (!version) {
				throw new Error(
					`${config.id} requires a version slug in SCRAPE_TARGETS. ` +
						`Example: ${_model}:${config.id}:${config.defaultModel ?? "your-model-id"}`,
				);
			}
			const webSearch = (options?.webSearch ?? false) && config.supportsWebSearch === true;
			const { path, body } = requestFor(config, version, prompt, maxOutputTokens, webSearch);
			const data = await chat(config, body, path);
			warnIfOutputCapped(config.id, version, data?.choices?.[0]?.finish_reason ?? data?.incomplete_details?.reason);
			return {
				rawOutput: data,
				webQueries: reportedWebQueries(webSearch && config.webQueries ? config.webQueries(data) : [], {
					webSearch,
					searchProven: searchProven(data),
				}),
				modelVersion: data?.model ?? version,
			};
		},

		async runStructuredResearch<T>({
			prompt,
			schema,
			webSearch = true,
		}: StructuredResearchOptions<T>): Promise<StructuredResearchResult<T>> {
			const model = researchModel();
			if (!model) {
				throw new Error(
					`${config.id} needs ${config.researchModelEnv ?? "a research model"} for onboarding and opportunities`,
				);
			}
			const enabled = webSearch && config.supportsWebSearch === true;
			// DeepSeek rejects `response_format: json_object` alongside its server
			// search tool, so tools stay out of structured research. Parameter-based
			// search bodies remain compatible with JSON mode.
			const body: Record<string, unknown> = {
				model,
				messages: [{ role: "user", content: withSchemaInstructions(prompt, schema) }],
				response_format: { type: "json_object" },
				...(enabled ? (config.webSearchBody ?? {}) : {}),
			};
			const data = await chat(config, body);
			const content = data?.choices?.[0]?.message?.content;
			if (typeof content !== "string" || !content.trim()) {
				throw new Error(`${config.name} returned no JSON content (model=${model})`);
			}
			return {
				object: parseSchemaJson(schema, content),
				modelVersion: data?.model ?? model,
			};
		},
	};
}
