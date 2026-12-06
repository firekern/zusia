// Mode instructions ride along with every message while a mode is on, so each one must
// hold for a question it does not fit.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin } from "./load-plugin.mjs";

const { plugin } = loadPlugin();

test("modes: no instruction speaks as if it were for this message only", () => {
	for (const [id, mode] of Object.entries(plugin.MODES)) {
		assert.doesNotMatch(mode.instruction, /this time/i, id);
		assert.match(mode.instruction, /whole chat/, id);
		assert.match(mode.instruction, /ignore this mode/, id + " says when it does not apply");
	}
});

test("modes: LaTeX applies only when the answer has maths", () => {
	const latex = plugin.MODES.latex.instruction;
	assert.match(latex, /When the answer involves maths/);
	assert.match(latex, /no maths .*ignore this mode and invent none/);
});

test("explain again: shorter and simpler, intuition first, every symbol defined, asks where it got lost", () => {
	const prompt = plugin.DEFAULT_EXPLAIN_PROMPT;
	assert.match(prompt, /shorter and simpler than your last answer/);
	assert.match(prompt, /start from the intuition/);
	assert.match(prompt, /define every symbol/);
	assert.match(prompt, /asking which one it was/);
	assert.doesNotMatch(prompt, /step by step|common confusion/, "both made re-explanations longer");
});
