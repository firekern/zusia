import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPlugin, openChat, render } from "./load-plugin.mjs";

const PREFIX = "extensions.zusia.";

function chat(prefs = {}) {
	const env = loadPlugin({ prefs: { [PREFIX + "onboarded"]: true, ...prefs } });
	return { ...env, ...openChat(env, { ctx: { dir: "/tmp/x" } }) };
}
// The browser turns Enter and Space on a <button> or a link into a click, and jsdom does
// not: what these tests send is what an element of another kind has to answer to itself.
function press(env, node, key, init = {}) {
	const event = new env.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
	node.dispatchEvent(event);
	return event;
}

test("a link in an answer is a real link, for the keyboard too, and opens in the browser", () => {
	const env = loadPlugin();
	const opened = [];
	env.window.Zotero.launchURL = url => opened.push(url);
	const link = render(env, "See [the *docs*](https://example.org/a?b=1).").querySelector(".zs-link");
	// Gecko reaches an <a href> with Tab and clicks it on Enter; a <span role="link"> gets neither.
	assert.equal(link.localName, "a");
	assert.equal(link.getAttribute("href"), "https://example.org/a?b=1");
	assert.equal(link.tabIndex, 0);
	assert.ok(link.querySelector("em"));
	const click = new env.window.MouseEvent("click", { bubbles: true, cancelable: true });
	link.dispatchEvent(click);
	assert.deepEqual(opened, ["https://example.org/a?b=1"]);
	assert.equal(click.defaultPrevented, true, "the page must not load over Zotero's own window");
});

const THEOREM = [
	{ role: "user", text: "Define it" },
	{ role: "assistant", text: "\\begin{theorem}[Key]\\label{thm:key}\nImportant.\n\\end{theorem}\n\n$$ y = x \\label{eq:id} $$", backend: "claude" },
	{ role: "user", text: "Use it" },
	{ role: "assistant", text: "Apply \\ref{thm:key}, then \\eqref{eq:id}, not \\ref{thm:none}.", backend: "claude" },
];

test("a reference is followed with Enter: the keyboard goes to what it names, and Back returns it", () => {
	const env = chat();
	const { plugin, document, root, view } = env;
	plugin.renderMessages(view, THEOREM);
	const scrolls = [];
	view.logEl.scrollTo = opts => scrolls.push(opts.top);
	const [theorem, equation, missing] = root.querySelectorAll(".zs-ref");
	const back = root.querySelector(".zs-back");

	theorem.focus();
	assert.equal(press(env, theorem, "a").defaultPrevented, false);
	assert.equal(scrolls.length, 0, "only Enter follows a link");
	assert.equal(press(env, theorem, "Enter").defaultPrevented, true);
	assert.equal(scrolls.length, 1, "scrolled to the theorem, once");
	// Left on the reference, the next Tab would scroll the conversation back to it.
	assert.equal(document.activeElement, root.querySelector(".zs-env"));
	assert.equal(document.activeElement.tabIndex, -1, "reached by the reference, not a stop of its own");

	equation.focus();
	press(env, equation, "Enter");
	assert.equal(document.activeElement, root.querySelector(".zs-math-block"));
	press(env, document.activeElement, "ArrowLeft", { altKey: true });
	assert.equal(document.activeElement, equation);
	back.focus();
	back.click();
	assert.equal(document.activeElement, theorem);
	assert.equal(back.hidden, true);

	missing.focus();
	press(env, missing, "Enter");
	assert.equal(back.hidden, true, "a reference to nothing goes nowhere");
	assert.equal(document.activeElement, missing);
});

test("Back keeps the keyboard in the chat when the reference it came from is gone", () => {
	const env = chat();
	const { plugin, document, root, view } = env;
	plugin.renderMessages(view, THEOREM);
	plugin.setBusy(view, false);
	view.logEl.scrollTo = () => {};
	const ref = root.querySelector(".zs-ref");
	const back = root.querySelector(".zs-back");
	ref.click();
	// An answer being written is rendered again as it grows, its references with it.
	ref.remove();
	back.focus();
	back.click();
	assert.equal(back.hidden, true);
	assert.equal(document.activeElement, view.input, "a hidden button cannot hold the focus");
});

test("announce speaks through one hidden live region, which outlives the messages and takes no room", () => {
	const env = chat();
	const { plugin, root, view, document } = env;
	const regions = root.querySelectorAll(".zs-announcer");
	assert.equal(regions.length, 1);
	const [region] = regions;
	assert.equal(region.getAttribute("role"), "status");
	assert.equal(region.getAttribute("aria-live"), "polite");
	assert.equal(region.closest(".zs-log"), null);
	plugin.announce(root, "Claude is answering");
	plugin.renderMessages(view, THEOREM);
	assert.equal(root.querySelector(".zs-announcer"), region, "the messages are drawn again, the region is not");
	assert.equal(region.textContent, "Claude is answering");

	// Out of the flow, so neither the column's gap nor its height counts it, and not
	// display: none or visibility: hidden, which screen readers skip.
	const css = readFileSync(new URL("../src/content/styles/base.css", import.meta.url), "utf8").replace(/\/\*[^]*?\*\//g, "");
	const rule = /\.zs-announcer\s*\{([^}]*)\}/.exec(css)[1];
	assert.match(rule, /position:\s*absolute/);
	assert.match(rule, /clip-path:\s*inset\(50%\)/);
	assert.doesNotMatch(rule, /display:|visibility:/);

	// Settings and the panels share these helpers and have no region.
	plugin.announce(document.createElement("div"), "nobody hears this");
});

test("the same announcement twice in a row is spoken twice", () => {
	const { plugin, root } = chat();
	const region = root.querySelector(".zs-announcer");
	const heard = [];
	for (let i = 0; i < 3; i++) {
		plugin.announce(root, "Answer finished");
		heard.push(region.textContent);
	}
	assert.equal(heard[0], "Answer finished");
	assert.deepEqual(heard.map(text => text.trim()), ["Answer finished", "Answer finished", "Answer finished"]);
	// A live region speaks when its text changes.
	assert.notEqual(heard[1], heard[0]);
	assert.notEqual(heard[2], heard[1]);
	plugin.announce(root, "Stopped");
	assert.equal(region.textContent, "Stopped");
});

test("the conversation is not a live region: a streamed answer would be read out word by word", () => {
	const { root } = chat();
	for (let node = root.querySelector(".zs-log"); node; node = node.parentElement) {
		assert.equal(node.hasAttribute("aria-live"), false, node.className);
		assert.doesNotMatch(node.getAttribute("role") || "", /^(log|status|alert|timer|marquee)$/);
	}
});

test("closing a menu folds its own button only, not every open section of the chat", () => {
	const { plugin, root, view } = chat();
	plugin.renderMessages(view, [
		{ role: "user", text: "q" },
		{ role: "assistant", text: "a", backend: "claude", activity: { steps: [{ kind: "read", target: "paper.txt", label: "Read paper.txt" }] } },
	]);
	const error = plugin.appendError(view, "boom");
	const activity = root.querySelector(".zs-activity-head");
	activity.click();
	const model = root.querySelector(".zs-model-btn");
	model.click();
	assert.equal(model.getAttribute("aria-expanded"), "true");
	model.click();
	assert.equal(root.querySelector(".zs-menu"), null);
	assert.equal(model.getAttribute("aria-expanded"), "false");
	assert.equal(activity.getAttribute("aria-expanded"), "true", "its steps are still on screen");
	assert.equal(error.querySelector(".zs-error-head").getAttribute("aria-expanded"), "true", "so are the error's details");
});

// jsdom lays nothing out: a long message is one whose card says it is tall.
function longMessage(env) {
	Object.defineProperty(env.window.HTMLElement.prototype, "scrollHeight", { value: 400, configurable: true });
	return env.plugin.appendUser(env.view, "A long passage. ".repeat(60));
}

test("a long message of yours opens and folds with a button, not only with a click on the card", () => {
	const env = chat();
	const card = longMessage(env);
	const toggle = card.querySelector("button.zs-user-expand");
	assert.ok(card.classList.contains("zs-clamped"));
	assert.equal(toggle.getAttribute("aria-expanded"), "false");
	assert.equal(toggle.getAttribute("aria-label"), "Show the whole message");
	toggle.click();
	assert.equal(card.classList.contains("zs-clamped"), false);
	assert.equal(toggle.getAttribute("aria-expanded"), "true");
	assert.equal(toggle.title, "Show less");
	card.click();
	assert.ok(card.classList.contains("zs-clamped"), "the card itself still answers a click");
	assert.equal(toggle.getAttribute("aria-expanded"), "false", "and the button says so");
	assert.equal(toggle.title, "Show the whole message");
	assert.equal(card.hasAttribute("role"), false, "a card holding buttons and links is not itself a button");
});

test("a short message has nothing to open", () => {
	const { plugin, view } = chat();
	assert.equal(plugin.appendUser(view, "Why?").querySelector(".zs-user-expand"), null);
});

test("the image of a question opens from the keyboard, and a reference to nothing is passed by", () => {
	const env = chat();
	const { plugin, root, view } = env;
	const opened = [];
	env.window.Zotero.launchFile = path => opened.push(path);
	env.window.Zotero.File.pathToFileURI = path => "file://" + path;
	plugin.appendUser(view, "What is this?", ["/tmp/x/images/a.png"]);
	const thumb = root.querySelector(".zs-user-images .zs-thumb");
	assert.equal(thumb.tabIndex, 0);
	assert.equal(thumb.getAttribute("role"), "button");
	press(env, thumb, "Enter");
	thumb.click();
	assert.deepEqual(opened, ["/tmp/x/images/a.png", "/tmp/x/images/a.png"]);

	plugin.renderMessages(view, THEOREM);
	assert.deepEqual([...root.querySelectorAll(".zs-ref")].map(ref => [ref.tabIndex, ref.getAttribute("aria-disabled")]),
		[[0, "false"], [0, "false"], [-1, "true"]]);
});
