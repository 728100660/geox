import { openaiCompatibleProvider } from "./openai-compatible";

function nonEmptyQueries(value: unknown): string[] {
	const list = Array.isArray(value) ? value : [value];
	return list.filter((query: unknown): query is string => typeof query === "string" && query.trim().length > 0);
}

export const deepseekApi = openaiCompatibleProvider({
	id: "deepseek-api",
	name: "DeepSeek API",
	envKey: "DEEPSEEK_API_KEY",
	baseUrl: "https://api.deepseek.com/v1",
	baseUrlEnv: "DEEPSEEK_BASE_URL",
	defaultModel: "deepseek-flash",
	researchModel: "deepseek-flash",
	supportsWebSearch: true,
	// `deepseek_web_search` is a server-side tool that only `deepseek-flash` supports.
	webSearchTools: [{ type: "deepseek_web_search", name: "deepseek_web_search" }],
	webQueries: (data) =>
		(Array.isArray(data?.choices?.[0]?.message?.server_tool_calls) ? data.choices[0].message.server_tool_calls : [])
			.flatMap((step: any) => (Array.isArray(step?.calls) ? step.calls : []))
			.flatMap((call: any) => nonEmptyQueries(call?.action?.queries)),
});

export const dashscopeApi = openaiCompatibleProvider({
	id: "dashscope-api",
	name: "Alibaba Cloud Model Studio API",
	envKey: "DASHSCOPE_API_KEY",
	baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
	baseUrlEnv: "DASHSCOPE_BASE_URL",
	defaultModel: "qwen-plus",
	researchModel: "qwen-plus",
	supportsWebSearch: true,
	webSearchBody: {
		enable_search: true,
		include_tool_usage: true,
		search_options: { search_strategy: "max", forced_search: true, enable_source: true, enable_citation: true },
	},
});

export const hunyuanApi = openaiCompatibleProvider({
	id: "hunyuan-api",
	name: "Tencent Hunyuan API",
	envKey: "HUNYUAN_API_KEY",
	baseUrl: "https://tokenhub.tencentmaas.com/v1",
	baseUrlEnv: "HUNYUAN_BASE_URL",
	defaultModel: "hy4",
	researchModel: "hy4",
	supportsWebSearch: true,
	webSearchBody: { web_search_options: { enable: true } },
});

export const moonshotApi = openaiCompatibleProvider({
	id: "moonshot-api",
	name: "Moonshot API",
	envKey: "MOONSHOT_API_KEY",
	baseUrl: "https://api.moonshot.cn/v1",
	baseUrlEnv: "MOONSHOT_BASE_URL",
	defaultModel: "kimi-k3.1-pro",
	researchModel: "kimi-k3.1-pro",
	supportsWebSearch: true,
	// Kimi's Chat Completions has no server-side search, so online runs use the
	// Responses API with its `web_search` tool and explicit source reporting.
	webSearchRequest: (model, prompt, maxOutputTokens) => ({
		path: "/responses",
		body: {
			model,
			input: prompt,
			max_output_tokens: maxOutputTokens,
			tools: [{ type: "web_search" }],
			include: ["web_search_call.action.sources"],
		},
	}),
	webQueries: (data) =>
		(Array.isArray(data?.output) ? data.output : [])
			.filter((item: any) => item?.type === "web_search_call")
			.flatMap((item: any) =>
				nonEmptyQueries(Array.isArray(item?.action?.queries) ? item.action.queries : item?.action?.query),
			),
});

export const arkApi = openaiCompatibleProvider({
	id: "ark-api",
	name: "Volcengine Ark API",
	envKey: "ARK_API_KEY",
	baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
	baseUrlEnv: "ARK_BASE_URL",
	researchModelEnv: "ARK_RESEARCH_MODEL",
	supportsWebSearch: true,
	webSearchBody: { web_search_options: {} },
	requiresVersion: true,
});

export const qianfanApi = openaiCompatibleProvider({
	id: "qianfan-api",
	name: "Baidu Qianfan API",
	envKey: "QIANFAN_API_KEY",
	baseUrl: "https://qianfan.baidubce.com/v2",
	baseUrlEnv: "QIANFAN_BASE_URL",
	defaultModel: "ernie-5.1",
	researchModel: "ernie-5.1",
	supportsWebSearch: true,
	webSearchBody: { web_search: { enable: true, enable_citation: true } },
});
