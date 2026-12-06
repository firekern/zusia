// The user's Claude Code hooks and plugins stay out of Zusia's runs unless asked for,
// even when their settings and CLAUDE.md are loaded.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin } from "./load-plugin.mjs";

const PREFIX = "extensions.zusia.";
const base = { ctx: { dir: "/tmp/p" }, question: "Why?", history: [], session: null, files: { metadata: "# T\n", annotations: "" } };
const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];
// Values made inside jsdom have its prototypes, which strict deepEqual rejects.
const argsWith = prefs => [...loadPlugin({ prefs }).plugin.claudeArgs(base)];

// Mozilla's subprocess_win quoting, and the MSVCRT rules claude.exe parses its command
// line with: what a Windows run receives is what comes out of both.
const quoteWindows = arg => (/[\s"]/.test(arg)
	? "\"" + arg.replace(/(\\*)("|$)/g, (m, slashes, quote) => slashes + slashes + (quote ? "\\" + quote : "")) + "\""
	: arg);
function parseWindows(line) {
	let args = [];
	let current = "";
	let quoted = false;
	let started = false;
	for (let i = 0; i < line.length; i++) {
		let slashes = 0;
		while (line[i] === "\\") {
			slashes++;
			i++;
		}
		if (line[i] === "\"") {
			current += "\\".repeat(slashes >> 1);
			started = true;
			if (slashes % 2) {
				current += "\"";
			}
			else {
				quoted = !quoted;
			}
			continue;
		}
		current += "\\".repeat(slashes);
		if (i >= line.length) {
			break;
		}
		if (/\s/.test(line[i]) && !quoted) {
			if (started || current) {
				args.push(current);
			}
			current = "";
			started = false;
		}
		else {
			current += line[i];
		}
	}
	if (started || current) {
		args.push(current);
	}
	return args;
}

test("claude isolation: with user settings on, hooks and plugin folders are switched off by default", () => {
	const args = argsWith({ [PREFIX + "useClaudeUserSettings"]: true });
	assert.ok(!args.some(a => a.startsWith("--setting-sources")));
	assert.deepEqual(JSON.parse(valueAfter(args, "--settings")), { disableAllHooks: true, env: { CLAUDE_CODE_PLUGIN_DIRS: "" } });
});

test("claude isolation: the hooks switch lets the user's hooks and plugins run", () => {
	const args = argsWith({ [PREFIX + "useClaudeUserSettings"]: true, [PREFIX + "claudeUserHooks"]: true });
	assert.ok(!args.includes("--settings"));
});

test("claude isolation: with user settings off, no setting source is loaded and no override is needed", () => {
	for (const hooks of [false, true]) {
		const args = argsWith({ [PREFIX + "claudeUserHooks"]: hooks });
		assert.ok(args.includes("--setting-sources="));
		assert.ok(!args.includes("--settings"));
	}
});

test("claude isolation: the settings JSON reaches claude.exe on Windows as one unchanged argument", () => {
	const args = argsWith({ [PREFIX + "useClaudeUserSettings"]: true });
	const line = ["claude.exe", ...args].map(quoteWindows).join(" ");
	assert.deepEqual(parseWindows(line).slice(1), args);
	assert.ok(!args.includes(""), "Windows drops an empty argument (#1)");
});

test("claude isolation: the Windows model round-trips quotes and backslashes", () => {
	const tricky = ["a b", "say \"hi\"", "C:\\dir\\", "x\\\"y", "{\"k\":\"\"}"];
	assert.deepEqual(parseWindows(tricky.map(quoteWindows).join(" ")), tricky);
});

test("claude isolation: Settings shows a hooks switch, off by default, that sets its pref", () => {
	const env = loadPlugin();
	const container = env.document.createElement("div");
	env.document.body.appendChild(container);
	env.plugin.renderPrefsPane(env.document, container);
	const row = [...container.querySelectorAll('[data-backend="claude"] .zs-row')]
		.find(r => r.querySelector(".zs-row-label").textContent === "Run my Claude Code hooks and plugins");
	assert.ok(row, "the row is there");
	const toggle = row.querySelector(".zs-switch");
	assert.equal(toggle.getAttribute("aria-checked"), "false");
	toggle.click();
	assert.equal(env.prefs[PREFIX + "claudeUserHooks"], true);
});

test("background memory jobs keep the user's hooks off as the chat does", () => {
	const jobArgs = prefs => [...loadPlugin({ prefs }).plugin.backgroundArgs("claude")];
	assert.ok(jobArgs({}).includes("--setting-sources="));
	const loaded = jobArgs({ [PREFIX + "useClaudeUserSettings"]: true });
	assert.equal(JSON.parse(valueAfter(loaded, "--settings")).disableAllHooks, true);
	assert.ok(!jobArgs({ [PREFIX + "useClaudeUserSettings"]: true, [PREFIX + "claudeUserHooks"]: true }).includes("--settings"));
});
