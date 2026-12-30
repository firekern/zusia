// How a failing assistant is read: which failures are worth a new session, which answers
// are whole, and what an API stream may end with.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin } from "./load-plugin.mjs";
import { fakeAgent, withAgent } from "./acp-fake.mjs";

const plain = value => JSON.parse(JSON.stringify(value));
const lines = events => events.map(e => JSON.stringify(e)).join("\n") + "\n";
const request = session => ({
	ctx: { dir: "/d" }, files: { metadata: "# T\n", annotations: "", fullText: { status: "none", reason: "x" } },
	question: "Why?", history: [], session, images: [], onProgress() {}, onSpawn() {},
});
const SESSION = { id: "s-1", seen: 0 };

function cli(result) {
	const env = loadPlugin();
	const p = env.plugin;
	p.findBinary = async name => "/bin/" + name;
	p.runProcess = async (command, args, dir, onEvent) => {
		(result.events || []).forEach(e => onEvent && onEvent(e));
		return { stdout: lines(result.events || []), stderr: result.stderr || "", exitCode: result.exitCode ?? 1 };
	};
	return p;
}

test("only a session that is gone is worth a new one", () => {
	const { plugin: p } = loadPlugin();
	for (const gone of [
		"No conversation found with session ID: 0b1c",
		"thread/resume failed: no rollout found for thread id 019da1a1",
		"Failed to load conversation 12ab: file does not exist",
		"Session s-1 not found", "Unknown session s-1", "session 12 has expired", "The conversation no longer exists",
	]) {
		assert.equal(p.sessionLost(gone), true, gone);
	}
	for (const other of ["API Error: 529 overloaded_error", "429 usage limit reached", "fetch failed", "Not logged in · Please run /login",
		"claude exited with code 1", "error: unknown option '--effort'", "", null]) {
		assert.equal(p.sessionLost(other), false, String(other));
	}
});

test("claude, codex and agy: a lost session is asked again, anything else is not", async () => {
	for (const [run, wording] of [["runClaude", "No conversation found with session ID: s-1"], ["runCodex", "no rollout found for thread id s-1"],
		["runAntigravity", "Failed to load conversation s-1: not there"]]) {
		assert.equal((await cli({ stderr: wording })[run](request(SESSION))).resumeFailed, true, run);
		const limited = await cli({ stderr: "429 rate limit" })[run](request(SESSION));
		assert.equal(limited.resumeFailed, false, run);
		assert.equal(limited.error, "429 rate limit");
	}
});

test("claude: what was streamed before it failed is kept, its own error message is not an answer", async () => {
	const delta = text => ({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
	const died = await cli({ events: [delta("First, "), delta("take logs.")], stderr: "killed" }).runClaude(request(null));
	assert.equal(died.text, "");
	assert.equal(died.partialText, "First, take logs.");
	const said = "API Error: 529 Overloaded";
	for (const exitCode of [0, 1]) {
		const failed = await cli({ exitCode, events: [{ type: "assistant", message: { content: [{ type: "text", text: said }] } },
			{ type: "result", is_error: true, result: said }] }).runClaude(request(null));
		assert.deepEqual(plain([failed.text, failed.partialText, failed.error]), ["", "", said]);
	}
});

test("codex: a turn that failed after a message is not a whole answer; a reconnection is", async () => {
	const message = { type: "item.completed", item: { type: "agent_message", text: "Let me look." } };
	const failed = await cli({ events: [message, { type: "turn.failed", error: { message: "stream lost" } }] }).runCodex(request(null));
	assert.deepEqual(plain([failed.text, failed.partialText, failed.error]), ["", "Let me look.", "stream lost"]);
	const recovered = await cli({ exitCode: 0, events: [{ type: "error", message: "Reconnecting… 1/5" }, message] }).runCodex(request(null));
	assert.equal(recovered.text, "Let me look.");
});

test("a session that keeps failing in words not known here is given up after two in a row", async () => {
	const { plugin: p } = loadPlugin();
	const store = { sessions: {} };
	p.exportContext = async () => request(null).files;
	p.loadHistory = async () => [];
	p.appendHistory = async () => {};
	p.loadSessions = async () => plain(store.sessions);
	p.saveSessions = async (dir, sessions) => { store.sessions = plain(sessions); };
	store.sessions = { claude: { id: "s-1", seen: 0, prompt: p.PROMPT_VERSION, promptHash: p.promptHash("claude") } };
	const used = [];
	let error = "429 rate limit";
	p.runBackend = async (backend, { session }) => {
		used.push(session && session.id);
		return { text: "", error };
	};
	const ask = () => p.ask({ dir: "/d" }, "Why?", { backend: "claude", partial: "", progress() {} });
	await ask();
	await ask();
	error = "something odd";
	await ask();
	await ask();
	await ask();
	assert.deepEqual(used, ["s-1", "s-1", "s-1", "s-1", null], "a rate limit never counts");
});

test("a process whose caller fails is not left running", async () => {
	const { plugin: p } = loadPlugin();
	let killed = 0;
	const silent = { readString: async () => "" };
	p.spawnAgent = async () => ({ stdin: { write: async () => {}, close: async () => {} }, stdout: silent, stderr: silent, kill: () => { killed++; }, wait: async () => ({ exitCode: 0 }) });
	await assert.rejects(p.runProcess("/bin/x", [], "/d", null, () => { throw new Error("gone"); }), /gone/);
	assert.equal(killed, 1);
});

// ---------------------------------------------------------------- ACP

const KEY = "acp:commandcode";
const asked = extra => ({ ...request(null), ...extra });

test("acp: a prompt that fails for another reason is not sent again in a new session", async () => {
	for (const [message, resumeFailed] of [["429 too many requests", false], ["Session s-1 not found", true]]) {
		const fake = fakeAgent({ capabilities: { loadSession: true }, on: {
			"session/load": (m, agent) => agent.reply(m, {}),
			"session/prompt": (m, agent) => agent.fail(m, -32000, message),
		} });
		const { p } = withAgent(fake);
		const result = await p.runAcp(KEY, asked({ session: SESSION }));
		assert.equal(result.error, message);
		assert.equal(result.resumeFailed, resumeFailed, message);
	}
});

test("acp: an effort the agent does not take is said in the answer's steps, and the question goes on", async () => {
	const option = { id: "reasoning", name: "Reasoning", category: "thought_level", type: "select", currentValue: "low", options: [{ value: "low" }, { value: "high" }] };
	for (const [configOptions, effort, on, why] of [
		[[], "high", {}, /has no such setting/],
		[[option], "max", {}, /does not offer it/],
		[[option], "high", { "session/set_config_option": (m, agent) => agent.fail(m, -32602, "not with this model") }, /not with this model/],
		[[option], "", {}, null],
	]) {
		const steps = [];
		const { p } = withAgent(fakeAgent({ configOptions, on }));
		const result = await p.runAcp(KEY, asked({ effort, onProgress: ({ step }) => step && steps.push(step.label) }));
		assert.ok(result.text, "answered");
		assert.equal(steps.length, why ? 1 : 0);
		if (why) {
			assert.match(steps[0], /^Effort “(high|max)” not used: /);
			assert.match(steps[0], why);
		}
	}
});

test("acp: an agent is closed when what holds it fails, and killed when its stdin never closes", async () => {
	const fake = fakeAgent();
	const { p } = withAgent(fake);
	const result = await p.runAcp(KEY, asked({ onSpawn: () => { throw new Error("no view"); } }));
	assert.match(result.error, /no view/);
	assert.equal(fake.proc.stdin.closed, true);

	const deaf = fakeAgent();
	const { p: q } = withAgent(deaf);
	deaf.proc.stdin.close = () => new Promise(() => {});
	assert.ok((await q.runAcp(KEY, asked({}))).text);
	assert.equal(deaf.proc.killed, true);
});

// ---------------------------------------------------------------- API streams

const cfg = { baseURL: "http://127.0.0.1:8000/v1", contextTokens: 8192, outputTokens: 1024, stream: true, tools: false, vision: false, auth: "none", background: false };
// `chunks` arrive one by one; with `open` the server then keeps the connection.
function stream(backend, { chunks, open = false }) {
	const e = loadPlugin({ prefs: { ["extensions.zusia.api." + backend]: JSON.stringify(cfg) } });
	let cancelled = 0;
	e.window.Zotero.HTTP = { request: (method, url, options) => new Promise((resolve, reject) => {
		const xhr = new e.window.EventTarget();
		Object.assign(xhr, { status: 200, responseText: "" });
		options.requestObserver(xhr);
		options.cancellerReceiver(() => { cancelled++; reject(new Error("cancelled")); });
		for (const chunk of chunks) {
			xhr.responseText += chunk;
			xhr.dispatchEvent(new e.window.Event("progress"));
		}
		if (!open) resolve(xhr);
	}) };
	return { e, cancelled: () => cancelled, run: () => e.plugin.runAPIBackend(backend, { model: "m", effort: "", apiConfig: { ...e.plugin.getAPIConfig(backend), ...cfg },
		messages: [{ role: "user", content: "Hi" }], onProgress() {} }) };
}
const data = value => "data: " + (typeof value === "string" ? value : JSON.stringify(value)) + "\n\n";
const says = (content, finish_reason = null) => ({ choices: [{ delta: { content }, finish_reason }] });

test("api: [DONE] ends the answer though the connection stays open", async () => {
	const s = stream("openai", { open: true, chunks: [data(says("Whole.", "stop")), data("[DONE]")] });
	const result = await s.run();
	assert.equal(result.text, "Whole.");
	assert.equal(s.cancelled(), 1, "and the connection is let go");
});

test("api: [DONE] without a finish_reason is a whole answer; a stream that just ends is not", async () => {
	assert.equal((await stream("openai", { chunks: [data(says("Whole.")), data("[DONE]")] }).run()).text, "Whole.");
	const cut = await stream("openai", { chunks: [data(says("Hal"))] }).run();
	assert.deepEqual(plain([cut.text, cut.partialText, cut.diagnostic.code]), ["", "Hal", "incomplete"]);
	assert.equal((await stream("openai", { chunks: [data("[DONE]")] }).run()).diagnostic.code, "incomplete", "nothing said");
});

test("api: a last event with no blank line after it counts, one cut in the middle does not", async () => {
	const last = data(says(" two", "stop"));
	for (const tail of [last.trimEnd(), last.trimEnd() + "\n"]) {
		assert.equal((await stream("openai", { chunks: [data(says("One")), tail] }).run()).text, "One two");
	}
	const cut = await stream("openai", { chunks: [data(says("One")), last.slice(0, 20)] }).run();
	assert.deepEqual(plain([cut.text, cut.partialText, cut.diagnostic.code]), ["", "One", "incomplete"]);
});

test("api: an answer without end is stopped", async () => {
	const result = await stream("openai", { chunks: Array.from({ length: 5 }, () => data(says("x".repeat(300000)))) }).run();
	assert.equal(result.text, "");
	assert.match(result.error, /exceeded its limit|Invalid API stream/);
	assert.equal(result.partialText.length, 900000);
});

test("api: running out of output is not called a full context", () => {
	const { plugin: p } = loadPlugin();
	const diagnostic = p.apiDiagnostic(p.apiFailure("output", "The model reached its output limit before it finished."));
	assert.match(diagnostic.title, /did not fit/);
	assert.match(diagnostic.help, /output budget/);
});

test("api: after a failure the status no longer says what ran before, and an older read does not overwrite a newer one", async () => {
	const e = loadPlugin({ prefs: { "extensions.zusia.api.ollama": JSON.stringify(cfg), "extensions.zusia.ollama.model": "m", "extensions.zusia.backend": "ollama" } });
	const p = e.plugin;
	const config = p.getAPIConfig("ollama");
	p.publishAPIState("ollama", config, "m", { loaded: true, actualModel: "m-running", runtime: { contextTokens: 4096 }, diagnostic: null });
	p.providerJSON = async () => { throw new Error("connection interrupted"); };
	await p.refreshAPIRuntime("ollama", { force: true });
	const failed = p.apiState(config, "m");
	assert.deepEqual(plain([failed.loaded, failed.actualModel, failed.runtime]), [null, null, null]);

	p.providerJSON = async () => {
		// A question is asked, and answered, while the read is under way.
		p.publishAPIState("ollama", config, "m", { loaded: true, actualModel: "m-new", diagnostic: null });
		return { models: [] };
	};
	await p.refreshAPIRuntime("ollama", { force: true });
	assert.equal(p.apiState(config, "m").actualModel, "m-new");
});
