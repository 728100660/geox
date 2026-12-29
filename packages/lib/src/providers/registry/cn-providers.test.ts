import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { WEB_QUERIES_UNAVAILABLE } from "../../constants";
import {
	extractCitationsFromKimi,
	extractCitationsFromOpenAICompatible,
	extractTextFromKimi,
	extractTextFromOpenAICompatible,
} from "../../text-extraction";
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
		[deepseekApi, "DEEPSEEK_API_KEY", "https://api.deepseek.com/v1/chat/completions", "deepseek-flash"],
		[
			dashscopeApi,
			"DASHSCOPE_API_KEY",
			"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
			"qwen-plus",
		],
		[hunyuanApi, "HUNYUAN_API_KEY", "https://tokenhub.tencentmaas.com/v1/chat/completions", "hy4"],
		[moonshotApi, "MOONSHOT_API_KEY", "https://api.moonshot.cn/v1/chat/completions", "kimi-k3.1-pro"],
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
			"dashscope-api": dashscopeApi,
			"hunyuan-api": hunyuanApi,
			"ark-api": arkApi,
			"qianfan-api": qianfanApi,
		};
		for (const [id, provider] of Object.entries(providers)) {
			vi.stubEnv(keys[id], "test-key");
			const fetchMock = stubFetch({ model: "m", choices: [{ message: { content: "answer" } }] });
			await provider.run("m", "prompt", { webSearch: true, version: "ep-1" });
			expect(
				Object.keys(sentBody(fetchMock)).some((key) => key.includes("search")),
				id,
			).toBe(true);
			vi.unstubAllGlobals();
		}
	});

	it("declares DeepSeek's server search tool on :online, and leaves it off otherwise", async () => {
		vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
		let fetchMock = stubFetch({ model: "deepseek-flash", choices: [{ message: { content: "answer" } }] });

		await deepseekApi.run("deepseek", "prompt", { webSearch: true, version: "deepseek-flash" });
		expect(fetchMock.mock.calls[0][0]).toBe("https://api.deepseek.com/v1/chat/completions");
		expect(sentBody(fetchMock).tools).toEqual([{ type: "deepseek_web_search", name: "deepseek_web_search" }]);
		vi.unstubAllGlobals();

		fetchMock = stubFetch({ model: "deepseek-flash", choices: [{ message: { content: "answer" } }] });
		await deepseekApi.run("deepseek", "prompt", { webSearch: false, version: "deepseek-flash" });
		expect(sentBody(fetchMock).tools).toBeUndefined();
	});

	it("sends Kimi's :online runs to the Responses API with the web_search tool", async () => {
		vi.stubEnv("MOONSHOT_API_KEY", "test-key");
		const fetchMock = stubFetch({ model: "kimi-k3.1-pro", output: [] });

		await moonshotApi.run("kimi", "prompt", { webSearch: true, version: "kimi-k3.1-pro" });

		expect(fetchMock.mock.calls[0][0]).toBe("https://api.moonshot.cn/v1/responses");
		expect(sentBody(fetchMock)).toMatchObject({
			model: "kimi-k3.1-pro",
			input: "prompt",
			tools: [{ type: "web_search" }],
			include: ["web_search_call.action.sources"],
		});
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
		stubFetch({ model: "deepseek-flash", choices: [{ message: { content: '{"brand":"Elmo"}' } }] });
		const result = await deepseekApi.runStructuredResearch?.({
			prompt: "name the brand",
			schema: z.object({ brand: z.string() }),
			webSearch: false,
		});
		expect(result?.object).toEqual({ brand: "Elmo" });
	});

	it("keeps DeepSeek's search tool out of JSON structured research", async () => {
		vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
		const fetchMock = stubFetch({
			model: "deepseek-flash",
			choices: [{ message: { content: '{"brand":"Elmo"}' } }],
		});
		await deepseekApi.runStructuredResearch?.({
			prompt: "name the brand",
			schema: z.object({ brand: z.string() }),
		});
		const body = sentBody(fetchMock);
		expect(body.response_format).toEqual({ type: "json_object" });
		expect(body.tools).toBeUndefined();
	});

	it("reads DeepSeek's search queries and sources from server_tool_calls", async () => {
		vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
		stubFetch({
			model: "deepseek-flash",
			choices: [
				{
					finish_reason: "stop",
					message: {
						content: "answer",
						annotations: [{ type: "url_citation", url_citation: { url: "https://a.example/1", title: "A" } }],
						server_tool_calls: [
							{
								index: 0,
								calls: [
									{
										type: "deepseek_web_search",
										kind: "search",
										action: { type: "search", queries: ["q1", "q2"] },
										status: "completed",
										sources: [{ type: "url", url: "https://b.example/2", title: "B" }],
									},
								],
							},
						],
					},
				},
			],
		});
		const result = await deepseekApi.run("deepseek", "prompt", { webSearch: true, version: "deepseek-flash" });
		expect(result.webQueries).toEqual(["q1", "q2"]);
		expect(extractCitationsFromOpenAICompatible(result.rawOutput).map((citation) => citation.url)).toEqual([
			"https://a.example/1",
			"https://b.example/2",
		]);
	});

	it("marks DeepSeek's grounded run unavailable when usage reports a search but no queries were returned", async () => {
		vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
		stubFetch({
			model: "deepseek-flash",
			choices: [{ message: { content: "answer" } }],
			usage: { server_tool_use: { tool_search: 1 } },
		});
		const result = await deepseekApi.run("deepseek", "prompt", { webSearch: true, version: "deepseek-flash" });
		expect(result.webQueries).toEqual([WEB_QUERIES_UNAVAILABLE]);
	});

	it("reads Kimi's Responses API web_search call, answer text, and sources", async () => {
		vi.stubEnv("MOONSHOT_API_KEY", "test-key");
		const payload = {
			model: "kimi-k3.1-pro",
			output: [
				{
					type: "web_search_call",
					id: "ws_1",
					status: "completed",
					action: {
						type: "search",
						query: "elmo geo",
						sources: [{ type: "url", url: "https://a.example/1", title: "A" }],
					},
				},
				{
					type: "message",
					content: [
						{
							type: "output_text",
							text: "The answer.",
							annotations: [{ type: "url_citation", url: "https://b.example/2", title: "B" }],
						},
					],
				},
			],
		};
		stubFetch(payload);
		const result = await moonshotApi.run("kimi", "prompt", { webSearch: true, version: "kimi-k3.1-pro" });
		expect(result.webQueries).toEqual(["elmo geo"]);
		expect(extractTextFromKimi(result.rawOutput)).toBe("The answer.");
		expect(extractCitationsFromKimi(result.rawOutput).map((citation) => citation.url)).toEqual([
			"https://a.example/1",
			"https://b.example/2",
		]);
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
