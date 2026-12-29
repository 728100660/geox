import { openaiCompatibleProvider } from "./openai-compatible";

export const deepseekApi = openaiCompatibleProvider({
	id: "deepseek-api",
	name: "DeepSeek API",
	envKey: "DEEPSEEK_API_KEY",
	baseUrl: "https://api.deepseek.com/v1",
	baseUrlEnv: "DEEPSEEK_BASE_URL",
	defaultModel: "deepseek-chat",
	researchModel: "deepseek-chat",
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
	defaultModel: "kimi-k2.5",
	researchModel: "kimi-k2.5",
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
