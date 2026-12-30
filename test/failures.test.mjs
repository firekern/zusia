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
