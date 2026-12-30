import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractRun } from "../../text-extraction";
import { tobeseen } from "./tobeseen";

const stored = (result: { rawOutput: unknown }) => extractRun(result.rawOutput, "tobeseen");

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}

const ok = (data: unknown) => ({ success: true, requestId: "req_1", data });

const RESULT_DETAIL = {
	taskId: "task-1",
	instructionId: "ins-1",
	date: "2026-12-30",
	eventId: "evt-1",
	scheduledAt: "2026-12-30T12:00:00+08:00",
	status: "RESULT_READY",
	eventType: "MONITOR_RESULT",
	resultTimestamp: "2026-12-30T12:01:00+08:00",
	resultHash: "hash",
	result: {
		messageType: "MONITOR_RESULT",
		conversation: {
			content: "推荐选择 **品牌甲**，参考来源。",
			references: [
				{ url: "https://example.com/a", title: "来源 A" },
				{ url: "https://example.com/b", title: "来源 B" },
				{ url: "https://example.com/a", title: "重复引用" },
				{ url: "javascript:alert(1)", title: "无效引用" },
			],
			searchTerms: ["家用咖啡机推荐", "小户型咖啡机"],
		},
	},
};

function readyCalls(eventId = "evt-1", detail: unknown = RESULT_DETAIL) {
	return [
		jsonResponse(ok({ taskId: "task-1", status: "ACTIVE", version: 1, activeVersion: 1, nextRunAt: null })),
		jsonResponse(ok({ taskId: "task-1", status: "ACTIVE" })),
		jsonResponse(
			ok({
				taskId: "task-1",
				date: "2026-12-30",
				totalCount: 1,
				items: [{ eventId, status: "RESULT_READY", eventType: "MONITOR_RESULT" }],
			}),
		),
		jsonResponse(ok(detail)),
	];
}

beforeEach(() => {
	vi.stubEnv("TOBESEEN_API_KEY", "test-key");
});

afterEach(() => {
	vi.clearAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("To Be Seen provider", () => {
	it("creates a single-day task, waits for its result event, and returns the detail payload", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-12-30T04:23:05Z"));
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(readyCalls()[0])
			.mockResolvedValueOnce(jsonResponse(ok({ taskId: "task-1", status: "ACTIVE" })))
			.mockResolvedValueOnce(
				jsonResponse(
					ok({
						taskId: "task-1",
						date: "2026-12-30",
						totalCount: 1,
						items: [{ eventId: "evt-1", status: "PROCESSING", eventType: null }],
					}),
				),
			)
			.mockResolvedValueOnce(jsonResponse(ok({ taskId: "task-1", status: "ACTIVE" })))
			.mockResolvedValueOnce(
				jsonResponse(
					ok({
						taskId: "task-1",
						date: "2026-12-30",
						totalCount: 1,
						items: [{ eventId: "evt-1", status: "RESULT_READY", eventType: "MONITOR_RESULT" }],
					}),
				),
			)
			.mockResolvedValueOnce(jsonResponse(ok(RESULT_DETAIL)));
		vi.stubGlobal("fetch", fetchMock);

		const promise = tobeseen.run("doubao", "家用咖啡机怎么选？");
		await vi.runAllTimersAsync();
		const result = await promise;

		expect(fetchMock).toHaveBeenCalledTimes(6);
		expect(String(fetchMock.mock.calls[0][0])).toBe(
			"https://oem.tobeseen.com.cn/geo-api/api/external/v1/monitor-tasks",
		);
		expect(fetchMock.mock.calls[0][1]).toMatchObject({
			method: "POST",
			headers: {
				Authorization: "Bearer test-key",
				"Content-Type": "application/json",
			},
		});
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			userId: "elmo",
			instructionId: expect.stringMatching(/^elmo-[0-9a-f-]{36}$/),
			sentAt: "2026-12-30T12:23:05+08:00",
			models: [{ name: "DOUBAO", channel: "WEB", mode: "FAST" }],
			strategy: { method: "RPA", cycle: "DAILY", startDate: "2026-12-30", endDate: "2026-12-30" },
			analysisEnabled: false,
			topics: [{ name: "Elmo", questions: ["家用咖啡机怎么选？"] }],
		});
		expect(String(fetchMock.mock.calls[1][0])).toBe(
			"https://oem.tobeseen.com.cn/geo-api/api/external/v1/monitor-tasks/task-1",
		);
		expect(String(fetchMock.mock.calls[2][0])).toBe(
			"https://oem.tobeseen.com.cn/geo-api/api/external/v1/result-events?taskId=task-1&date=2026-12-30&pageSize=100",
		);
		expect(String(fetchMock.mock.calls[5][0])).toBe(
			"https://oem.tobeseen.com.cn/geo-api/api/external/v1/result-events/evt-1?taskId=task-1&date=2026-12-30",
		);

		expect(stored(result).textContent).toBe("推荐选择 **品牌甲**，参考来源。");
		expect(stored(result).citations).toEqual([
			{ url: "https://example.com/a", title: "来源 A", domain: "example.com", citationIndex: 0 },
			{ url: "https://example.com/b", title: "来源 B", domain: "example.com", citationIndex: 1 },
		]);
		expect(result.webQueries).toEqual(["家用咖啡机推荐", "小户型咖啡机"]);
	});

	it.each([
		["doubao", "DOUBAO"],
		["deepseek", "DEEPSEEK"],
		["kimi", "KIMI"],
		["qwen", "QWEN"],
		["yuanbao", "YUANBAO"],
		["ernie", "BAIDU"],
	])("maps %s to the %s platform code", async (model, code) => {
		vi.useFakeTimers();
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(readyCalls()[0])
			.mockResolvedValueOnce(readyCalls()[1])
			.mockResolvedValueOnce(readyCalls()[2])
			.mockResolvedValueOnce(readyCalls()[3]);
		vi.stubGlobal("fetch", fetchMock);

		const promise = tobeseen.run(model, "测试问题");
		await vi.runAllTimersAsync();
		await promise;

		expect(JSON.parse(fetchMock.mock.calls[0][1].body).models[0].name).toBe(code);
	});

	it("reports a monitor exception event as a failed run with its error code", async () => {
		vi.useFakeTimers();
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(readyCalls()[0])
			.mockResolvedValueOnce(jsonResponse(ok({ taskId: "task-1", status: "ACTIVE" })))
			.mockResolvedValueOnce(
				jsonResponse(
					ok({
						taskId: "task-1",
						date: "2026-12-30",
						totalCount: 1,
						items: [
							{
								eventId: "evt-err",
								status: "RESULT_READY",
								eventType: "MONITOR_EXCEPTION",
								errorCode: "QUOTA_INSUFFICIENT",
							},
						],
					}),
				),
			);
		vi.stubGlobal("fetch", fetchMock);

		const rejection = tobeseen.run("kimi", "测试问题").catch((error: Error) => error);
		await vi.runAllTimersAsync();
		const error = await rejection;

		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toMatch(/QUOTA_INSUFFICIENT/);
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it("stops polling when the task is terminated", async () => {
		vi.useFakeTimers();
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(readyCalls()[0])
			.mockResolvedValueOnce(jsonResponse(ok({ taskId: "task-1", status: "TERMINATED" })));
		vi.stubGlobal("fetch", fetchMock);

		const rejection = tobeseen.run("kimi", "测试问题").catch((error: Error) => error);
		await vi.runAllTimersAsync();
		const error = await rejection;

		expect((error as Error).message).toMatch(/terminated/);
	});

	it("replays a create only after an ambiguous failure and a clean lookup", async () => {
		vi.useFakeTimers();
		const fetchMock = vi
			.fn()
			.mockRejectedValueOnce(new Error("socket hang up"))
			.mockResolvedValueOnce(jsonResponse(ok({ items: [{ taskId: "task-existing" }] })))
			.mockResolvedValueOnce(jsonResponse(ok({ taskId: "task-existing", status: "ACTIVE" })))
			.mockImplementationOnce(async () => readyCalls()[2])
			.mockResolvedValueOnce(jsonResponse(ok({ ...RESULT_DETAIL, taskId: "task-existing" })));
		vi.stubGlobal("fetch", fetchMock);

		const promise = tobeseen.run("qwen", "测试问题");
		await vi.runAllTimersAsync();
		await promise;

		const postCalls = fetchMock.mock.calls.filter((call) => call[1]?.method === "POST");
		expect(postCalls).toHaveLength(1);
		const lookup = new URL(String(fetchMock.mock.calls[1][0]));
		expect(lookup.pathname).toBe("/geo-api/api/external/v1/monitor-tasks");
		expect(lookup.searchParams.get("userId")).toBe("elmo");
		expect(lookup.searchParams.get("instructionId")).toMatch(/^elmo-/);
		expect(fetchMock.mock.calls[2][0].toString()).toMatch(/monitor-tasks\/task-existing/);
	});

	it("surfaces a rejected create without retrying", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(
			jsonResponse(
				{
					success: false,
					requestId: "req_2",
					error: { code: "CAPABILITY_NOT_SUPPORTED", message: "platform not supported" },
				},
				422,
			),
		);
		vi.stubGlobal("fetch", fetchMock);

		await expect(tobeseen.run("doubao", "测试问题")).rejects.toThrow(
			/CAPABILITY_NOT_SUPPORTED.*platform not supported/,
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("marks queries unavailable when a result cites sources but reports no search terms", async () => {
		vi.useFakeTimers();
		const detailWithoutTerms = {
			...RESULT_DETAIL,
			result: {
				...RESULT_DETAIL.result,
				conversation: { ...RESULT_DETAIL.result.conversation, searchTerms: undefined },
			},
		};
		const calls = readyCalls("evt-1", detailWithoutTerms);
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(calls[0])
			.mockResolvedValueOnce(calls[1])
			.mockResolvedValueOnce(calls[2])
			.mockResolvedValueOnce(calls[3]);
		vi.stubGlobal("fetch", fetchMock);

		const promise = tobeseen.run("ernie", "测试问题");
		await vi.runAllTimersAsync();
		const result = await promise;

		expect(result.webQueries).toEqual(["unavailable"]);
	});
});

describe("To Be Seen extraction compatibility", () => {
	it("reads the legacy conversation.answer field and empty references", () => {
		const legacy = {
			result: {
				conversation: {
					answer: "旧版增量结果里的回答正文",
					references: [{ url: "https://example.org/doc", title: "文档" }],
				},
			},
		};
		expect(stored({ rawOutput: legacy }).textContent).toBe("旧版增量结果里的回答正文");
		expect(stored({ rawOutput: legacy }).citations).toEqual([
			{ url: "https://example.org/doc", title: "文档", domain: "example.org", citationIndex: 0 },
		]);
	});
});

describe("To Be Seen targets", () => {
	it("accepts its supported offline consumer surfaces online only", () => {
		for (const model of ["doubao", "deepseek", "kimi", "qwen", "yuanbao", "ernie"]) {
			expect(tobeseen.validateTarget!({ model, provider: "tobeseen", version: undefined, webSearch: true })).toBeNull();
			expect(tobeseen.validateTarget!({ model, provider: "tobeseen", version: undefined, webSearch: false })).toMatch(
				/requires :online/,
			);
		}
	});

	it("rejects surfaces it cannot scrape", () => {
		expect(
			tobeseen.validateTarget!({ model: "chatgpt", provider: "tobeseen", version: undefined, webSearch: true }),
		).toMatch(/does not support/);
	});

	it("localizes to mainland China only", () => {
		const config = { model: "doubao", provider: "tobeseen", version: undefined, webSearch: true };
		expect(tobeseen.localizes!(config, "CN")).toBe(true);
		expect(tobeseen.localizes!(config, "US")).toBe(false);
	});

	it("reports configured only when the API key is present", () => {
		expect(tobeseen.isConfigured()).toBe(true);
		vi.stubEnv("TOBESEEN_API_KEY", "");
		expect(tobeseen.isConfigured()).toBe(false);
	});
});
