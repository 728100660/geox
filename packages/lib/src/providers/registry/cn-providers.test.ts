import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { WEB_QUERIES_UNAVAILABLE } from "../../constants";
import { extractCitationsFromOpenAICompatible, extractTextFromOpenAICompatible } from "../../text-extraction";
import type { Provider } from "../types";
import { arkApi, dashscopeApi, deepseekApi, hunyuanApi, moonshotApi, qianfanApi } from "./cn-providers";

function stubFetch(json: unknown) {
	const fetchMock = vi.fn().mockResolvedValue({
		ok: true,
		status: 200,
		json: async () => json,
		text: async () => JSON.stringify(json),
	});
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, any> {
	const [, init] = fetchMock.mock.calls[0];
	return JSON.parse((init as RequestInit).body as string);
}

const keys: Record<string, string> = {
	"deepseek-api": "DEEPSEEK_API_KEY",
	"dashscope-api": "DASHSCOPE_API_KEY",
	"hunyuan-api": "HUNYUAN_API_KEY",
	"moonshot-api": "MOONSHOT_API_KEY",
	"ark-api": "ARK_API_KEY",
	"qianfan-api": "QIANFAN_API_KEY",
};

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("Chinese direct API providers", () => {
	const cases: [Provider, string, string, string][] = [
		[deepseekApi, "DEEPSEEK_API_KEY", "https://api.deepseek.com/v1/chat/completions", "deepseek-chat"],
		[
			dashscopeApi,
			"DASHSCOPE_API_KEY",
			"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
			"qwen-plus",
		],
		[hunyuanApi, "HUNYUAN_API_KEY", "https://tokenhub.tencentmaas.com/v1/chat/completions", "hy4"],
		[moonshotApi, "MOONSHOT_API_KEY", "https://api.moonshot.cn/v1/chat/completions", "kimi-k2.5"],
		[qianfanApi, "QIANFAN_API_KEY", "https://qianfan.baidubce.com/v2/chat/completions", "ernie-5.1"],
	];

	for (const [provider, envKey, url, model] of cases) {
		it(`${provider.id} sends its default model and key to ${new URL(url).host}`, async () => {
			vi.stubEnv(envKey, "test-key");
			const fetchMock = stubFetch({ model, choices: [{ message: { content: "answer" } }] });

			const result = await provider.run(provider.id, "best running shoes?", { webSearch: false });

			expect(fetchMock.mock.calls[0][0]).toBe(url);
			expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer test-key" });
			expect(sentBody(fetchMock)).toMatchObject({
				model,
				messages: [{ role: "user", content: "best running shoes?" }],
			});
			expect(result).toMatchObject({ webQueries: [], modelVersion: model });
		});
	}

	it("enables only the grounded providers' web search on :online", async () => {
		const providers: Record<string, Provider> = {
			"deepseek-api": deepseekApi,
			"dashscope-api": dashscopeApi,
			"hunyuan-api": hunyuanApi,
			"moonshot-api": moonshotApi,
			"ark-api": arkApi,
			"qianfan-api": qianfanApi,
		};
		for (const [id, provider] of Object.entries(providers)) {
			vi.stubEnv(keys[id], "test-key");
			const fetchMock = stubFetch({ model: "m", choices: [{ message: { content: "answer" } }] });
			await provider.run("m", "prompt", { webSearch: true, version: "ep-1" });
			const hasSearchField = Object.keys(sentBody(fetchMock)).some((key) => key.includes("search"));
			expect(hasSearchField, id).toBe(id !== "deepseek-api" && id !== "moonshot-api");
			vi.unstubAllGlobals();
		}
	});

	it("requires a version for Volcengine Ark's inference endpoint", async () => {
		vi.stubEnv("ARK_API_KEY", "test-key");
		expect(arkApi.validateTarget?.({ model: "doubao", provider: "ark-api", webSearch: false })).toMatch(
			/requires a model or endpoint id/,
		);
		expect(
			arkApi.validateTarget?.({ model: "doubao", provider: "ark-api", version: "ep-1", webSearch: false }),
		).toBeNull();
		await expect(arkApi.run("doubao", "prompt", { webSearch: false })).rejects.toThrow(/requires a version slug/);
	});

	it("marks a grounded run whose provider reports a search call but no queries", async () => {
		vi.stubEnv("DASHSCOPE_API_KEY", "test-key");
		const fetchMock = stubFetch({
			model: "qwen-plus",
			choices: [{ message: { content: "answer" } }],
			usage: { x_tools: { search: { count: 1 } } },
		});
		const result = await dashscopeApi.run("qwen", "prompt", { webSearch: true });
		expect(result.webQueries).toEqual([WEB_QUERIES_UNAVAILABLE]);
		expect(sentBody(fetchMock).search_options).toMatchObject({ enable_source: true, enable_citation: true });
	});

	it("parses structured research JSON", async () => {
		vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
		stubFetch({ model: "deepseek-chat", choices: [{ message: { content: '{"brand":"Elmo"}' } }] });
		const result = await deepseekApi.runStructuredResearch?.({
			prompt: "name the brand",
			schema: z.object({ brand: z.string() }),
			webSearch: false,
		});
		expect(result?.object).toEqual({ brand: "Elmo" });
	});
});

describe("OpenAI-compatible extraction", () => {
	it("reads the answer text from chat completions", () => {
		expect(extractTextFromOpenAICompatible({ choices: [{ message: { content: "Hello" } }] })).toBe("Hello");
	});

	it("collects citations from annotations, search_results, search_info, and references", () => {
		const raw = {
			choices: [
				{
					message: {
						annotations: [{ type: "url_citation", url_citation: { url: "https://a.example/1", title: "A" } }],
						search_results: [{ url: "https://b.example/2", title: "B" }],
						references: [{ link: "https://c.example/3", site_name: "C" }],
					},
				},
			],
			search_info: { search_results: [{ url: "https://d.example/4", title: "D" }] },
		};
		expect(extractCitationsFromOpenAICompatible(raw).map((citation) => citation.url)).toEqual([
			"https://a.example/1",
			"https://b.example/2",
			"https://d.example/4",
			"https://c.example/3",
		]);
	});
});
