import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { loadPlugin } from "./load-plugin.mjs";

const PREFIX = "extensions.zusia.";
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function pane(prefs = {}) {
	const env = loadPlugin({ prefs });
	const container = env.document.createElement("div");
	env.document.body.appendChild(container);
	env.plugin.renderPrefsPane(env.document, container);
	return { ...env, container };
}
const card = (container, title) => [...container.querySelectorAll(".zs-card")]
	.find(c => c.querySelector(".zs-card-title").textContent === title);
const change = (window, el, value) => {
	el.value = value;
	el.dispatchEvent(new window.Event("change"));
};

test("settings pane renders its cards", () => {
	const { container } = pane();
	assert.deepEqual([...container.querySelectorAll(".zs-card-title")].map(h => h.textContent),
		["Assistants", "Chat", "Appearance", "Behaviour", "Troubleshooting"]);
	assert.equal(container.querySelectorAll(".zs-agent").length, 7);
});

test("agy card: a failed sign-in check shows one Sign-in row however often the status is checked, and none once it passes", async () => {
	const env = loadPlugin();
	const { plugin, document, window } = env;
	plugin.probeBinary = async key => (key === "agy" ? "/bin/agy" : null);
	plugin.loadLiveModels = async () => {};
	plugin._agyModelsError = "Antigravity is not signed in.";
	const container = document.body.appendChild(document.createElement("div"));
	plugin.renderPrefsPane(document, container);
	const agy = container.querySelector('[data-backend="agy"]');
	const settle = () => new Promise(resolve => setTimeout(resolve, 0));
	const signIns = () => [...agy.querySelectorAll(".zs-row-label")].filter(l => l.textContent === "Sign-in").length;
	await settle();
	const path = [...agy.querySelectorAll(".zs-row")].find(r => r.querySelector(".zs-row-label").textContent === "Command path").querySelector("input");
	for (let k = 0; k < 3; k++) {
		change(window, path, "");
		await settle();
	}
	assert.equal(signIns(), 1);
	plugin._agyModelsError = null;
	change(window, path, "");
	await settle();
	assert.equal(signIns(), 0);
});

test("background image: a file that cannot be used is said in the row, without a blocking dialog", async () => {
	const { plugin, container, window } = pane();
	let alerted = false;
	window.alert = () => { alerted = true; };
	plugin.pickBackground = async () => { throw new Error("Choose a PNG, JPEG, GIF, WebP or AVIF image."); };
	const row = [...card(container, "Appearance").querySelectorAll(".zs-row")].find(r => r.querySelector(".zs-row-label").textContent === "Background image");
	[...row.querySelectorAll("button")].find(b => b.textContent === "Choose image…").click();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(alerted, false);
	const status = row.querySelector('[role="status"]');
	assert.equal(status.textContent, "Choose a PNG, JPEG, GIF, WebP or AVIF image.");
	assert.equal(status.hidden, false);
});

test("Answer with lists the CLIs, then the ACP agents, then the APIs, also after an Add", () => {
	const { container, window } = pane();
	const assistants = card(container, "Assistants");
	const answerWith = () => [...assistants.querySelector(".zs-select").options].map(o => o.value);
	assert.deepEqual(answerWith(), ["claude", "codex", "agy", "acp:commandcode", "ollama", "unsloth", "openai"]);
	const form = assistants.querySelector(".zs-acp-add");
	const [name, command] = form.querySelectorAll("input");
	change(window, name, "OpenCode");
	change(window, command, "opencode");
	form.querySelector(".zs-acp-add-button").click();
	assert.deepEqual(answerWith(), ["claude", "codex", "agy", "acp:commandcode", "acp:opencode", "ollama", "unsloth", "openai"]);
	assert.deepEqual([...assistants.querySelectorAll(".zs-agent")].map(a => a.dataset.backend), answerWith(),
		"in the order of the cards below it");
});

test("assistant, default model and effort are saved per backend", () => {
	const { container, prefs, window } = pane();
	const assistants = card(container, "Assistants");
	change(window, assistants.querySelector(".zs-select"), "agy");
	assert.equal(prefs[PREFIX + "backend"], "agy");
	assert.equal(assistants.querySelector('[data-backend="agy"] .zs-badge').hidden, false);
	assert.equal(assistants.querySelector('[data-backend="claude"] .zs-badge').hidden, true);

	const claude = assistants.querySelector('[data-backend="claude"]');
	const [model, effort] = claude.querySelectorAll(".zs-select");
	change(window, model, "opus");
	change(window, effort, "max");
	assert.equal(prefs[PREFIX + "claude.model"], "opus");
	assert.equal(prefs[PREFIX + "claude.effort"], "max");
	assert.deepEqual([...effort.options].map(o => o.value), ["", "low", "medium", "high", "xhigh", "max"]);
});

test("an ACP agent can be added and removed from Settings", () => {
	const { container, prefs, window } = pane();
	const assistants = card(container, "Assistants");
	const form = assistants.querySelector(".zs-acp-add");
	assert.ok(form, "the add form is shown");
	const [name, command] = form.querySelectorAll("input");
	change(window, name, "OpenCode");
	change(window, command, "opencode");
	change(window, form.querySelector("textarea"), "acp\n--print-logs");
	form.querySelector(".zs-acp-add-button").click();

	assert.deepEqual(JSON.parse(prefs[PREFIX + "acpAgents"]).map(a => a.id), ["commandcode", "opencode"],
		"the shipped agent stays first, the added one follows");
	assert.deepEqual(JSON.parse(prefs[PREFIX + "acpAgents"])[1],
		{ id: "opencode", name: "OpenCode", command: "opencode", args: ["acp", "--print-logs"] });
	let agent = assistants.querySelector('.zs-acp-list .zs-agent[data-backend="acp:opencode"]');
	assert.ok(agent, "the agent is listed");
	assert.match(agent.textContent, /OpenCode/);
	assert.ok([...assistants.querySelector(".zs-select").options].some(o => o.value === "acp:opencode"),
		"the assistant picker offers it");
	assert.equal(name.value, "", "the form is cleared");

	agent.querySelector(".zs-acp-remove").click();
	agent = assistants.querySelector('.zs-acp-list .zs-agent[data-backend="acp:opencode"]');
	assert.equal(agent, null);
	assert.deepEqual(JSON.parse(prefs[PREFIX + "acpAgents"]).map(a => a.id), ["commandcode"]);
	assert.ok(![...assistants.querySelector(".zs-select").options].some(o => o.value === "acp:opencode"),
		"the picker drops it");
});

test("extra Codex models appear in its model list", () => {
	const { container, window, plugin } = pane();
	const codex = card(container, "Assistants").querySelector('[data-backend="codex"]');
	change(window, codex.querySelector('input[type="text"]'), "gpt-5.5, gpt-5.5-mini");
	assert.deepEqual([...codex.querySelector(".zs-select").options].map(o => o.value), ["", "gpt-5.5", "gpt-5.5-mini"]);
	assert.deepEqual([...plugin.getModels("codex").map(m => m.id)], ["", "gpt-5.5", "gpt-5.5-mini"]);
});

test("Claude user-settings switch toggles the pref", () => {
	const { container, prefs } = pane();
	const toggle = card(container, "Assistants").querySelector('[data-backend="claude"] .zs-switch');
	toggle.click();
	assert.equal(prefs[PREFIX + "useClaudeUserSettings"], true);
	assert.equal(toggle.getAttribute("aria-checked"), "true");
});

const rowControl = (cardEl, label) => [...cardEl.querySelectorAll(".zs-row")]
	.find(r => r.querySelector(".zs-row-label").textContent === label);
const choose = (cardEl, label, option) => [...rowControl(cardEl, label).querySelectorAll(".zs-segmented button")]
	.find(b => b.textContent === option).click();

test("accent, style, message style, text size, corners, spacing and font are saved", () => {
	const { container, prefs } = pane();
	const appearance = card(container, "Appearance");
	appearance.querySelector('.zs-swatch[aria-label="Violet"]').click();
	choose(appearance, "Style", "Flat");
	choose(appearance, "Your messages", "Tinted");
	choose(appearance, "Text size", "Large");
	choose(appearance, "Corners", "Square");
	choose(appearance, "Spacing", "Compact");
	choose(appearance, "Font", "Serif");
	assert.deepEqual(JSON.parse(prefs[PREFIX + "appearance"]), {
		accent: "#6d4fd6", style: "flat", bubble: "accent", size: "large", corners: "square", density: "compact", font: "serif",
		background: "", imageVisibility: 55, imageBlur: 0, glassOpacity: 55, glassBlur: 18, glow: true, glowStrength: 60,
		mascot: "cat", pattern: "none", labels: "icons", layout: "standard",
	});
	assert.equal(appearance.querySelector('.zs-swatch[aria-label="Violet"]').getAttribute("aria-checked"), "true");
	assert.equal(appearance.querySelector('.zs-swatch[aria-label="Zotero"]').getAttribute("aria-checked"), "false");
	appearance.querySelector('.zs-swatch[aria-label="Zotero"]').click();
	assert.equal(JSON.parse(prefs[PREFIX + "appearance"]).accent, "");
});

test("glass sliders and glow apply to the preview; glass rows hide for flat, image rows without an image", () => {
	const { container, prefs, window } = pane();
	const appearance = card(container, "Appearance");
	const root = container.querySelector(".zs-prefs");
	const slide = (label, value) => {
		const input = rowControl(appearance, label).querySelector('input[type="range"]');
		input.value = String(value);
		input.dispatchEvent(new window.Event("input"));
	};
	assert.equal(root.dataset.corners, "round", "glass defaults to round corners");
	slide("Glass opacity", 80);
	slide("Glass blur", 30);
	assert.equal(root.style.getPropertyValue("--zs-glass-pct"), "80%");
	assert.equal(root.style.getPropertyValue("--zs-blur"), "30px");
	assert.equal(rowControl(appearance, "Glass opacity").querySelector(".zs-range-value").textContent, "80%");
	rowControl(appearance, "Background glow").querySelector(".zs-switch").click();
	assert.equal(root.style.getPropertyValue("--zs-glow-strength"), "0%");
	assert.equal(rowControl(appearance, "Glow intensity").hidden, true);
	assert.equal(rowControl(appearance, "Image visibility").hidden, true);
	choose(appearance, "Style", "Flat");
	assert.equal(rowControl(appearance, "Glass opacity").hidden, true);
	assert.equal(root.dataset.corners, "rounded", "flat defaults to rounded corners");
	assert.equal(JSON.parse(prefs[PREFIX + "appearance"]).glassOpacity, 80);
});

test("a saved background image is applied with its veil and blur; bad values fall back", () => {
	const { plugin, document } = loadPlugin({ prefs: {
		[PREFIX + "appearance"]: JSON.stringify({ background: "background-1700000000000.png", imageVisibility: 70, imageBlur: 6, glassOpacity: 500, font: "comic" }),
	} });
	const root = document.createElement("div");
	root.innerHTML = '<div class="zs-backdrop"><div class="zs-backdrop-image"></div></div>';
	const image = root.querySelector(".zs-backdrop-image");
	plugin.applyAppearance(root);
	assert.equal(root.dataset.bg, "image");
	assert.match(image.style.backgroundImage, /background-1700000000000\.png/);
	assert.equal(root.style.getPropertyValue("--zs-bg-veil"), "30%");
	assert.equal(root.style.getPropertyValue("--zs-bg-blur"), "6px");
	assert.equal(root.style.getPropertyValue("--zs-glass-pct"), "95%");
	// Glow fades as the image is turned up: 60% intensity → 30%, times 1 − 0.7.
	assert.equal(root.style.getPropertyValue("--zs-glow-strength"), "9%");
	assert.equal(root.dataset.font, "zotero");
	plugin.applyAppearance(root, { ...plugin.getAppearance(), background: "" });
	assert.equal(root.dataset.bg, undefined);
	assert.equal(image.style.backgroundImage, "");
	assert.equal(plugin.getAppearance.call(Object.assign(Object.create(plugin), { getJSONPref: () => ({ background: "../../etc/passwd" }) })).background, "");
});

test("quick prompts can be added, edited, reordered and removed", () => {
	const { container, prefs, window } = pane();
	const chat = card(container, "Chat");
	const saved = () => JSON.parse(prefs[PREFIX + "prompts"]);
	[...chat.querySelectorAll("button")].find(b => b.textContent === "Add prompt").click();
	let rows = chat.querySelectorAll(".zs-prompt-row");
	assert.equal(rows.length, 5);
	const last = rows[4];
	last.querySelector("input").value = "Datasets";
	last.querySelector("input").dispatchEvent(new window.Event("input"));
	last.querySelector("textarea").value = "Which datasets are used?";
	last.querySelector("textarea").dispatchEvent(new window.Event("input"));
	assert.deepEqual(saved()[4], { label: "Datasets", prompt: "Which datasets are used?" });
	last.querySelector('[title="Move up"]').click();
	assert.equal(saved()[3].label, "Datasets");
	chat.querySelectorAll(".zs-prompt-row")[0].querySelector('[title="Remove"]').click();
	assert.deepEqual(saved().map(p => p.label), ["Key points", "Methodology", "Datasets", "Limitations"]);
});

test("explain-better request is editable and restorable", () => {
	const { container, prefs, plugin, window } = pane();
	const chat = card(container, "Chat");
	const text = [...chat.querySelectorAll("textarea")].pop();
	text.value = "Explain like I'm new to this.";
	text.dispatchEvent(new window.Event("input"));
	assert.equal(plugin.getExplainPrompt(), "Explain like I'm new to this.");
	[...chat.querySelectorAll("button")].find(b => b.textContent === "Restore default").click();
	assert.equal(prefs[PREFIX + "explainPrompt"], "");
	assert.equal(plugin.getExplainPrompt(), plugin.DEFAULT_EXPLAIN_PROMPT);
});

test("chat settings choose which mode buttons the message box shows", () => {
	const { container, prefs } = pane();
	const chat = card(container, "Chat");
	const drawingRow = rowControl(chat, "“Drawing” button");
	assert.equal(drawingRow.querySelector(".zs-switch").getAttribute("aria-checked"), "true");
	drawingRow.querySelector(".zs-switch").click();
	assert.deepEqual(JSON.parse(prefs[PREFIX + "modeButtons"]), { drawing: false, latex: true });
});

test("answer language: saved from Chat settings and used in every prompt", () => {
	const { container, prefs, window, plugin } = pane();
	const chat = card(container, "Chat");
	const select = rowControl(chat, "Answer language").querySelector("select");
	assert.equal(select.value, "");
	assert.match(plugin.systemPrompt(), /Reply in the language of the user's own words in their latest message, not the language of a quoted passage/);
	change(window, select, "Italiano");
	assert.equal(prefs[PREFIX + "language"], "Italiano");
	assert.match(plugin.systemPrompt(), /Reply in Italiano, even when the question, a quoted passage or the paper is in another language/);
	assert.match(plugin.formattingReminder(), /Reply in Italiano unless this message asks for another language\.\)$/);
	assert.match(plugin.buildAntigravityPrompt({ files: { metadata: "# T\n", annotations: "" }, question: "Why?", history: [], session: null }), /Reply in Italiano, even when/);
	prefs[PREFIX + "language"] = "Klingon";
	assert.equal(plugin.getLanguage(), "", "unknown values fall back to the question's language");
});

test("tiles: a visual radio group of icon cards", () => {
	const { plugin, document } = pane();
	let picked = null;
	const tiles = plugin.tiles(document, [
		{ value: "cat", icon: "mascot-cat", label: "Cat" },
		{ value: "owl", icon: "mascot-owl", label: "Owl" },
	], "cat", v => (picked = v));
	assert.equal(tiles.getAttribute("role"), "radiogroup");
	const [cat, owl] = tiles.querySelectorAll(".zs-tile");
	assert.equal(cat.getAttribute("aria-checked"), "true");
	assert.equal(owl.title, "Owl");
	assert.ok(owl.querySelector(".zs-i[data-icon='mascot-owl']"));
	owl.click();
	assert.equal(picked, "owl");
	assert.equal(owl.getAttribute("aria-checked"), "true");
	assert.equal(cat.getAttribute("aria-checked"), "false");
});

test("appearance: buddy, pattern and labels are chosen visually and saved", () => {
	const { container, prefs } = pane();
	const appearance = card(container, "Appearance");
	const tile = (label, title) => [...rowControl(appearance, label).querySelectorAll(".zs-tile")].find(t => t.title === title);
	tile("Buddy", "Owl").click();
	tile("Pattern", "Maths").click();
	choose(appearance, "Button labels", "Icons + text");
	const saved = JSON.parse(prefs[PREFIX + "appearance"]);
	assert.equal(saved.mascot, "owl");
	assert.equal(saved.pattern, "math");
	assert.equal(saved.labels, "text");
});

test("behaviour: defaults, validation and the instructions sent to the assistant", () => {
	const { plugin, prefs } = pane();
	assert.deepEqual({ ...plugin.getBehaviour() }, {
		length: "balanced", level: "student", tone: "neutral", custom: "",
		sendKey: "enter", autoScroll: true, showSteps: true, showQuick: true,
	});
	prefs[PREFIX + "behaviour"] = JSON.stringify({ length: "short", level: "expert", tone: "friendly", custom: "Use SI units.", sendKey: "mod-enter", autoScroll: false, level2: 1, tone2: "x" });
	const b = plugin.getBehaviour();
	assert.equal(b.length, "short");
	assert.equal(b.sendKey, "mod-enter");
	assert.equal(b.autoScroll, false);
	const text = plugin.behaviourInstructions();
	assert.match(text, /Keep it short/);
	assert.match(text, /expertise/);
	assert.match(text, /warm and encouraging/);
	assert.match(text, /<style_notes>\nUse SI units\.\n<\/style_notes>/);
	assert.match(text, /user's own words, so they win over the presets/);
	assert.match(plugin.systemPrompt(), /Keep it short/);
	assert.match(plugin.buildAntigravityPrompt({ files: { metadata: "# T\n", annotations: "" }, question: "Q", history: [], session: null }), /Use SI units/);
	prefs[PREFIX + "behaviour"] = JSON.stringify({ length: "epic", custom: "x".repeat(5000) });
	assert.equal(plugin.getBehaviour().length, "balanced");
	assert.equal(plugin.getBehaviour().custom.length, 4000);
});

test("behaviour card: tiles, switches and the system prompt are saved", () => {
	const { container, prefs, window, plugin } = pane();
	const behaviour = card(container, "Behaviour");
	assert.ok(behaviour, "Behaviour card exists");
	const tile = (label, title) => [...rowControl(behaviour, label).querySelectorAll(".zs-tile")].find(t => t.title === title);
	tile("Answer length", "Detailed").click();
	tile("Level", "Beginner").click();
	tile("Tone", "Formal").click();
	choose(behaviour, "Send with", "⌘/Ctrl + Enter");
	rowControl(behaviour, "Follow the answer").querySelector(".zs-switch").click();
	rowControl(behaviour, "Thinking steps").querySelector(".zs-switch").click();
	rowControl(behaviour, "Quick prompts").querySelector(".zs-switch").click();
	const custom = rowControl(behaviour, "System prompt").querySelector("textarea");
	assert.equal(custom.value, plugin.PERSONAS.colleague.text, "shows the default voice it replaces");
	assert.equal(custom.rows, 6);
	assert.equal(custom.maxLength, 4000);
	assert.doesNotMatch(behaviour.textContent, /Added to every question/);
	custom.value = "Always cite the page.";
	custom.dispatchEvent(new window.Event("input"));
	assert.deepEqual(JSON.parse(prefs[PREFIX + "behaviour"]), {
		length: "detailed", level: "beginner", tone: "formal", custom: "Always cite the page.",
		sendKey: "mod-enter", autoScroll: false, showSteps: false, showQuick: false,
	});
	custom.value = plugin.PERSONAS.colleague.text;
	custom.dispatchEvent(new window.Event("input"));
	assert.equal(JSON.parse(prefs[PREFIX + "behaviour"]).custom, "", "the default voice is stored as empty, so it can improve later");
	custom.value = "";
	custom.dispatchEvent(new window.Event("input"));
	assert.equal(JSON.parse(prefs[PREFIX + "behaviour"]).custom, "");
	custom.dispatchEvent(new window.Event("blur"));
	assert.equal(custom.value, plugin.PERSONAS.colleague.text, "an emptied box shows the default voice it sends");
	assert.match(rowControl(behaviour, "System prompt").closest(".zs-row").textContent, /replaces the default voice/);
});

test("settings can start the setup wizard again", () => {
	const { container, prefs } = pane({ [PREFIX + "onboarded"]: true });
	const button = [...container.querySelectorAll("button")].find(b => b.textContent === "Run setup again");
	assert.ok(button);
	button.click();
	assert.equal(prefs[PREFIX + "onboarded"], false);
});

test("clarifications file: records are appended to clarifications.json in the paper folder", async () => {
	const { plugin, window } = pane();
	const files = {};
	window.Zotero.File = {
		getContentsAsync: async path => files[path],
		putContentsAsync: async (path, text) => { files[path] = text; },
	};
	window.OS = { Path: { join: (...p) => p.join("/") }, File: {
		exists: async path => path in files,
		move: async (from, to) => { files[to] = files[from]; delete files[from]; },
	} };
	assert.deepEqual([...await plugin.loadClarifications("/d")], []);
	await plugin.appendClarification("/d", { id: "a", passage: "one" });
	await plugin.appendClarification("/d", { id: "b", passage: "two" });
	assert.deepEqual(JSON.parse(files["/d/clarifications.json"]).map(r => r.id), ["a", "b"]);
	files["/d/clarifications.json"] = "{broken";
	assert.deepEqual([...await plugin.loadClarifications("/d")], [], "a damaged file does not break the panel");
});

const registryEntries = [
	{ id: "gemini", name: "Gemini CLI", repository: "https://github.com/google-gemini/gemini-cli", license: "Apache-2.0",
		distribution: { npx: { package: "@google/gemini-cli@0.68.0", args: ["--acp"] } } },
	{ id: "opencode", name: "OpenCode", license: "MIT",
		distribution: { binary: { "linux-x86_64": { archive: "https://example.org/opencode.tar.gz", cmd: "./opencode", args: ["acp"], sha256: "ab12" } } } },
	{ id: "auggie", name: "Auggie", distribution: { npx: { package: "@augmentcode/auggie@0.37.0", env: { AUGMENT_DISABLE_AUTO_UPDATE: "1" } } } },
];
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
// Settings on Linux with the registry answering `answer`; the form and the registry controls.
async function browseRegistry(answer) {
	const env = pane();
	env.window.Zotero.isWin = false;
	env.window.Zotero.isMac = false;
	env.window.Zotero.HTTP.request = answer;
	const assistants = card(env.container, "Assistants");
	const form = assistants.querySelector(".zs-acp-add");
	const browse = form.querySelector(".zs-acp-browse");
	browse.click();
	assert.equal(browse.disabled, true, "one fetch at a time");
	await tick();
	const [name, command] = form.querySelectorAll("input");
	return { ...env, form, browse, name, command, args: form.querySelector("textarea"),
		note: form.querySelector(".zs-acp-registry-note"), detail: form.querySelector(".zs-acp-registry-detail"),
		picker: form.querySelector(".zs-acp-registry-choice .zs-select"), use: form.querySelector(".zs-acp-use") };
}

test("the ACP registry picker preselects nothing, and its button waits for a choice", async () => {
	const r = await browseRegistry(async () => ({ response: { agents: registryEntries } }));
	assert.deepEqual([...r.picker.options].map(o => o.textContent), ["Choose an agent…", "Gemini CLI  (npm)", "OpenCode  (binary)"]);
	assert.equal(r.picker.selectedIndex, 0);
	assert.equal(r.picker.options[0].disabled, true);
	assert.equal(r.use.disabled, true);
	assert.match(r.note.textContent, /1 of the registry's 3 agents are left out/);
	assert.equal(r.browse.disabled, false);
	change(r.window, r.picker, "0");
	assert.equal(r.use.disabled, false);
});

test("an npx entry fills the form and says what Add agent will download and run", async () => {
	const r = await browseRegistry(async () => ({ response: { agents: registryEntries } }));
	change(r.window, r.picker, "0");
	r.use.click();
	assert.equal(r.name.value, "Gemini CLI");
	assert.equal(r.command.value, "npx");
	assert.equal(r.args.value, "@google/gemini-cli@0.68.0\n--acp");
	assert.equal(r.detail.hidden, false);
	assert.deepEqual([...r.detail.children].map(line => line.textContent), [
		"@google/gemini-cli@0.68.0 comes from npm. Add agent downloads it and starts it now, with your account's permissions.",
		"Repository: https://github.com/google-gemini/gemini-cli · License: Apache-2.0",
	]);
	r.form.querySelector(".zs-acp-add-button").click();
	assert.deepEqual(JSON.parse(r.prefs[PREFIX + "acpAgents"]).pop(),
		{ id: "gemini-cli", name: "Gemini CLI", command: "npx", args: ["@google/gemini-cli@0.68.0", "--acp"] });
	assert.equal(r.detail.hidden, true, "the disclosure goes with the agent it described");
});

test("a binary entry leaves the command to the reader and names the archive and its checksum", async () => {
	const r = await browseRegistry(async () => ({ response: { agents: registryEntries } }));
	change(r.window, r.command, "/opt/opencode/opencode");
	change(r.window, r.picker, "1");
	r.use.click();
	assert.equal(r.name.value, "OpenCode");
	assert.equal(r.command.value, "/opt/opencode/opencode", "what the reader typed stays");
	assert.equal(r.args.value, "acp");
	assert.deepEqual([...r.detail.children].map(line => line.textContent), [
		"Download https://example.org/opencode.tar.gz",
		"SHA-256 ab12",
		"Then set Command to the full path of ./opencode once you have extracted it.",
		"License: MIT",
	]);
});

test("a registry that cannot be read says why, and Browse can be clicked again", async () => {
	for (const [answer, why] of [
		[async () => { throw new Error("HTTP request has timed out"); }, /Could not read the ACP registry: HTTP request has timed out/],
		[async () => ({ response: null }), /did not answer with a list of agents/],
		[async () => ({ response: { version: "1" } }), /did not answer with a list of agents/],
	]) {
		const r = await browseRegistry(answer);
		assert.match(r.note.textContent, why);
		assert.equal(r.browse.disabled, false);
		assert.equal(r.browse.textContent, "Browse the ACP registry");
		assert.equal(r.picker, null);
	}
});

test("browsing again clears the last choice and its disclosure", async () => {
	let answer = { response: { agents: registryEntries } };
	const r = await browseRegistry(async () => answer);
	change(r.window, r.picker, "0");
	r.use.click();
	answer = { response: null };
	r.browse.click();
	await tick();
	assert.equal(r.form.querySelector(".zs-acp-registry-choice .zs-select"), null);
	assert.equal(r.detail.hidden, true);
	assert.equal(r.detail.textContent, "");
});

test("an ACP agent can be asked to sign in from Settings", async () => {
	const { container, window, plugin } = pane();
	const assistants = card(container, "Assistants");
	const form = assistants.querySelector(".zs-acp-add");
	const [name, command] = form.querySelectorAll("input");
	change(window, name, "OpenCode");
	change(window, command, "opencode");
	form.querySelector(".zs-acp-add-button").click();
	const agent = assistants.querySelector('.zs-acp-list .zs-agent[data-backend="acp:opencode"]');
	assert.ok(agent.querySelector(".zs-acp-signin"), "the agent offers a sign-in action");

	let asked = null;
	plugin.acpAuthenticate = async (backend) => {
		asked = backend;
		return { methods: [{ id: "oauth", name: "Google" }, { id: "key", name: "API key" }] };
	};
	agent.querySelector(".zs-acp-signin").click();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(asked, "acp:opencode");
	const note = agent.querySelector(".zs-acp-signin-wrap .zs-row-hint");
	assert.equal(note.textContent, "Sign-in step sent to OpenCode.", "no word of methods the card cannot pick");
	assert.equal(note.getAttribute("role"), "status", "a screen reader hears how it went");
});

test("Settings' stylesheet styles only classes the modules set", () => {
	// A rule for a control that moved to another branch, or was never built, is dead weight.
	const modules = readdirSync(new URL("../src/content/modules/", import.meta.url))
		.map(name => source("src/content/modules/" + name)).join("\n");
	const styled = new Set([...source("src/content/styles/prefs.css").matchAll(/\.(zs-[\w-]+)/g)].map(m => m[1]));
	assert.deepEqual([...styled].filter(name => !new RegExp("[\"' ]" + name + "[\"' ]").test(modules)), []);
});

test("a stylesheet reads the chat's red only inside the error card that declares it", () => {
	// Elsewhere --zs-red is unset, so its fallback would paint a red the chat never shows.
	for (const name of readdirSync(new URL("../src/content/styles/", import.meta.url))) {
		for (const [, selector, body] of source("src/content/styles/" + name).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
			if (body.includes("var(--zs-red")) {
				assert.match(selector, /\.zs-error\b/, name + ": " + selector.trim());
			}
		}
	}
});

test("an agent's error is cut at three lines in the menu and on its card, wrapping anywhere", () => {
	// A stack trace or a long path has no spaces to break at, and would push the menu wide.
	const rule = (file, selector) => source("src/content/styles/" + file).match(new RegExp("\\n" + selector.replace(".", "\\.") + " \\{([^}]*)\\}"))[1];
	for (const [file, selector] of [["composer.css", ".zs-menu-note"], ["prefs.css", ".zs-acp-model-error"]]) {
		const body = rule(file, selector);
		for (const declaration of ["display: -webkit-box", "-webkit-box-orient: vertical", "-webkit-line-clamp: 3", "overflow: hidden", "overflow-wrap: anywhere"]) {
			assert.ok(body.includes(declaration + ";"), selector + " has " + declaration);
		}
	}
});
