import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin, fixture, render, leftoverMarkup } from "./load-plugin.mjs";

const env = loadPlugin();
const texErrors = c => [...c.querySelectorAll(".zs-tex-error")].map(n => n.textContent);
const cellText = (table, row, col) => table.rows[row].cells[col].textContent.trim();
const eqLabels = block => block.dataset.eqs ? JSON.parse(block.dataset.eqs).flatMap(eq => eq.labels).join(" | ") : "";
const eqNums = c => [...c.querySelectorAll(".zs-math-block")].map(b => [eqLabels(b), b.querySelector(".zs-eq-num")?.textContent || ""]);

for (const name of ["fft-real.md", "metric-review-real.md", "tables.md", "latex.md", "markdown.md", "moving-average-real.md"]) {
	test(`${name}: no raw Markdown/LaTeX left in the rendered text`, () => {
		assert.deepEqual(leftoverMarkup(render(env, fixture(name))), []);
	});
}

test("real FFT answer: every formula renders, table is 4×4, maths after a list item stays in it", () => {
	const c = render(env, fixture("fft-real.md"));
	assert.deepEqual(texErrors(c), []);
	assert.ok(c.querySelectorAll("math").length > 80);
	const table = c.querySelector("table");
	assert.equal(table.rows.length, 5);
	assert.equal(table.rows[0].cells.length, 4);
	assert.ok(table.rows[1].cells[3].querySelector("math"), "maths inside a cell");
	const combine = [...c.querySelectorAll("li")].find(li => li.textContent.startsWith("Combine"));
	assert.ok(combine.querySelector(".zs-math-block"), "display maths belongs to its list item");
});

test("tables: a delimiter cell of one hyphen is enough, as in GFM", () => {
	for (const separator of ["| - | - |", "|-|-|", "|:-:|-:|", "- | -"]) {
		const c = render(env, "| a | b |\n" + separator + "\n| 1 | 2 |");
		const table = c.querySelector("table");
		assert.ok(table, separator);
		assert.equal(table.rows.length, 2, separator);
		assert.equal(cellText(table, 1, 1), "2", separator);
	}
	const aligned = render(env, "| a | b |\n|:-:|-:|\n| 1 | 2 |").querySelector("table");
	assert.deepEqual([...aligned.rows[0].cells].map(cell => cell.dataset.align), ["center", "right"]);
	assert.equal(render(env, "Before\n\n---\n\nAfter").querySelector("table"), null, "a rule stays a rule");
	assert.equal(render(env, "a | b\n-\n").querySelector("table"), null, "one cell without a pipe is no delimiter row");
});

test("tables: alignment, math with \\| norms, escaped pipes, pipe-less syntax", () => {
	const c = render(env, fixture("tables.md"));
	const tables = c.querySelectorAll("table");
	assert.equal(tables.length, 3);
	const [first, pipeless, wide] = tables;
	assert.equal(first.rows[0].cells.length, 3);
	assert.equal(first.rows[0].cells[1].dataset.align, "center");
	assert.equal(first.rows[0].cells[2].dataset.align, "right");
	assert.ok(first.rows[3].cells[1].querySelector("math"), "\\|x\\|_2 stays one maths cell");
	assert.equal(cellText(first, 3, 2), "uses | pipes");
	assert.equal(pipeless.rows.length, 3);
	assert.equal(pipeless.rows[0].cells.length, 2);
	assert.ok(pipeless.rows[2].cells[0].querySelector("strong"));
	assert.equal(wide.rows[0].cells.length, 6);
	assert.deepEqual(texErrors(c), []);
});

test("latex: display forms, environments, lists, and broken TeX shown as source", () => {
	const c = render(env, fixture("latex.md"));
	assert.equal(c.querySelectorAll(".zs-math-block").length, 8);
	assert.equal(c.querySelectorAll(".zs-env").length, 3);
	assert.ok(c.querySelector(".zs-env-def .zs-env-title").textContent.includes("Metric"));
	assert.ok(c.querySelector(".zs-env-proof .zs-math-block"), "display maths inside a proof");
	assert.deepEqual(texErrors(c), ["$\\frac{1}{$", "$\\badmacro{x}$"]);
	assert.ok(c.textContent.includes("price of $5 or $20"), "currency is not maths");
	assert.ok(c.querySelector("ol > li .zs-math-block"), "display maths after an item stays in the list");
	assert.equal(c.querySelectorAll("ol").length, 1, "the list continues after its display maths");
});

test("markdown: nested lists, continuation lines, quotes, code, headings", () => {
	const c = render(env, fixture("markdown.md"));
	assert.ok(c.querySelector("ul > li > ul > li"), "nested bullet");
	assert.ok(c.querySelector("ol > li > ul > li"), "bullet nested in numbered list");
	assert.equal(c.querySelectorAll("ol > li").length, 3);
	const second = c.querySelectorAll("ul")[0].children[1];
	assert.ok(second.textContent.includes("continued on an indented line"));
	assert.ok(c.querySelector("blockquote math"));
	assert.equal(c.querySelector("pre code").textContent.split("\n").length, 2);
	assert.equal(c.querySelectorAll(".zs-h").length, 2);
	assert.ok(c.querySelector(".zs-link"));
	assert.ok(c.querySelector("hr"));
});

test("inline edge cases", () => {
	const para = text => render(env, text).querySelector("p");
	assert.equal(para("snake_case_name and file_name.txt").querySelector("em"), null);
	assert.equal(para("2 * 3 * 4").querySelector("em"), null);
	assert.ok(para("**bold $a*b$**").querySelector("strong math"));
	assert.ok(para("space $a\\,b$ ok").querySelector("math"));
});

test("note HTML uses Zotero note-editor maths markup", () => {
	const html = env.plugin.noteHTML("Why?", "Inline $x^2$.\n\n$$y = 1$$\n\n| a | b |\n|---|---|\n| 1 | 2 |");
	assert.match(html, /<h2>Why\?<\/h2>/);
	assert.match(html, /<span class="math">\$x\^2\$<\/span>/);
	assert.match(html, /<pre class="math">\$\$y = 1\$\$<\/pre>/);
	assert.match(html, /<table>/);
	assert.doesNotMatch(html, /<math/);
});

test("maths spacing matches TeX for norms, absolute values and unary signs", () => {
	const math = tex => render(env, "$" + tex + "$").querySelector("math");
	const norm = math("\\|a+b\\|");
	assert.deepEqual([...norm.querySelectorAll("mi")].map(n => n.textContent).filter(t => t.length === 1 && !/[a-z]/.test(t)), ["\u2016", "\u2016"]);
	assert.ok([...math("|x|").querySelectorAll("mi")].some(n => n.textContent === "|"));
	const pm = [...math("(\\pm\\,\\omega)").querySelectorAll("mo")].find(n => n.textContent === "\u00b1");
	assert.equal(pm.getAttribute("lspace"), "0");
	const plus = [...math("a + b").querySelectorAll("mo")].find(n => n.textContent === "+");
	assert.equal(plus.getAttribute("lspace"), null, "binary plus keeps its spacing");
	const afterAngle = [...math("\\langle a,b\\rangle + c").querySelectorAll("mo")].find(n => n.textContent === "+");
	assert.equal(afterAngle.getAttribute("lspace"), null, "+ after a closing ⟩ is binary");
	const slash = [...math("n/2").querySelectorAll("mo")].find(n => n.textContent === "/");
	assert.equal(slash.getAttribute("rspace"), "0");
});

test("streaming: an unfinished formula is held back until it closes", () => {
	const cut = t => env.plugin.withoutIncompleteMath(t);
	assert.equal(cut("A metric if $d(x,y) ="), "A metric if ");
	assert.equal(cut("Done $x$ and $y$."), "Done $x$ and $y$.");
	assert.equal(cut("Intro\n$$\n\\sum_i a_i"), "Intro\n");
	assert.equal(cut("Intro\n$$x$$\nnext"), "Intro\n$$x$$\nnext");
	assert.equal(cut("costs \\$5 so far"), "costs \\$5 so far");
	assert.equal(cut("see \\[ a + b"), "see ");
});

test("streaming: a $ or \\[ inside code is not a formula, so the code is never cut off at it", () => {
	const cut = t => env.plugin.withoutIncompleteMath(t);
	const whole = t => assert.equal(cut(t), t);
	whole("Run:\n```sh\necho $HOME");
	whole("Run:\n```sh\necho $$\nls");
	whole("Run:\n```sh\necho $$\n```\nIt prints the process id");
	whole("Write:\n```latex\n\\[ x = 1");
	whole("1. Run:\n   ```sh\n   echo $HOME");
	whole("> ```sh\n> echo $HOME");
	whole("Use `$HOME` for it");
	whole("Use `$HOM");
	whole("The delimiters are `$$` and `\\[`");
	whole("Run:\r\n```sh\r\necho $HOME");
	// Code before a formula hides nothing of it, nor does a quotation mark of LaTeX's.
	assert.equal(cut("The ``norm'' of $x"), "The ``norm'' of ");
	assert.equal(cut("With `$HOME` and $x ="), "With `$HOME` and ");
	assert.equal(cut("```sh\necho $A\n```\nso $$\\frac{1}{"), "```sh\necho $A\n```\nso ");
});

test("streaming: an escaped dollar and a \\\\[2pt] row break open no formula", () => {
	const cut = t => env.plugin.withoutIncompleteMath(t);
	assert.equal(cut("costs \\$$x$ so far"), "costs \\$$x$ so far");
	assert.equal(cut("costs $x + \\$5"), "costs ");
	const rows = "\\begin{align}\na &= b \\\\[2pt]\nc &= d\n\\end{align}\nSo";
	assert.equal(cut(rows), rows);
});

test("streaming: an <svg> shown as source in another language's code block is not a drawing", () => {
	const html = "```html\n<svg viewBox=\"0 0 9 9\">\n<rect";
	assert.equal(env.plugin.withoutIncompleteMath(html), html);
});

test("code blocks get a header with language and copy, except in notes", () => {
	const c = render(env, "```python\nprint(1)\n```");
	assert.equal(c.querySelector(".zs-code .zs-code-lang").textContent, "python");
	assert.equal(c.querySelector(".zs-code pre code").textContent, "print(1)");
	assert.ok(c.querySelector(".zs-code .zs-code-copy"));
	const html = env.plugin.noteHTML("", "```js\nx()\n```");
	assert.match(html, /<pre><code>x\(\)<\/code><\/pre>/);
	assert.doesNotMatch(html, /zs-code/);
});

test("drawings: an svg block renders as a themed figure on the sidebar background", () => {
	const c = render(env, [
		"Here:",
		"```svg",
		'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120">',
		'  <rect width="100%" height="100%" fill="#ffffff"/>',
		'  <rect x="10" y="10" width="80" height="40" rx="8" fill="accent-soft" stroke="accent"/>',
		'  <circle cx="150" cy="30" r="10" fill="#e6f4ea" stroke="#2e7d32"/>',
		'  <text x="50" y="35" font-family="Comic Sans MS" fill="black">A</text>',
		'  <line x1="0" y1="100" x2="300" y2="100" style="stroke: #cccccc"/>',
		"</svg>",
		"```",
	].join("\n"));
	const svg = c.querySelector(".zs-figure .zs-figure-canvas svg");
	assert.ok(svg);
	assert.equal(svg.getAttribute("viewBox"), "0 0 300 120");
	assert.equal(svg.getAttribute("width"), null);
	assert.equal(svg.querySelectorAll("rect").length, 1, "full-size background rectangle is dropped");
	const rect = svg.querySelector("rect");
	assert.equal(rect.style.getPropertyValue("fill"), "var(--zs-d-accent-soft)");
	assert.equal(rect.style.getPropertyValue("stroke"), "var(--zs-d-accent)");
	const circle = svg.querySelector("circle");
	assert.equal(circle.style.getPropertyValue("fill"), "var(--zs-d-green-soft)");
	assert.equal(circle.style.getPropertyValue("stroke"), "var(--zs-d-green)");
	const text = svg.querySelector("text");
	assert.equal(text.style.getPropertyValue("fill"), "var(--zs-d-ink)");
	assert.equal(text.getAttribute("font-family"), null);
	assert.equal(svg.querySelector("line").style.getPropertyValue("stroke"), "var(--zs-d-line)");
	const source = c.querySelector(".zs-figure > .zs-code");
	assert.equal(source.hidden, true);
	c.querySelector(".zs-figure-source").click();
	assert.equal(source.hidden, false);
});

test("drawings: scripts, handlers, external links and embedded HTML are removed", () => {
	const c = render(env, [
		"```svg",
		'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" onload="alert(1)">',
		"<script>alert(1)</script><style>rect{fill:url(http://x/y)}</style>",
		'<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>',
		'<image href="http://example.com/a.png"/>',
		'<a href="javascript:alert(1)"><rect x="1" y="1" width="5" height="5"/></a>',
		'<use xlink:href="http://evil/#x"/><use href="#ok"/>',
		'<rect x="2" y="2" width="5" height="5" onclick="alert(1)" style="fill: url(https://x/y)"/>',
		"</svg>",
		"```",
	].join("\n"));
	const svg = c.querySelector(".zs-figure svg");
	assert.ok(svg);
	assert.equal(svg.getAttribute("onload"), null);
	for (const tag of ["script", "style", "foreignObject", "image", "a", "div"]) {
		assert.equal(svg.getElementsByTagName(tag).length, 0, tag);
	}
	const uses = svg.querySelectorAll("use");
	assert.equal(uses[0].getAttribute("href"), null);
	assert.equal(uses[1].getAttribute("href"), "#ok");
	const rect = svg.querySelector("rect");
	assert.equal(rect.getAttribute("onclick"), null);
	assert.equal(rect.getAttribute("style"), null);
});

test("drawings: broken or unfinished SVG falls back to code; bare <svg> markup also renders", () => {
	assert.ok(render(env, "```svg\n<svg>not a drawing</svg>\n```").querySelector(".zs-code"), "nothing drawable falls back to code");
	assert.ok(render(env, "```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/>").querySelector(".zs-code"));
	const bare = render(env, 'Look:\n\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n<circle cx="5" cy="5" r="4" fill="teal"/>\n</svg>\n\nDone.');
	assert.equal(bare.querySelector(".zs-figure svg circle").style.getPropertyValue("fill"), "var(--zs-d-teal)");
	assert.equal(bare.lastElementChild.textContent, "Done.");
});

test("drawings: a streaming svg shows a placeholder; notes keep the source", () => {
	const partial = "Intro\n\n```svg\n<svg viewBox=\"0 0 10 10\"><rect";
	const live = render(env, env.plugin.withoutIncompleteMath(partial));
	assert.ok(live.querySelector(".zs-figure-pending"));
	assert.equal(live.querySelector(".zs-code"), null);
	assert.equal(env.plugin.withoutIncompleteMath("a\n```js\nlet x"), "a\n```js\nlet x");
	const html = env.plugin.noteHTML("Q", "```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/></svg>\n```");
	assert.match(html, /<pre>/);
	assert.doesNotMatch(html, /<svg/);
});

test("drawings: svg without xmlns, with xlink and with a bare & still render (as models write them)", () => {
	const noNs = render(env, '```svg\n<svg viewBox="0 0 360 200" font-family="Helvetica">\n<circle cx="10" cy="10" r="5" fill="accent"/>\n</svg>\n```');
	assert.equal(noNs.querySelector(".zs-figure svg circle").style.getPropertyValue("fill"), "var(--zs-d-accent)");
	const xlink = render(env, '```svg\n<svg viewBox="0 0 10 10"><defs><path id="p" d="M0 0L5 5"/></defs><use xlink:href="#p"/></svg>\n```');
	assert.equal(xlink.querySelector(".zs-figure svg use").getAttribute("href"), "#p");
	const amp = render(env, '```svg\n<svg viewBox="0 0 10 10"><text x="1" y="5">A & B</text></svg>\n```');
	assert.equal(amp.querySelector(".zs-figure svg text").textContent, "A & B");
});

test("notes: with a collector, each drawing becomes a numbered image placeholder", () => {
	const drawings = [];
	const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>';
	const html = env.plugin.noteHTML("Q", "Look:\n\n```svg\n" + svg + "\n```\n\nand\n\n```svg\n" + svg + "\n```", drawings);
	assert.equal(drawings.length, 2);
	assert.match(html, /<p><img data-zs-drawing="0"><\/p>[\s\S]*<p><img data-zs-drawing="1"><\/p>/);
	assert.doesNotMatch(html, /<pre>/);
});

test("theorem links: boxes are numbered across the chat, \\ref and [text](#label) link to them, labels never show", () => {
	const c = render(env, [
		"\\begin{definition}[Metric]\\label{def:metric}", "A metric $d$.", "\\end{definition}",
		"", "\\begin{theorem}", "\\label{thm:banach}", "Every contraction has a fixed point.", "\\end{theorem}",
		"", "\\begin{proof}[Proof of \\ref{thm:banach}]", "Uses \\ref{def:metric}.", "\\end{proof}",
		"", "By \\ref{thm:banach}, [this definition](#def:metric) and \\cref{thm:nope}. \\label{stray}",
	].join("\n"));
	env.plugin.linkTheorems(c);
	assert.deepEqual([...c.querySelectorAll(".zs-env-head")].map(h => h.textContent), ["Definition 1 — Metric", "Theorem 2", "Proof. — Proof of Theorem 2"]);
	assert.deepEqual([...c.querySelectorAll(".zs-ref")].map(r => [r.textContent, r.classList.contains("zs-ref-ok")]),
		[["Theorem 2", true], ["Definition 1", true], ["Theorem 2", true], ["this definition", true], ["thm:nope", false]]);
	assert.match(c.querySelector(".zs-ref-ok").title, /Every contraction has a fixed point\./);
	assert.doesNotMatch(c.textContent, /\\label|\\ref|\\cref/);
	assert.deepEqual(leftoverMarkup(c), []);
	const note = env.plugin.noteHTML("Q", "\\begin{lemma}\\label{lem:a}\nX\n\\end{lemma}\n\nSee \\ref{lem:a}.");
	assert.doesNotMatch(note, /zs-ref|\\label/);
	assert.match(note, /See lem:a\./);
});

test("equation labels: stripped before KaTeX, inside and outside boxes, numbered in reading order", () => {
	const c = render(env, [
		"$$ a = b \\label{eq:a} $$",
		"", "\\begin{equation}\\label{eq:b}", "c = d", "\\end{equation}",
		"", "\\[ e = f \\]",
		"", "\\begin{theorem}[Sum]\\label{thm:sum}", "For all $x$,", "\\begin{equation}", "x + 0 = x \\label{eq:c}", "\\end{equation}", "\\end{theorem}",
		"", "\\begin{align}", "g &= h \\label{eq:d} \\\\", "i &= j \\label{eq:e}", "\\end{align}",
		"", "```math", "k = l \\label{eq:f}", "```",
	].join("\n"));
	env.plugin.linkTheorems(c);
	assert.deepEqual(texErrors(c), []);
	assert.equal(c.querySelector(".zs-env-thm").dataset.label, "thm:sum", "the box keeps its own label");
	assert.deepEqual(eqNums(c),
		[["eq:a", "(1)"], ["eq:b", "(2)"], ["", ""], ["eq:c", "(3)"], ["eq:d | eq:e", "(4)–(5)"], ["eq:f", "(6)"]]);
	assert.doesNotMatch(c.textContent, /\\label/);
	assert.deepEqual(leftoverMarkup(c), []);
});

test("equation refs: \\eqref and \\ref chips resolve to (n), a \\tag keeps its own text, refs inside maths render", () => {
	const c = render(env, [
		"$$ y = x \\label{eq:id} $$",
		"", "$$ z = 2 \\tag{2.1} \\label{eq:two_b} $$",
		"", "By \\eqref{eq:id}, \\ref{eq:two_b} and \\eqref{eq:nope}; inline $\\eqref{eq:id}$ and $a = \\ref{eq:two_b}$.",
		"", "$$ w = y \\quad \\text{by } \\eqref{eq:id} $$",
	].join("\n"));
	env.plugin.linkTheorems(c);
	assert.deepEqual(texErrors(c), []);
	assert.deepEqual([...c.querySelectorAll(".zs-ref")].map(r => [r.textContent, r.classList.contains("zs-ref-ok")]),
		[["(1)", true], ["(2.1)", true], ["eq:nope", false]]);
	const blocks = c.querySelectorAll(".zs-math-block");
	assert.deepEqual(JSON.parse(blocks[1].dataset.eqs), [{ labels: ["eq:two_b"], tag: "(2.1)" }]);
	assert.match(blocks[1].querySelector("math").textContent, /\(2\.1\)/, "KaTeX still draws the tag");
	assert.equal(blocks[1].querySelector(".zs-eq-num"), null, "a tagged equation takes no number of its own");
	assert.deepEqual([...c.querySelectorAll("mtext[data-ref]")].map(m => m.textContent), ["(1)", "(2.1)", "(1)"]);
	assert.match(c.querySelector(".zs-ref-ok").title, /Equation \(1\)/);
});

test("equation refs: the model's own text that looks like our placeholder stays its text, and never breaks the answer", () => {
	for (const [tex, own] of [
		["\\text{zsref7}", ["zsref7"]],
		["\\text{zsref0}", ["zsref0"]],
		["\\hbox{zsref9}", ["zsref9"]],
		// KaTeX joins the two into one <mtext>.
		["\\text{zs}\\text{ref9}", ["zsref9"]],
	]) {
		const c = render(env, "$$ a \\label{eq:id} $$\n\n$" + tex + " \\eqref{eq:id}$ and more");
		env.plugin.linkTheorems(c);
		const inline = c.querySelector(".zs-math math");
		assert.deepEqual([...inline.querySelectorAll("mtext:not([data-ref])")].map(m => m.textContent), own, tex);
		assert.deepEqual([...inline.querySelectorAll("mtext[data-ref]")].map(m => m.textContent), ["(1)"], tex);
		assert.equal(inline.querySelector("annotation").textContent, tex + " \\eqref{eq:id}", "the TeX source keeps the command");
	}
});

test("equation refs: following one scrolls to the equation and flashes it", () => {
	const c = render(env, "$$ y = x \\label{eq:id} $$\n\nSee \\eqref{eq:id}.");
	c.classList.add("zs-log");
	c.scrollTo = () => {};
	env.plugin.linkTheorems(c);
	const root = {};
	const view = { logEl: c, doc: { defaultView: { setTimeout() {} } } };
	env.plugin._views.set(root, view);
	env.plugin.followRef(root, c.querySelector(".zs-ref"));
	assert.equal(view.backStack.length, 1);
	assert.ok(c.querySelector(".zs-math-block").classList.contains("zs-flash"));
});

test("equation labels: a note keeps no \\label and no \\eqref inside maths", () => {
	const note = env.plugin.noteHTML("Q", "$$ y = x \\label{eq:a} $$\n\n\\begin{lemma}\\label{lem:a}\n\\begin{equation}\nz = 1 \\label{eq:b}\n\\end{equation}\n\\end{lemma}\n\nInline $\\eqref{eq:a}$.");
	assert.doesNotMatch(note, /\\label|\\eqref/);
	assert.match(note, /<pre class="math">\$\$y = x\$\$<\/pre>/);
});

test("real moving-average answer: equation labels render and every reference resolves", () => {
	const c = render(env, fixture("moving-average-real.md"));
	env.plugin.linkTheorems(c);
	assert.deepEqual(texErrors(c), []);
	assert.deepEqual([...c.querySelectorAll(".zs-ref-missing")].map(r => r.dataset.ref), []);
	assert.deepEqual([...c.querySelectorAll(".zs-ref")].map(r => r.textContent),
		["Definition 1", "(1)", "(6)", "(7)", "(1)", "Proposition 2", "Proposition 3", "(1)"]);
	assert.equal(c.querySelector(".zs-env-def").dataset.label, "def:moving-average");
});

test("equation labels: an escaped \\$ before a box's \\label is text, not the start of maths", () => {
	const c = render(env, "\\begin{theorem}\nCosts \\$5, see \\label{thm:z} and $x$.\n\\end{theorem}\n\n\\ref{thm:z}");
	env.plugin.linkTheorems(c);
	assert.equal(c.querySelector(".zs-env").dataset.label, "thm:z");
	assert.ok(c.querySelector(".zs-ref").classList.contains("zs-ref-ok"));
	assert.doesNotMatch(c.textContent, /\\label/);
});

test("equation refs: following a label shared by a box and an equation goes where the chip points", () => {
	const c = render(env, "$$ x \\label{dup} $$\n\n\\begin{lemma}\\label{dup}\nHi\n\\end{lemma}\n\n\\ref{dup}");
	c.classList.add("zs-log");
	c.scrollTo = () => {};
	env.plugin.linkTheorems(c);
	const root = {};
	env.plugin._views.set(root, { logEl: c, doc: { defaultView: { setTimeout() {} } } });
	assert.equal(c.querySelector(".zs-ref").textContent, "Lemma 1");
	env.plugin.followRef(root, c.querySelector(".zs-ref"));
	assert.ok(c.querySelector(".zs-env").classList.contains("zs-flash"));
	assert.ok(!c.querySelector(".zs-math-block").classList.contains("zs-flash"));
});

test("equation labels: a label with a space is one equation", () => {
	const c = render(env, "$$ a \\label{my eq} $$\n\n$$ b \\label{eq:b} $$\n\nSee \\eqref{my eq} and \\eqref{eq:b}.");
	env.plugin.linkTheorems(c);
	assert.deepEqual(eqNums(c), [["my eq", "(1)"], ["eq:b", "(2)"]]);
	assert.deepEqual([...c.querySelectorAll(".zs-ref")].map(r => [r.textContent, r.classList.contains("zs-ref-ok")]), [["(1)", true], ["(2)", true]]);
});

test("equation labels: in an align each row has its own \\tag and number, shown beside the block", () => {
	const c = render(env, [
		"\\begin{align}", "a &= b \\tag{A} \\label{eq:A}\\\\", "c &= \\begin{cases} 1 \\\\ 2 \\end{cases} \\label{eq:B}", "\\end{align}",
		"", "$$ e \\label{eq:C} $$",
		"", "$$ f \\label{eq:D1} \\label{eq:D2} $$",
		"", "\\eqref{eq:A} \\eqref{eq:B} \\eqref{eq:C} \\eqref{eq:D2}",
	].join("\n"));
	env.plugin.linkTheorems(c);
	assert.deepEqual(texErrors(c), []);
	assert.deepEqual(eqNums(c), [["eq:A | eq:B", "(A), (1)"], ["eq:C", "(2)"], ["eq:D1 | eq:D2", "(3)"]]);
	assert.deepEqual([...c.querySelectorAll(".zs-ref")].map(r => r.textContent), ["(A)", "(1)", "(2)", "(3)"]);
});

test("equation refs: inside maths each reference is found again by a numbered token, not by its rendered text", () => {
	const c = render(env, "$$ a \\label{eq:1'} $$\n\n$$ x \\label{a^b} $$\n\n$$ y \\label{ab} $$\n\n$$ b = \\eqref{eq:1'} + \\ref{a^b} + \\ref{ab} + \\ref{nope} $$");
	env.plugin.linkTheorems(c);
	assert.deepEqual(texErrors(c), []);
	assert.deepEqual([...c.querySelectorAll("mtext[data-ref]")].map(m => [m.getAttribute("data-ref"), m.textContent]),
		[["eq:1'", "(1)"], ["a^b", "(2)"], ["ab", "(3)"], ["nope", "(nope)"]]);
	assert.doesNotMatch(c.querySelector(".zs-math-block:last-child annotation").textContent, /zsref/);
});

test("latex: the end-of-proof square closes the last line instead of taking one of its own", () => {
	const proof = body => render(env, "\\begin{proof}\n" + body + "\n\\end{proof}").querySelector(".zs-env-proof");
	const text = proof("Take $N$ large.\n\nThen the tail is small.");
	const last = text.querySelector(".zs-env-body").lastElementChild;
	assert.equal(last.localName, "p");
	assert.equal(last.lastElementChild.className, "zs-qed", "inside the last paragraph, so it shares its last line");
	assert.equal(text.querySelectorAll(".zs-qed").length, 1);

	const display = proof("Since $n_k \\ge k$,\n$$d(x_{n_k}, x) < \\varepsilon.$$");
	const here = display.querySelector(".zs-qed");
	assert.equal(here.previousElementSibling.querySelector(".zs-math-block:last-child") ? "after" : "", "after", "after the body that ends in the equation");
	assert.ok(here.classList.contains("zs-qed-here"), "pulled up beside the equation, as \\qedhere does");

	const numbered = proof("So\n\\begin{equation}\\label{eq:x} a = b \\end{equation}");
	assert.equal(numbered.querySelector(".zs-qed").classList.contains("zs-qed-here"), false, "the equation's number has that place");
});

test("a wide formula is shrunk only when that makes it fit; one that must scroll anyway keeps its size", () => {
	const { document, plugin } = env;
	// jsdom has no layout: a scroller 300px wide whose content scales with its font size.
	const formula = (natural) => {
		const scroller = document.createElement("div");
		scroller.className = "zs-math-scroll";
		Object.defineProperties(scroller, {
			clientWidth: { value: 300 },
			scrollWidth: { get: () => Math.round(natural * (parseFloat(scroller.style.fontSize) || 100) / 100) },
		});
		return scroller;
	};
	const box = document.createElement("div");
	const [fits, shrinks, nearly, never] = [280, 380, 430, 900].map(formula);
	box.append(fits, shrinks, nearly, never);
	plugin.fitWideContent(box);
	assert.equal(fits.style.fontSize, "");
	assert.ok(parseFloat(shrinks.style.fontSize) >= 72 && shrinks.scrollWidth <= 301, shrinks.style.fontSize);
	assert.ok(parseFloat(nearly.style.fontSize) < 72 && nearly.scrollWidth <= 301, "a few pixels over at the floor: a little smaller still");
	assert.equal(never.style.fontSize, "", "tiny and still cut off is worse than full size and cut off");
	assert.ok(never.classList.contains("zs-overflow"));
});

test("fitting the formulas lays the conversation out a few times, not once per formula", () => {
	const { document, plugin } = env;
	// A size written and then a width read is one layout of the whole conversation.
	let dirty = false;
	let layouts = 0;
	const read = (value) => {
		layouts += dirty;
		dirty = false;
		return value;
	};
	const formula = (natural) => {
		const scroller = document.createElement("div");
		scroller.className = "zs-math-scroll";
		let size = "";
		Object.defineProperty(scroller.style, "fontSize", {
			get: () => size,
			set: (value) => {
				dirty = dirty || value !== size;
				size = value;
			},
		});
		Object.defineProperties(scroller, {
			clientWidth: { get: () => read(room) },
			// Never narrower than its room, as a real box.
			scrollWidth: { get: () => read(Math.max(room, Math.round(natural * (parseFloat(size) || 100) / 100))) },
		});
		return scroller;
	};
	let room = 300;
	const box = document.createElement("div");
	const formulas = Array.from({ length: 40 }, (_, i) => formula(250 + i * 15));
	box.append(...formulas);
	const fitted = () => {
		assert.equal(formulas[0].style.fontSize, "", "room " + room);
		for (const f of formulas.filter(f => f.style.fontSize)) {
			assert.ok(parseFloat(f.style.fontSize) >= 67 && f.scrollWidth <= room + 1, "room " + room + ": " + f.style.fontSize);
		}
		assert.equal(formulas[39].style.fontSize, "", "one that must scroll anyway keeps its size");
		assert.ok(formulas[39].classList.contains("zs-overflow"));
	};
	plugin.fitWideContent(box);
	assert.ok(layouts <= 6, layouts + " layouts for 40 formulas");
	assert.ok(formulas.filter(f => f.style.fontSize).length > 5);
	fitted();

	// An answer being written fits its formulas again several times a second.
	layouts = 0;
	plugin.fitWideContent(box);
	assert.equal(layouts, 0, "nothing changed: nothing is laid out again");

	// The panel's edge being dragged: every formula has another room on every frame.
	const shrunk = formulas.filter(f => f.style.fontSize).length;
	room = 280;
	layouts = 0;
	plugin.fitWideContent(box);
	assert.ok(layouts <= 3, layouts + " layouts for a narrower panel");
	fitted();
	room = 420;
	plugin.fitWideContent(box);
	fitted();
	assert.ok(formulas.filter(f => f.style.fontSize).length < shrunk + 6, "a formula that fits again is back at full size");
	assert.equal(formulas[9].style.fontSize, "", "385px wide in 420px");

	// The maths font arrives: what was measured before no longer holds.
	layouts = 0;
	plugin.fitWideContent(box, { fresh: true });
	assert.ok(layouts > 0 && layouts <= 6, layouts + " layouts for a fresh fit");
	fitted();
});

test("inline maths may close after a space that follows a relation, as in worked examples", () => {
	const c = render(env, "That is (3) with $x_2 = x_5 = $ B, so $\\hat{x}_6 \\approx x_3 = $ C.");
	assert.equal(c.querySelectorAll("math").length, 2);
	// MathML keeps its TeX in an annotation: only the text around the formulas counts.
	c.querySelectorAll("math").forEach(m => m.remove());
	assert.ok(!/[$\\]/.test(c.textContent), c.textContent);
	const prices = render(env, "It costs $5 and $10 later.");
	assert.equal(prices.querySelectorAll("math").length, 0, "prices stay text");
});

test("punctuation after inline maths stays on the formula's line", () => {
	const c = render(env, "A metric holds if $d(x, y) = 0 \\iff x = y$. Then $a$, $b$; done");
	const glued = [...c.querySelectorAll(".zs-nowrap")];
	assert.deepEqual(glued.map(g => g.lastChild.textContent), [".", ",", ";"]);
	assert.ok(glued.every(g => g.firstChild.querySelector("math") || g.firstChild.localName === "math" || g.firstChild.classList.contains("zs-math")));
	assert.ok(c.textContent.includes(". Then"), c.textContent);
});

test("drawings: TeX in labels is typeset, and the drawing is sized by its viewBox in em", () => {
	const c = render(env, [
		"```svg",
		'<svg viewBox="0 0 360 120"><text x="60" y="40" text-anchor="middle">v_out = W^{T} x_t</text>',
		'<text x="200" y="40">$\\lambda \\cdot \\ell_1$ \\unknown</text></svg>',
		"```",
	].join("\n"));
	const canvas = c.querySelector(".zs-figure-canvas");
	assert.equal(canvas.style.getPropertyValue("--zs-vbw"), "360");
	const [first, second] = c.querySelectorAll(".zs-figure-canvas svg > text");
	const scripts = [...first.querySelectorAll("tspan[font-size]")].map(t => [t.textContent, t.getAttribute("dy")]);
	assert.deepEqual(scripts, [["out", "0.3em"], ["T", "-0.45em"], ["t", "0.3em"]]);
	assert.equal(first.textContent.replace(/\u200b/g, ""), "vout = WT xt");
	assert.equal(second.textContent.replace(/\u200b/g, ""), "λ · ℓ1 \\unknown", "unknown commands stay as written");
});

test("drawings: a click opens the drawing over the window, Escape closes it", () => {
	const c = render(env, '```svg\n<svg viewBox="0 0 300 200"><rect x="1" y="1" width="20" height="20" fill="accent"/></svg>\n```');
	const doc = c.ownerDocument;
	const root = doc.createElement("div");
	root.className = "zs-root";
	root.appendChild(c);
	doc.body.appendChild(root);
	c.querySelector(".zs-figure-canvas").click();
	const box = doc.querySelector(".zs-lightbox");
	assert.ok(box, "viewer opened");
	assert.equal(box.style.getPropertyValue("--zs-vbh"), "200");
	assert.ok(box.querySelector("svg rect"));
	box.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.equal(doc.querySelector(".zs-lightbox"), null);
	root.remove();
});
