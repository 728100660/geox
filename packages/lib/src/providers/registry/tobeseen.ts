import { randomUUID } from "node:crypto";
import { getCredential } from "../../secrets";
import { extractCitationsFromTobeseen, tobeseenConversation } from "../../text-extraction";
import { configuredWhen, reportedWebQueries } from "../config";
import type { ModelConfig, Provider, ProviderOptions, ScrapeResult } from "../types";
import { pollTask } from "./poll-task";
import { isTransientStatus, queriesFromKeys, sleep } from "./scrape-shared";

const TOBESEEN_BASE_URL = "https://oem.tobeseen.com.cn/geo-api/api/external/v1";

/** Model name in Elmo to the platform code To Be Seen's capabilities API lists. */
const TOBESEEN_PLATFORMS: Record<string, string> = {
	doubao: "DOUBAO",
	deepseek: "DEEPSEEK",
	kimi: "KIMI",
	qwen: "QWEN",
	yuanbao: "YUANBAO",
	ernie: "BAIDU",
};

const REQUEST_TIMEOUT_MS = 30_000;
/** A DAILY task is queued and may wait for a free RPA slot before it runs. */
const TOTAL_TIMEOUT_MS = 45 * 60 * 1000;
const READ_RETRIES = 3;
const MAX_RETRY_DELAY_MS = 30_000;
const USER_ID = "elmo";
/** The API caps in-flight requests per account (4 on list/query endpoints, 10 overall). */
const MAX_CONCURRENT_REQUESTS = 3;

let activeRequests = 0;
const requestQueue: Array<() => void> = [];

async function withRequestSlot<T>(work: () => Promise<T>): Promise<T> {
	if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
		await new Promise<void>((resolve) => requestQueue.push(resolve));
	}
	activeRequests += 1;
	try {
		return await work();
	} finally {
		activeRequests -= 1;
		requestQueue.shift()?.();
	}
}

class ToBeSeenError extends Error {
	transient: boolean;
	retryAfterMs?: number;

	constructor(message: string, options: { transient?: boolean; retryAfterMs?: number } = {}) {
		super(message);
		this.name = "ToBeSeenError";
		this.transient = options.transient ?? false;
		this.retryAfterMs = options.retryAfterMs;
	}
}

/** The API wants an explicit +08:00 timestamp and a plan date in Beijing time. */
function chinaTime(timestamp: number): { date: string; sentAt: string } {
	const shifted = new Date(timestamp + 8 * 60 * 60 * 1000).toISOString();
	return { date: shifted.slice(0, 10), sentAt: `${shifted.slice(0, 19)}+08:00` };
}

function retryAfterMs(res: Response): number | undefined {
	const header = res.headers.get("retry-after");
	if (!header) return undefined;
	const seconds = Number(header);
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
	const at = Date.parse(header);
	return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

interface RequestOptions {
	method?: "GET" | "POST";
	query?: Record<string, string | number | undefined>;
	body?: string;
}

function buildUrl(path: string, query?: RequestOptions["query"]): URL {
	const url = new URL(`${TOBESEEN_BASE_URL}${path}`);
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value !== undefined) url.searchParams.set(key, String(value));
	}
	return url;
}

async function send(url: URL, method: "GET" | "POST", body?: string): Promise<{ res: Response; raw: string }> {
	return withRequestSlot(async () => {
		try {
			const res = await fetch(url, {
				method,
				redirect: "manual",
				headers: {
					Authorization: `Bearer ${getCredential("TOBESEEN_API_KEY")}`,
					Accept: "application/json",
					...(body === undefined ? {} : { "Content-Type": "application/json" }),
				},
				body,
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			return { res, raw: await res.text() };
		} catch (error) {
			throw new ToBeSeenError(`To Be Seen request failed (${error instanceof Error ? error.message : String(error)})`, {
				transient: true,
			});
		}
	});
}

function parseJson(raw: string): any {
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

function apiError(method: string, path: string, res: Response, payload: any, raw: string): ToBeSeenError {
	const code = typeof payload?.error?.code === "string" ? payload.error.code : undefined;
	const message = typeof payload?.error?.message === "string" ? payload.error.message.slice(0, 300) : raw.slice(0, 300);
	const details = [code, message].filter(Boolean).join(": ");
	return new ToBeSeenError(`To Be Seen API ${method} ${path} failed (${res.status}${details ? ` ${details}` : ""})`, {
		transient: isTransientStatus(res.status),
		retryAfterMs: retryAfterMs(res),
	});
}

async function request<T>(path: string, { method = "GET", query, body }: RequestOptions = {}): Promise<T> {
	const { res, raw } = await send(buildUrl(path, query), method, body);
	if (res.status >= 300 && res.status < 400) {
		throw new ToBeSeenError(`To Be Seen request redirected (${res.status})`);
	}
	const payload = parseJson(raw);
	if (!res.ok || payload?.success === false) throw apiError(method, path, res, payload, raw);
	if (payload?.success !== true || !payload.data || typeof payload.data !== "object") {
		throw new ToBeSeenError(`To Be Seen API ${method} ${path} returned an invalid response`, { transient: true });
	}
	return payload.data as T;
}

async function read<T>(path: string, query?: RequestOptions["query"]): Promise<T> {
	let lastError: unknown;
	for (let attempt = 0; attempt < READ_RETRIES; attempt++) {
		try {
			return await request<T>(path, { query });
		} catch (error) {
			if (!(error instanceof ToBeSeenError) || !error.transient || attempt === READ_RETRIES - 1) throw error;
			lastError = error;
			const backoff = 1000 * 2 ** attempt + Math.floor(Math.random() * 250);
			await sleep(Math.min(error.retryAfterMs ?? backoff, MAX_RETRY_DELAY_MS));
		}
	}
	throw lastError;
}

async function findTask(instructionId: string, userId: string): Promise<{ taskId: string } | null> {
	const data = await read<{ items?: any[] }>("/monitor-tasks", {
		instructionId,
		userId,
		page: 1,
		pageSize: 2,
	});
	if (!Array.isArray(data.items)) {
		throw new ToBeSeenError("To Be Seen task lookup returned an invalid response", { transient: true });
	}
	const taskId = data.items[0]?.taskId;
	return typeof taskId === "string" && taskId ? { taskId } : null;
}

async function submitTask(body: string): Promise<{ taskId: string }> {
	const data = await request<Record<string, any>>("/monitor-tasks", { method: "POST", body });
	if (typeof data.taskId !== "string" || !data.taskId) {
		throw new ToBeSeenError("To Be Seen create task returned no taskId", { transient: true });
	}
	return { taskId: data.taskId };
}

/** undefined means the lookup failed, which cannot authorize a replay. */
async function lookupExisting(payload: Record<string, any>): Promise<{ taskId: string } | null | undefined> {
	try {
		return await findTask(payload.instructionId, payload.userId);
	} catch {
		return undefined;
	}
}

/**
 * Replays the identical create only when the outcome was ambiguous and a lookup
 * by instructionId confirmed no task exists yet on the same Beijing day.
 */
async function createTask(payload: Record<string, any>): Promise<{ taskId: string }> {
	const body = JSON.stringify(payload);
	let lastError: unknown;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			return await submitTask(body);
		} catch (error) {
			if (!(error instanceof ToBeSeenError) || !error.transient) throw error;
			lastError = error;
		}
		const existing = await lookupExisting(payload);
		if (existing === undefined) break;
		if (existing) return existing;
		if (attempt === 1 || chinaTime(Date.now()).date !== payload.strategy.startDate) break;
		await sleep(500);
	}
	throw lastError instanceof Error ? lastError : new Error("To Be Seen create task failed");
}

function exceptionDetail(item: any): string {
	const code =
		typeof item?.errorCode === "string"
			? item.errorCode
			: typeof item?.result?.errorCode === "string"
				? item.result.errorCode
				: undefined;
	const reason =
		typeof item?.result?.reason === "string"
			? item.result.reason
			: typeof item?.reason === "string"
				? item.reason
				: undefined;
	const details = [code, reason].filter(Boolean).join(": ");
	return details ? ` (${details})` : "";
}

async function inspectFinishedEvent(
	taskId: string,
	date: string,
	eventId: string,
): Promise<Record<string, any> | null> {
	const event = await read<Record<string, any>>(`/result-events/${encodeURIComponent(eventId)}`, { taskId, date });
	if (!event.result || typeof event.result !== "object") return null;
	if (event.result.messageType === "MONITOR_EXCEPTION" || event.eventType === "MONITOR_EXCEPTION") {
		throw new Error(`To Be Seen task ${taskId} failed${exceptionDetail(event)}`);
	}
	return event;
}

async function pollOnce(taskId: string, date: string): Promise<{ status: string; detail: Record<string, any> | null }> {
	const task = await read<Record<string, any>>(`/monitor-tasks/${encodeURIComponent(taskId)}`);
	const status = typeof task.status === "string" ? task.status : "unknown";
	if (status === "TERMINATED") throw new Error(`To Be Seen task ${taskId} was terminated`);

	const events = await read<{ items?: any[] }>("/result-events", { taskId, date, pageSize: 100 });
	const items = Array.isArray(events.items) ? events.items : [];
	const finished = items.find(
		(item) => item?.eventType === "MONITOR_RESULT" || item?.eventType === "MONITOR_EXCEPTION",
	);
	if (finished?.eventType === "MONITOR_EXCEPTION") {
		throw new Error(`To Be Seen task ${taskId} failed${exceptionDetail(finished)}`);
	}
	if (finished?.eventType === "MONITOR_RESULT") {
		const detail = await inspectFinishedEvent(taskId, date, finished.eventId);
		if (detail) return { status: "COMPLETED", detail };
	}
	if (status === "COMPLETED" && items.length === 0) {
		throw new Error(`To Be Seen task ${taskId} completed without a result event`);
	}
	return { status, detail: null };
}

async function pollResult(taskId: string, date: string): Promise<Record<string, any>> {
	let taskStatus = "unknown";
	const snapshot = await pollTask<{ status: string; detail: Record<string, any> | null }>({
		describe: `To Be Seen task ${taskId}`,
		poll: async () => {
			const current = await pollOnce(taskId, date);
			taskStatus = current.status;
			return current;
		},
		classify: (current) => (current.detail ? "ready" : "running"),
		describeStatus: () => taskStatus,
		totalTimeoutMs: TOTAL_TIMEOUT_MS,
	});
	if (!snapshot.detail) throw new Error(`To Be Seen task ${taskId} returned no result`);
	return snapshot.detail;
}

function buildPayload(platform: string, prompt: string, instructionSuffix: string) {
	const { date, sentAt } = chinaTime(Date.now());
	return {
		userId: USER_ID,
		instructionId: `elmo-${instructionSuffix}`,
		sentAt,
		models: [{ name: platform, channel: "WEB", mode: "FAST" }],
		strategy: { method: "RPA", cycle: "DAILY", startDate: date, endDate: date },
		analysisEnabled: false,
		topics: [{ name: "Elmo", questions: [prompt] }],
	};
}

export const tobeseen: Provider = {
	id: "tobeseen",
	name: "To Be Seen",
	access: "scraped",
	docsAnchor: "to-be-seen",

	isConfigured: configuredWhen("TOBESEEN_API_KEY"),

	validateTarget(config: ModelConfig) {
		if (!Object.hasOwn(TOBESEEN_PLATFORMS, config.model)) {
			return `To Be Seen does not support model "${config.model}". Supported: ${Object.keys(TOBESEEN_PLATFORMS).join(", ")}`;
		}
		if (!config.webSearch) {
			return `${config.model}:tobeseen requires :online — To Be Seen records the live consumer answer`;
		}
		return null;
	},

	localizes(_config: ModelConfig, country: string) {
		return country === "CN";
	},

	async run(model: string, prompt: string, _options?: ProviderOptions): Promise<ScrapeResult> {
		const platform = TOBESEEN_PLATFORMS[model];
		if (!platform) {
			throw new Error(
				`To Be Seen: no platform mapping for model "${model}". Supported: ${Object.keys(TOBESEEN_PLATFORMS).join(", ")}`,
			);
		}

		const payload = buildPayload(platform, prompt, randomUUID());
		const { taskId } = await createTask(payload);
		const detail = await pollResult(taskId, payload.strategy.startDate);
		const conversation = tobeseenConversation(detail) ?? {};
		const queries = queriesFromKeys(conversation, ["searchTerms"]);
		const citations = extractCitationsFromTobeseen(detail);

		return {
			rawOutput: detail,
			webQueries: reportedWebQueries(queries, { searchProven: citations.length > 0 }),
		};
	},
};
