// A chat tied to a project folder: Claude Code runs there, with the paper beside it.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin, openChat } from "./load-plugin.mjs";

const PROJECT = "/home/u/thesis";
const DIR = "/d";
const base = { ctx: { dir: DIR }, question: "Why?", history: [], session: null, files: { metadata: "# T\n", annotations: "" } };
const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];
const plain = value => JSON.parse(JSON.stringify(value));
const chat = env => JSON.parse(env.files.get(DIR + "/chat.json") || "[]");

function setUp(prefs = {}) {
	const env = loadPlugin({ prefs: { "extensions.zusia.onboarded": true, ...prefs } });
	env.files.set(PROJECT, "folder");
	env.files.set("/home/u/other", "folder");
	// The in-memory store has no folders to list, and the memory is not what is tested here.
	env.plugin.startMemoryEpoch = async () => {};
	return env;
}

test("claude: a project adds the paper's folder, skills and the project's settings", () => {
	const { plugin } = setUp();
	const args = plugin.claudeArgs({ ...base, project: PROJECT });
	assert.equal(valueAfter(args, "--add-dir"), DIR);
	assert.equal(valueAfter(args, "--tools"), "Read,Grep,Glob,Skill");
	assert.ok(args.includes("--setting-sources=project,local"));
	assert.ok(args.includes("--strict-mcp-config"), "the project's MCP servers stay off");
	assert.ok(!args.some(a => /Bash|Write|Edit/.test(a)), "still read-only");
});

// The project's settings are loaded for its CLAUDE.md and skills, not to run its commands, and
// no tool is approved up front: Claude reads only in its working folders, the project and the paper's.
test("claude: in a project no hook runs and no read is approved outside the two folders", () => {
	const { plugin } = setUp();
	const args = plugin.claudeArgs({ ...base, project: PROJECT });
	assert.deepEqual(JSON.parse(valueAfter(args, "--settings")), { disableAllHooks: true });
	assert.ok(!args.includes("--allowedTools"));
	const withUserSettings = setUp({ "extensions.zusia.useClaudeUserSettings": true }).plugin.claudeArgs({ ...base, project: PROJECT });
	assert.deepEqual(JSON.parse(valueAfter(withUserSettings, "--settings")), { disableAllHooks: true });
	assert.ok(!withUserSettings.includes("--allowedTools"));
});

test("claude: without a project nothing changes", () => {
	const { plugin } = setUp();
	const args = plugin.claudeArgs(base);
	assert.ok(!args.includes("--add-dir"));
	assert.equal(valueAfter(args, "--tools"), "Read,Grep,Glob");
	assert.equal(valueAfter(args, "--allowedTools"), "Read,Grep,Glob");
	assert.ok(!args.includes("--settings"));
	assert.ok(args.includes("--setting-sources="));
});

test("claude: with the user's settings on, a project leaves every source on", () => {
	const { plugin } = setUp({ "extensions.zusia.useClaudeUserSettings": true });
	assert.ok(!plugin.claudeArgs({ ...base, project: PROJECT }).some(a => a.startsWith("--setting-sources")));
});

test("the system prompt says where the paper is and that the project's instructions count", () => {
	const { plugin } = setUp();
	const prompt = plugin.systemPrompt({ project: PROJECT, dir: DIR });
	assert.ok(prompt.includes(PROJECT) && prompt.includes(DIR));
	assert.match(prompt, /CLAUDE\.md/);
	assert.doesNotMatch(prompt, /The document lives in your working directory/);
	assert.doesNotMatch(plugin.systemPrompt(), /CLAUDE\.md/);
	assert.notEqual(plugin.promptHash("claude", { project: PROJECT, dir: DIR }), plugin.promptHash("claude"),
		"a session started elsewhere is not resumed in the project");
});

test("claude runs in the project's folder and gets the project prompt", async () => {
	const { plugin, files } = setUp();
	plugin.findBinary = async () => "/bin/claude";
	let workdir;
	plugin.runProcess = async (command, args, dir) => {
		workdir = dir;
		return { stdout: "", stderr: "", exitCode: 0 };
	};
	await plugin.runClaude({ ...base, project: PROJECT, onProgress() {} });
	assert.equal(workdir, PROJECT);
	assert.equal(files.get(DIR + "/system.md"), plugin.systemPrompt({ project: PROJECT, dir: DIR }));
	await plugin.runClaude({ ...base, onProgress() {} });
	assert.equal(workdir, DIR);
});

test("claude: a project folder that is gone is reported, and nothing runs", async () => {
	const { plugin } = setUp();
	plugin.findBinary = async () => "/bin/claude";
	plugin.runProcess = async () => assert.fail("started without its folder");
	const result = await plugin.runClaude({ ...base, project: "/gone", onProgress() {} });
	assert.match(result.error, /\/gone/);
	assert.ok(!result.resumeFailed, "not retried as a new session");
});

test("switching project puts the chat away and brings back the one held there", async () => {
	const env = setUp();
	const { plugin, files } = env;
	const { view } = openChat(env);
	const say = text => plugin.saveHistory(DIR, [{ role: "user", text, ts: 1 }, { role: "assistant", text: "ok", ts: 2 }]);
	await say("no project");
	await plugin.saveSessions(DIR, { claude: { id: "s1", seen: 2 } });

	await plugin.switchProject(view, PROJECT);
	assert.equal(await plugin.loadProject(DIR), PROJECT);
	assert.deepEqual(chat(env), []);
	assert.deepEqual(plain(await plugin.loadSessions(DIR)), {}, "the old session is not resumed");
	await say("in the thesis");

	await plugin.switchProject(view, "");
	assert.equal(await plugin.loadProject(DIR), "");
	assert.equal(chat(env)[0].text, "no project");
	await plugin.switchProject(view, PROJECT);
	assert.equal(chat(env)[0].text, "in the thesis");
	assert.equal([...files.keys()].filter(f => /\/chat-.+\.json$/.test(f)).length, 1, "no chat is kept twice");
});

// A chat put away for another project comes back by choosing that project, not from the past
// chats: restored there, it would move into the project shown.
test("the past chats leave out the chats put away for other projects", async () => {
	const env = setUp();
	const { view } = openChat(env);
	env.window.IOUtils = { getChildren: async dir => [...env.files.keys()].filter(f => f.startsWith(dir + "/")) };
	const titles = async () => plain((await env.plugin.listArchives(DIR)).map(a => a.title));
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "no project", ts: 1 }]);
	await env.plugin.switchProject(view, PROJECT);
	assert.deepEqual(await titles(), []);
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "first thesis chat", ts: 2 }]);
	await env.plugin.archiveHistory(DIR, await env.plugin.loadHistory(DIR));
	assert.deepEqual(await titles(), ["first thesis chat"], "a chat archived with New chat is still listed");
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "in the thesis", ts: 3 }]);
	await env.plugin.switchProject(view, "");
	assert.deepEqual(await titles(), ["first thesis chat"]);
});

test("a chat removed or restored by hand meanwhile does not break the switch", async () => {
	const env = setUp();
	const { view } = openChat(env);
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "first", ts: 1 }]);
	await env.plugin.switchProject(view, PROJECT);
	for (const file of [...env.files.keys()].filter(f => /\/chat-.+\.json$/.test(f))) {
		env.files.delete(file);
	}
	await env.plugin.switchProject(view, "");
	assert.deepEqual(chat(env), []);
});

test("a damaged chat is kept, and the switch stops before anything changes", async () => {
	const env = setUp();
	const { view } = openChat(env);
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "first", ts: 1 }]);
	await env.plugin.switchProject(view, PROJECT);
	await env.plugin.saveHistory(DIR, [{ role: "user", text: "second", ts: 5 }]);
	const [file] = [...env.files.keys()].filter(f => /\/chat-.+\.json$/.test(f));
	env.files.set(file, "{broken");
	await assert.rejects(env.plugin.switchProject(view, ""));
	assert.equal(chat(env)[0].text, "second");
	assert.equal(await env.plugin.loadProject(DIR), PROJECT);
	assert.equal(env.files.get(file), "{broken");
});

test("no switch while an answer is being written", async () => {
	const env = setUp();
	const { view } = openChat(env);
	env.plugin._pending.set(DIR, {});
	await env.plugin.switchProject(view, PROJECT);
	assert.equal(await env.plugin.loadProject(DIR), "");
});

test("the button names the project, only for Claude Code, and its menu lists recent ones", async () => {
	const env = setUp();
	const { plugin } = env;
	const { root, view } = openChat(env);
	const button = root.querySelector(".zs-project-btn");
	plugin.updateControls(root);
	assert.equal(button.hidden, false);
	assert.equal(button.querySelector(".zs-label").textContent, "Project");
	await plugin.switchProject(view, PROJECT);
	assert.equal(button.querySelector(".zs-label").textContent, "thesis");
	assert.ok(button.title.includes(PROJECT));

	await plugin.switchProject(view, "/home/u/other");
	button.click();
	const labels = [...root.querySelectorAll(".zs-menu-label")].map(n => n.textContent);
	assert.deepEqual(labels, ["No project", "other", "thesis", "Choose a folder…"]);

	plugin.setPref("backend", "codex");
	plugin.updateControls(root);
	assert.equal(button.hidden, true);
});

test("recent projects are unique, newest first and limited", () => {
	const { plugin } = setUp();
	for (let i = 0; i < 12; i++) {
		plugin.rememberProject("/p" + i);
	}
	plugin.rememberProject("/p5");
	const recent = plain(plugin.recentProjects());
	assert.equal(recent[0], "/p5");
	assert.equal(recent.length, plugin.RECENT_PROJECTS);
	assert.equal(new Set(recent).size, recent.length);
});

test("a question carries the paper's project to Claude and not to the others", async () => {
	for (const [backend, expected] of [["claude", PROJECT], ["codex", ""]]) {
		const env = setUp();
		const { plugin } = env;
		await plugin.writeAtomic(DIR + "/project.json", JSON.stringify({ path: PROJECT }));
		plugin.exportContext = async () => ({ metadata: "", annotations: "", fullText: { status: "off" }, structure: null, focus: [] });
		plugin.withOpenAttachment = ctx => ctx;
		plugin.readerFor = () => null;
		let seen;
		plugin.runBackend = async (b, request) => { seen = request; return { text: "ok", sessionId: "s" }; };
		const result = await plugin.ask({ dir: DIR }, "Why?", { backend, progress() {}, steps: [], partial: "" });
		assert.equal(result.error, undefined);
		assert.equal(seen.project, expected);
	}
});
