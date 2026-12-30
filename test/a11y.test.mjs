import test from "node:test";
import assert from "node:assert/strict";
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
