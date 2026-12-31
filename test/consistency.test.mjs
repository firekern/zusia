// The chat, its memory and the jobs behind it stay consistent when an answer is retried,
// a chat is swapped, a job hangs, a question is stopped or something fails half way.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { loadPlugin, openChat } from "./load-plugin.mjs";

const PREFIX = "extensions.zusia.";
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const turns = (n, from = 0) => Array.from({ length: n }, (_, k) => [
	{ role: "user", text: "Question " + (from + k), ts: 1000 + 2 * (from + k) },
	{ role: "assistant", text: "Answer " + (from + k), ts: 1001 + 2 * (from + k), backend: "claude" },
]).flat();
const deferred = () => {
	const d = {};
	d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
	return d;
};

// A question left unanswered keeps its seconds counter running, and the test process with it.
const windows = [];
afterEach(() => windows.splice(0).forEach(w => w.close()));

function chat(history = [], { prefs = {}, memory = null } = {}) {
	const files = new Map([["/d/chat.json", JSON.stringify(history)]]);
	if (memory) files.set("/d/memory.json", JSON.stringify(memory));
	const env = loadPlugin({ files, prefs });
	windows.push(env.window);
	env.window.Element.prototype.scrollIntoView = function () { this.dataset.scrolled = "1"; };
	env.window.Zotero.File.pathToFileURI = path => "file://" + path;
	env.window.Zotero.File.iterateDirectory = async (dir, onEntry) => {
		[...files.keys()].filter(p => p.startsWith(dir + "/")).forEach(p => onEntry({ name: p.slice(dir.length + 1), path: p }));
	};
	const paperItem = { id: 1, libraryID: 1, key: "PAPERKEY", getField: () => "", getCreators: () => [], isRegularItem: () => true };
	const { root, view } = openChat(env, { ctx: { dir: "/d", paperItem, attachmentItem: null } });
	view.send = (text, images) => env.plugin.sendText(view, text, images);
	const errors = [];
	env.plugin.logError = (where, e) => errors.push(where + ": " + (e.message || e));
	const read = name => JSON.parse(files.get("/d/" + name));
	return { ...env, root, view, errors, read, archives: () => [...files.keys()].filter(p => /\/chat-.*\.json$/.test(p)) };
}
// Answers each question when told to: `asked[i].answer(result)`.
function heldBackend(plugin) {
	const asked = [];
	plugin.runBackend = (backend, request) => {
		const d = deferred();
		asked.push({ request, answer: d.resolve });
		return d.promise;
	};
	return asked;
}

// ---------------------------------------------------------------- retry

test("retry: the old answer stays on disk until the new one is in, then is replaced", async () => {
	const env = chat(turns(3));
	const asked = heldBackend(env.plugin);
	env.plugin.renderMessages(env.view, env.read("chat.json"));
	await env.plugin.retry(env.view, 5);
	await settle();
	assert.equal(env.read("chat.json").length, 6, "nothing is dropped while the new answer is written");
	assert.deepEqual(plain(asked[0].request.history.map(m => m.text)), ["Question 0", "Answer 0", "Question 1", "Answer 1"], "the old one is not shown to the assistant");
	asked[0].answer({ text: "Better.", sessionId: "s" });
	await settle();
	const after = env.read("chat.json");
	assert.equal(after.length, 6);
	assert.deepEqual(after.slice(4).map(m => m.text), ["Question 2", "Better."]);
});

test("retry: a failed or stopped one brings the old answer back", async () => {
	for (const result of [{ text: "", error: "rate limited" }, null]) {
		const env = chat(turns(2));
		const asked = heldBackend(env.plugin);
		env.plugin.renderMessages(env.view, env.read("chat.json"));
		await env.plugin.retry(env.view, 3);
		await settle();
		if (result) {
			asked[0].answer(result);
		}
		else {
			env.plugin._pending.get("/d").cancel();
			asked[0].answer({ text: "", error: "killed" });
		}
		await settle();
		assert.equal(env.read("chat.json").length, 4);
		assert.match(env.view.logEl.textContent, /Answer 1/);
		assert.equal(env.view.input.value, "", "the question is still in the chat, so not in the message box too");
	}
});

test("retry: half an answer does not take the place of a whole one", async () => {
	const env = chat(turns(2));
	const asked = heldBackend(env.plugin);
	const retryWith = async (index, text) => {
		await env.plugin.retry(env.view, index);
		await settle();
		asked.at(-1).request.onProgress({ text });
		env.plugin._pending.get("/d").cancel();
		asked.at(-1).answer({ text: "", error: "killed" });
		await settle();
		return env.read("chat.json").map(m => m.text);
	};
	env.plugin.renderMessages(env.view, env.read("chat.json"));
	assert.deepEqual((await retryWith(3, "Half")).slice(2), ["Question 1", "Answer 1", "Question 1", "Half"], "both are kept");
	assert.deepEqual((await retryWith(5, "Another half")).slice(2), ["Question 1", "Answer 1", "Question 1", "Another half"], "a half one is replaced");
});

test("retry: only the chat's last answer, as it is on disk now, is asked again", async () => {
	const env = chat(turns(2));
	const asked = heldBackend(env.plugin);
	env.plugin.renderMessages(env.view, env.read("chat.json"));
	// Another window went on with the chat.
	env.files.set("/d/chat.json", JSON.stringify(turns(4)));
	await env.plugin.retry(env.view, 3);
	await settle();
	assert.equal(asked.length, 0);
	assert.match(env.view.logEl.textContent, /Answer 3/, "the chat shown is brought up to date instead");
	await Promise.all([env.plugin.retry(env.view, 7), env.plugin.retry(env.view, 7)]);
	await settle();
	assert.equal(asked.length, 1, "a double click asks once");
	assert.ok(env.view.logEl.querySelector(".zs-live"), "and its answer in progress stays on screen");
});

test("retry: the memory counts the replaced turn as not covered", async () => {
	const env = chat(turns(3), { memory: { version: 1, items: [], summary: "", nextId: 1, coveredThrough: 5, epoch: 2 } });
	const asked = heldBackend(env.plugin);
	env.plugin._memoryFailed.set("/d", 6);
	await env.plugin.retry(env.view, 5);
	await settle();
	asked[0].answer({ text: "Better.", sessionId: "s" });
	await settle();
	assert.equal(env.read("memory.json").coveredThrough, 3);
	assert.equal(env.plugin._memoryFailed.get("/d"), 4);
	assert.equal(await env.plugin.consolidationDue("/d", "leave"), true);
});

test("retry: a memory update that read the replaced answer is dropped", async () => {
	const env = chat(turns(3));
	const call = deferred();
	env.plugin.runBackgroundCall = () => call.promise;
	env.plugin.queueConsolidation("/d");
	await settle();
	const asked = heldBackend(env.plugin);
	await env.plugin.retry(env.view, 5);
	await settle();
	asked[0].answer({ text: "Better.", sessionId: "s" });
	await settle();
	call.resolve({ text: JSON.stringify({ add: [{ kind: "understood", text: "From the answer that was replaced" }] }), error: "" });
	await settle();
	const memory = await env.plugin.loadMemory("/d");
	assert.deepEqual(plain(memory.items), []);
	assert.equal(memory.coveredThrough, -1);
});

// ---------------------------------------------------------------- swapping chats

test("new chat: a memory update running on the chat put away is not done again for its archive", async () => {
	for (const [cut, left] of [[false, []], [true, [{ from: 2 }]]]) {
		const env = chat(turns(2));
		const call = deferred();
		let calls = 0;
		env.plugin.runBackgroundCall = () => (++calls === 1 ? call.promise : new Promise(() => {}));
		if (cut) {
			const batch = env.plugin.consolidationBatch;
			env.plugin.consolidationBatch = (history, from) => batch.call(env.plugin, history, from, 200);
		}
		env.plugin.queueConsolidation("/d");
		await settle();
		await env.plugin.newChat(env.root);
		assert.equal((await env.plugin.loadMemory("/d")).pendingArchives.length, 1);
		call.resolve({ text: JSON.stringify({ add: [{ kind: "understood", text: "Fourier" }] }), error: "" });
		await settle();
		const memory = await env.plugin.loadMemory("/d");
		assert.deepEqual(plain(memory.items.map(i => i.text)), ["Fourier"], "what was learnt is kept");
		assert.equal(memory.coveredThrough, -1, "the new chat is not covered");
		assert.deepEqual(plain(memory.pendingArchives.map(a => ({ from: a.from }))), left, "only what the update did not read is still owed");
		assert.equal(calls, 1 + left.length);
	}
});

test("restore: the archive is read again, so a stale search result cannot bring back an old copy of it", async () => {
	const env = chat(turns(1, 50));
	env.files.set("/d/chat-old.json", JSON.stringify(turns(4)));
	const item = { id: 1 };
	env.window.Zotero.Items = { getByLibraryAndKey: () => item };
	// What the search menu read when it opened, before the file grew.
	await env.plugin.openSearchResult(env.root, { index: 0, chat: { dir: "/d", libraryID: 1, key: "PAPERKEY", path: "/d/chat-old.json", current: false, history: turns(1) } });
	assert.equal(env.read("chat.json").length, 8);
	assert.equal(env.archives().length, 1, "the chat it replaced is put away, the restored one is no longer an archive");
});

test("restore: an archive already gone or damaged leaves the current chat alone", async () => {
	for (const damaged of [false, true]) {
		const env = chat(turns(1));
		if (damaged) env.files.set("/d/chat-old.json", "{ not json");
		await env.plugin.restoreChat(env.root, { path: "/d/chat-old.json" });
		assert.equal(env.read("chat.json").length, 2);
		assert.deepEqual(env.archives(), []);
		assert.match(env.view.logEl.textContent, /could not be opened|Answer 0/);
		if (damaged) assert.equal(env.files.get("/d/chat-old.json.damaged"), "{ not json");
	}
});

test("a swap that fails half way loses neither chat", async () => {
	const env = chat(turns(1));
	env.files.set("/d/chat-old.json", JSON.stringify(turns(3)));
	const writeAtomic = env.plugin.writeAtomic;
	env.plugin.writeAtomic = async (path, text) => {
		if (path.endsWith("session.json")) throw new Error("disk full");
		return writeAtomic.call(env.plugin, path, text);
	};
	await assert.rejects(env.plugin.restoreChat(env.root, { path: "/d/chat-old.json" }), /disk full/);
	const everywhere = [...env.files.values()].join("");
	assert.match(everywhere, /Answer 0/);
	assert.ok(env.files.has("/d/chat-old.json"), "the archive goes only once everything else is written");
});

// ---------------------------------------------------------------- jobs

test("jobs: a call that hangs before its program starts does not hold the queue for good", async () => {
	const env = chat();
	const { plugin, window } = env;
	const timers = [];
	window.Zotero.Promise.delay = ms => new Promise(resolve => timers.push({ ms, resolve }));
	plugin.runBackgroundCall = env.runBackgroundCall;
	plugin.makeJobDir = async () => "/tmp/job";
	let removed = 0;
	const { OS } = window.ChromeUtils.importESModule();
	OS.File.removeDir = async () => { removed++; };
	plugin.findBinary = () => new Promise(() => {});
	const results = [];
	plugin.queueJob({ key: "a", dir: "/d", run: async job => { results.push(await plugin.runBackgroundCall("claude", "x", job)); } });
	plugin.queueJob({ key: "b", dir: "/d", run: async () => { results.push("next"); } });
	await settle();
	assert.deepEqual(results, []);
	timers.find(t => t.ms === plugin.JOB_TIMEOUT_MS).resolve();
	await settle();
	assert.match(results[0].error, /no answer within 5 minutes/);
	assert.equal(results[1], "next");
	assert.equal(removed, 1);
});

test("jobs: a program that ignores the kill, or starts after the deadline, does not hold the queue either", async () => {
	const env = chat();
	const { plugin, window } = env;
	const timers = [];
	window.Zotero.Promise.delay = ms => new Promise(resolve => timers.push({ ms, resolve }));
	window.ChromeUtils.importESModule().OS.File.removeDir = async () => {};
	plugin.makeJobDir = async () => "/tmp/job";
	let kills = 0;
	const proc = { kill: () => { kills++; } };
	let spawn;
	const stuck = plugin.runJob(null, ({ onSpawn }) => { spawn = onSpawn; onSpawn(proc); return new Promise(() => {}); });
	await settle();
	timers.find(t => t.ms === plugin.JOB_TIMEOUT_MS).resolve();
	await settle();
	assert.equal(kills, 1);
	timers.find(t => t.ms === plugin.JOB_KILL_GRACE_MS).resolve();
	assert.match((await stuck).error, /no answer/);
	spawn(proc);
	assert.equal(kills, 2, "one that starts too late is stopped at once");
});

test("jobs: what a background prompt to Antigravity carries always fits its inline budget", () => {
	const env = chat([], { prefs: { [PREFIX + "backend"]: "agy" } });
	const { plugin, window, map } = env;
	window.Zotero.isWin = true;
	assert.equal(plugin.jobInputChars("agy", 16000, 11900), 0, "nothing left is nothing, not a minimum over the budget");
	const memory = { ...map.emptyMemory(), summary: "s".repeat(1500),
		items: map.MEMORY_KINDS.flatMap(kind => Array.from({ length: map.MEMORY_CAPS[kind] }, (_, i) => ({ id: "m" + kind + i, kind, text: kind + " " + "w".repeat(270) }))) };
	const structure = { labels: [], confidence: 0, outlineMethod: "zotero", files: [],
		outline: Array.from({ length: 80 }, (_, i) => ({ id: String(i + 1), title: "A long section title number " + i, level: 1, start: i, end: i })) };
	const fixed = plugin.consolidationPrompt(memory, null, structure, { messages: [] }, plugin.jobRoom("agy"));
	const room = plugin.jobInputChars("agy", 16000, fixed);
	assert.ok(room >= 4000, "a full memory still leaves room for turns: " + room);
	assert.ok(fixed.length + room <= plugin.inlineFullTextBudget());
});

test("an answer that was stopped or cut off says so wherever it is read again", () => {
	const env = chat();
	const history = [
		{ role: "user", text: "Q1" }, { role: "assistant", text: "A1", stopped: true },
		{ role: "user", text: "Q2" }, { role: "assistant", text: "A2", truncated: true },
		{ role: "user", text: "Q3" }, { role: "assistant", text: "A3", incomplete: true },
		{ role: "user", text: "Q4" }, { role: "assistant", text: "A4" },
	];
	const batch = env.plugin.consolidationBatch(history, 0);
	const prompt = env.plugin.consolidationPrompt(env.map.emptyMemory(), null, null, batch);
	const transcript = env.plugin.transcriptFor(history, null);
	for (const text of [prompt, transcript]) {
		assert.match(text, /Assistant \(stopped by the user before the end\): A1/);
		assert.match(text, /Assistant \(cut off before the end\): A2/);
		assert.match(text, /Assistant \(cut off before the end\): A3/);
		assert.match(text, /Assistant: A4/);
	}
});

// ---------------------------------------------------------------- nothing typed is lost

test("stop: with something new in the message box, the stopped question stays in the chat with Retry", async () => {
	const env = chat(turns(1));
	const asked = heldBackend(env.plugin);
	env.plugin.startRequest(env.view, "A long question I do not want to type again");
	await settle();
	env.view.input.value = "my next thought";
	env.plugin._pending.get("/d").cancel();
	asked[0].answer({ text: "", error: "killed" });
	await settle();
	assert.equal(env.view.input.value, "my next thought");
	const users = [...env.view.logEl.querySelectorAll(".zs-user")];
	assert.equal(users.at(-1).dataset.text, "A long question I do not want to type again");
	assert.match(env.view.logEl.textContent, /Stopped before an answer/);
	env.view.logEl.querySelector(".zs-error-retry").click();
	await settle();
	assert.equal(asked.length, 2);
	assert.equal(asked[1].request.question.startsWith("A long question"), true);
});

test("a question that failed is asked again on the chat as it is by then", async () => {
	const env = chat(turns(1));
	const asked = heldBackend(env.plugin);
	env.plugin.startRequest(env.view, "Why?");
	await settle();
	asked[0].answer({ text: "", error: "overloaded" });
	await settle();
	env.files.set("/d/chat.json", JSON.stringify(turns(3)));
	env.view.logEl.querySelector(".zs-error-retry").click();
	await settle();
	assert.match(env.view.logEl.textContent, /Answer 2/);
	assert.equal(asked[1].request.history.length, 6);
});

test("an answer cut short by a failure is kept with its question", async () => {
	const env = chat(turns(1));
	const asked = heldBackend(env.plugin);
	env.plugin.startRequest(env.view, "Derive it");
	await settle();
	asked[0].answer({ text: "", error: "exited with code 1", partialText: "First, take the logarithm" });
	await settle();
	const saved = env.read("chat.json");
	assert.deepEqual(plain(saved.slice(2).map(m => [m.role, m.text, m.incomplete])), [["user", "Derive it", undefined], ["assistant", "First, take the logarithm", true]].map(r => r.map(v => v ?? null)));
	assert.equal(env.view.logEl.querySelectorAll(".zs-user").length, 2, "shown once");
	assert.match(env.view.logEl.textContent, /Incomplete response/);
	assert.match(env.view.logEl.textContent, /exited with code 1/);
	env.view.logEl.querySelector(".zs-error-retry").click();
	await settle();
	assert.deepEqual(plain(asked[1].request.history.map(m => m.text)), ["Question 0", "Answer 0"]);
	asked[1].answer({ text: "Whole answer.", sessionId: "s" });
	await settle();
	assert.deepEqual(env.read("chat.json").slice(2).map(m => m.text), ["Derive it", "Whole answer."], "Retry replaces it");
});

test("clarifications: writes keep what another one saved, and a damaged file is set aside", async () => {
	const env = chat();
	const { plugin, files } = env;
	const record = id => ({ id, ts: 1, question: id, passage: "p", answer: "a", backend: "claude", messageIndex: 0 });
	await Promise.all(["c1", "c2", "c3"].map(id => plugin.appendClarification("/d", record(id))));
	assert.deepEqual(env.read("clarifications.json").map(e => e.id), ["c1", "c2", "c3"]);
	await plugin.openClarifications(env.root);
	await plugin.appendClarification("/d", record("c4"));
	env.root.querySelector(".zs-clar-item").click();
	const doomed = env.root.querySelector(".zs-clar-prompt").textContent;
	env.root.querySelector(".zs-clar-delete").click();
	await settle();
	assert.deepEqual(env.read("clarifications.json").map(e => e.id), ["c1", "c2", "c3", "c4"].filter(id => id !== doomed));
	files.set("/d/clarifications.json", "[{ broken");
	await plugin.appendClarification("/d", record("c5"));
	assert.equal(files.get("/d/clarifications.json.damaged"), "[{ broken");
	assert.deepEqual(env.read("clarifications.json").map(e => e.id), ["c5"]);
});

test("clarifications: Show in the chat finds the question in the chat it was asked in", async () => {
	const env = chat(turns(3, 50));
	const { plugin, files } = env;
	env.plugin.renderMessages(env.view, env.read("chat.json"));
	files.set("/d/chat-old.json", JSON.stringify(turns(2)));
	const show = async (question, messageIndex) => {
		files.set("/d/clarifications.json", JSON.stringify([{ id: "c1", ts: 1, question, passage: "p", answer: "a", backend: "claude", messageIndex }]));
		await plugin.openClarifications(env.root);
		env.root.querySelector(".zs-clar-item").click();
		env.view.logEl.querySelectorAll("[data-scrolled]").forEach(n => delete n.dataset.scrolled);
		env.root.querySelector(".zs-clar-chat").click();
		await settle();
		return env.view.logEl.querySelector("[data-scrolled]")?.dataset.text;
	};
	assert.equal(await show("Question 51", 0), "Question 51", "its place moved");
	assert.equal(await show("Question 1", 2), "Question 1", "it is in a chat put away, which is opened");
	assert.equal(env.archives().length, 1, "and the one open before is put away");
	assert.equal(await show("Never asked", 0), undefined);
	assert.match(env.view.logEl.textContent, /no longer in/);
	assert.match(env.view.logEl.textContent, /Question 1/, "and the chat on screen stays");
	assert.deepEqual(env.errors, []);
});

test("images: too many or too large ones are refused before they are copied, and it says so", async () => {
	const env = chat();
	const { plugin, view, files } = env;
	const image = (size = 10) => ({ type: "image/png", size, name: "x.png" });
	await plugin.stageFiles(view, [image(), image(11 * 1024 * 1024), image()]);
	assert.equal(plugin.stagedPaths(view).length, 2);
	assert.match(view.logEl.textContent, /10 MB/);
	await plugin.stageFiles(view, Array.from({ length: 9 }, () => image()));
	assert.equal(plugin.stagedPaths(view).length, plugin.MAX_IMAGES);
	assert.equal([...files.keys()].filter(p => p.includes("/attachments/")).length, plugin.MAX_IMAGES, "no file without a place in the message");
	assert.match(view.logEl.textContent, /At most 6 images/);
});

test("notes: one whose drawings cannot be saved does not stay behind half made", async () => {
	const env = chat();
	const saved = [];
	let erased = 0;
	env.window.Zotero.Item = class {
		setNote(html) { this.html = html; }
		async saveTx() {
			if (saved.length) throw new Error("database is locked");
			saved.push(this.html);
			this.id = 5;
		}
		async eraseTx() { erased++; }
	};
	env.plugin.drawingToPNG = async () => { throw new Error("no canvas"); };
	await assert.rejects(env.plugin.saveAsNote(env.view.ctx, "Q", "```svg\n<svg viewBox='0 0 9 9'><path d='M0 0'/></svg>\n```"), /database is locked/);
	assert.equal(erased, 1);
});

test("a finished answer leaves the reader where they were, and is announced", async () => {
	for (const [scrollTop, kept] of [[120, true], [600, false]]) {
		const env = chat(turns(3));
		const asked = heldBackend(env.plugin);
		const { logEl } = env.view;
		// jsdom lays nothing out: a log of 1000px in a view of 400.
		Object.defineProperties(logEl, { scrollHeight: { value: 1000 }, clientHeight: { value: 400 } });
		env.plugin.scrollToEnd = log => { log.scrollTop = 600; };
		env.plugin.startRequest(env.view, "Why?");
		await settle();
		logEl.scrollTop = scrollTop;
		asked[0].answer({ text: "Because.", sessionId: "s" });
		await settle();
		assert.match(logEl.textContent, /Because\./);
		assert.equal(logEl.scrollTop, kept ? 120 : 600);
		assert.match(env.root.querySelector(".zs-announcer").textContent, /Claude.* has answered/);
	}
});
