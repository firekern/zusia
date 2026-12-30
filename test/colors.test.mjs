import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPlugin } from "./load-plugin.mjs";

const { plugin } = loadPlugin();
// Zotero's item pane backgrounds.
const THEMES = { light: "#ffffff", dark: "#1e1e1e" };

for (const { name, color: preset } of plugin.ACCENTS) {
	const color = preset || plugin.ZOTERO_ACCENT;
	test(`accent ${name} ${color}: readable in both themes`, () => {
		// The accent fills only the send button, whose content is an icon: WCAG 1.4.11
		// asks 3:1 for graphical objects.
		const onAccent = plugin.contrast(color, plugin.textOn(color));
		assert.ok(onAccent >= 3, `send icon contrast ${onAccent.toFixed(2)} < 3`);
		for (const [theme, bg] of Object.entries(THEMES)) {
			// The send button is the raw accent on the pane background.
			const ui = plugin.contrast(color, bg);
			assert.ok(ui >= 1.8, `${theme}: accent vs background ${ui.toFixed(2)} too faint`);
		}
	});
}

test("Zusia's own red is offered as an accent", () => {
	assert.ok(plugin.ACCENTS.some(a => a.name === "Red" && /^#[0-9a-f]{6}$/i.test(a.color)));
});

test("custom colours always get the more readable text colour", () => {
	for (const color of ["#ffff00", "#000080", "#7f7f7f", "#ff00ff", "#00ffff"]) {
		const chosen = plugin.contrast(color, plugin.textOn(color));
		const other = plugin.contrast(color, plugin.textOn(color) === "#ffffff" ? "#1a1a1a" : "#ffffff");
		assert.ok(chosen >= other);
	}
});

// ---- the colours the stylesheets really use ----

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// As much of CSS as the colours need: every rule with its media query, in the order Zotero
// gets the files. Selectors are compared as written and the last declaration wins, which is
// how these files are laid out; it is not a cascade.
function parse(css, file, media = "") {
	css = css.replace(/\/\*[^]*?\*\//g, "");
	const rules = [];
	for (let at = 0, open; (open = css.indexOf("{", at)) >= 0;) {
		let end = open + 1;
		for (let depth = 1; depth; end++) {
			depth += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
		}
		const head = css.slice(at, open).trim().replace(/\s+/g, " ");
		const body = css.slice(open + 1, end - 1);
		at = end;
		if (/^@(media|container)/.test(head)) {
			rules.push(...parse(body, file, head));
		}
		else if (!head.startsWith("@")) {
			const declarations = Object.fromEntries(split(body, ";").filter(Boolean).map((line) => {
				const colon = line.indexOf(":");
				return [line.slice(0, colon).trim(), line.slice(colon + 1).replace("!important", "").trim()];
			}));
			rules.push({ file, media, selectors: split(head, ","), declarations });
		}
	}
	return rules;
}
// Splits at a separator that is not inside parentheses.
function split(text, separator) {
	const parts = [""];
	let depth = 0;
	for (const c of text) {
		depth += c === "(" ? 1 : c === ")" ? -1 : 0;
		if (c === separator && !depth) {
			parts.push("");
		}
		else {
			parts[parts.length - 1] += c;
		}
	}
	return parts.map(part => part.trim());
}
const STYLES = plugin.STYLES.flatMap(name => parse(read("src/content/styles/" + name + ".css"), name + ".css"));

test("whatever the keyboard reaches is ringed, and no rule takes the ring away without a mark of its own", () => {
	const ring = STYLES.find(rule => rule.selectors.includes(":is(.zs-root, .zs-prefs) :focus-visible"));
	assert.equal(ring?.declarations.outline, "2px solid var(--zs-accent-ink)");
	const edge = "var(--zs-accent-ink)";
	const composers = STYLES.filter(rule => rule.selectors.some(s => /\.zs-composer:focus-within$/.test(s)));
	assert.equal(composers.length, 3, "flat, glass and Minimal each mark the message box");
	for (const rule of composers) {
		assert.equal(rule.declarations["border-color"], edge, rule.file);
	}
	for (const { file, selectors, declarations } of STYLES) {
		if (/^(none|0)/.test(declarations.outline || "")) {
			// The message box is marked by the composer around it; an enlarged figure is all there
			// is to see, over the whole window.
			const marked = declarations["border-color"] === edge || /^\.zs-(input|lightbox)$/.test(selectors.join());
			assert.ok(marked, file + ": " + selectors.join(", ") + " hides the focus ring");
		}
		else if (declarations.outline) {
			assert.equal(declarations.outline, "2px solid " + edge, file + ": " + selectors.join(", "));
		}
	}
});

const TOKENS = parse(read("test/zotero-tokens.css"), "zotero-tokens.css");
const ROOT = [":root", ".zs-root"];
const GLASS = [...ROOT, '.zs-root[data-style="glass"]'];
const DOCK = [...ROOT, ".zs-dock"];
const PREFS = [":root", ".zs-root", ".zs-prefs"];

// What a property is worth on an element that matches these selectors, in one theme.
function declared(theme, selectors, property) {
	return [...TOKENS, ...STYLES]
		.filter(rule => !rule.media || rule.media.replace(/\s/g, "") === "@media(prefers-color-scheme:" + theme + ")")
		.filter(rule => property in rule.declarations && rule.selectors.some(selector => selectors.includes(selector)))
		.at(-1)?.declarations[property];
}
// The colours of one theme, surface and accent: a CSS value in, [r, g, b, alpha] out.
function palette(theme, surface, accent, layout = []) {
	const selectors = [...surface, ...layout];
	return function color(value) {
		if (value.startsWith("var(")) {
			const [name, fallback] = split(value.slice(4, -1), ",");
			const set = name === "--zs-accent" ? accent : declared(theme, selectors, name);
			assert.ok(set || fallback, theme + ": " + name + " is set nowhere");
			return color(set || fallback);
		}
		if (value.startsWith("#")) {
			return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)).concat(1);
		}
		if (value.startsWith("rgba(")) {
			return split(value.slice(5, -1), ",").map(Number);
		}
		if (value.startsWith("color-mix(in srgb,")) {
			const parts = split(value.slice(10, -1), ",").slice(1).map((part) => {
				const [, name, percent] = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(part.replace(/var\(--zs-glass-pct, (\d+%)\)/, "$1"));
				return { rgba: name === "transparent" ? [0, 0, 0, 0] : color(name), weight: percent && percent / 100 };
			});
			const [a, b] = parts;
			a.weight ??= 1 - b.weight;
			b.weight ??= 1 - a.weight;
			const alpha = a.rgba[3] * a.weight + b.rgba[3] * b.weight;
			return [0, 1, 2].map(i => (a.rgba[i] * a.rgba[3] * a.weight + b.rgba[i] * b.rgba[3] * b.weight) / alpha).concat(alpha);
		}
		throw new Error("no reading for the colour " + value);
	};
}
const over = (top, ground) => [0, 1, 2].map(i => top[i] * top[3] + ground[i] * (1 - top[3])).concat(1);
const hex = rgb => "#" + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("");

// Every ground of a surface: the pane, the cards on it, and the sheets and menus over it.
function grounds(color, surface) {
	if (surface === PREFS) {
		return Object.fromEntries(["ground", "card", "card-head", "field"].map(name => [name, color("var(--zs-" + name + ")")]));
	}
	const pane = color("var(--zs-ground)");
	const panes = { pane };
	if (surface === GLASS) {
		// The glow under a chat with no look of its own. It is at its full strength in one
		// corner, where nothing is written: text gets three quarters of it at most.
		for (const [name, glow, share] of [["accent", "--zs-accent", 1], ["teal", "--accent-teal", 0.8], ["purple", "--tag-purple", 1]]) {
			const strength = plugin.getAppearance().glowStrength / 2 * share * 0.75;
			panes[name + " glow"] = over(color("color-mix(in srgb, var(" + glow + ") " + strength + "%, transparent)"), pane);
		}
	}
	const all = { ...panes, sheet: over(color("var(--zs-overlay)"), pane) };
	for (const [name, ground] of Object.entries(panes)) {
		all["card on " + name] = over(color("var(--zs-raised)"), ground);
	}
	return all;
}
const HOVER = "var(--zs-hover)";
const TINT = "var(--zs-accent-soft)";

// `layers` lie between the ground and the mark: a hover, a tint.
function assertContrast(least, surfaces, selector, property, { layers = [], layout } = {}) {
	for (const theme of ["light", "dark"]) {
		for (const surface of surfaces) {
			const selectors = [...surface, ...(layout || [])];
			const mark = declared(theme, [selector], property) ?? declared(theme, selectors, property);
			assert.ok(mark, selector + " sets no " + property);
			for (const accent of plugin.ACCENTS) {
				const color = palette(theme, surface, accent.color || plugin.ZOTERO_ACCENT, layout);
				for (const [name, ground] of Object.entries(grounds(color, surface))) {
					const under = layers.reduce((below, layer) => over(color(layer), below), ground);
					const ratio = plugin.contrast(hex(over(color(mark.replace(/^2px solid /, "")), under)), hex(under));
					assert.ok(ratio >= least, [theme, surface.at(-1), accent.name, selector, [name, ...layers].join(" + ")].join(", ") + ": " + ratio.toFixed(2) + ":1, not " + least + ":1");
				}
			}
		}
	}
}

const READ = 4.5;
const SEEN = 3;

test("text of every rank reads at 4.5:1, on the pane, on cards, in menus and in Settings", () => {
	// Secondary text, also under the pointer (a menu row, the paper chip) and on a tint.
	for (const layers of [[], [HOVER], [TINT]]) {
		assertContrast(READ, [ROOT, GLASS], ".zs-menu-desc", "color", { layers });
		assertContrast(READ, [PREFS], ".zs-row-hint", "color", { layers });
	}
	for (const selector of [".zs-by", ".zs-stopped", ".zs-seconds", ".zs-input::placeholder"]) {
		assertContrast(READ, [ROOT, GLASS], selector, "color");
	}
	for (const selector of [".zs-field::placeholder", ".zs-textarea::placeholder", ".zs-api-profile input::placeholder"]) {
		assertContrast(READ, [PREFS], selector, "color");
	}
	const minimal = ['.zs-root[data-layout="minimal"]'];
	for (const part of [".zs-input::placeholder", ".zs-activity-head", ".zs-context-chip", ".zs-footer :is(.zs-ghost, .zs-icon)"]) {
		assertContrast(READ, [ROOT, GLASS], minimal[0] + " " + part, "color", { layout: minimal });
	}
});

test("text in the accent reads at 4.5:1 with every preset, tinted chips included", () => {
	for (const layers of [[], [TINT]]) {
		for (const layout of ["standard", "minimal", "rich", "visual"]) {
			assertContrast(READ, [ROOT, GLASS], ".zs-ref", "color", { layers, layout: ['.zs-root[data-layout="' + layout + '"]'] });
		}
		assertContrast(READ, [PREFS], ".zs-badge", "color", { layers });
	}
	assertContrast(READ, [ROOT, GLASS], ".zs-env-def .zs-env-head", "color");
	// The folded panel is this one icon, and nothing beside it says what it is.
	assertContrast(SEEN, [DOCK], ".zs-dock-rail .zs-icon", "color", { layers: [HOVER] });
});

test("an error reads at 4.5:1 on its own red tint", () => {
	const red = "color-mix(in srgb, var(--accent-red) 9%, transparent)";
	assertContrast(READ, [ROOT, GLASS], ".zs-error-head", "color", { layers: [red] });
	assertContrast(READ, [ROOT, GLASS], ".zs-tex-error", "color");
	assertContrast(READ, [ROOT, GLASS], ".zs-memory-reset.zs-confirm", "color");
	assertContrast(READ, [PREFS], ".zs-acp-error", "color");
});

test("the ring of what is flush with a scroller's edge is not cut by it", () => {
	// top, right, bottom, left of a margin or a padding.
	const sides = (value) => {
		const [top, right = top, bottom = top, left = right] = value.split(" ").map(parseFloat);
		return { top, right, bottom, left };
	};
	const box = selector => STYLES.find(rule => rule.selectors.includes(selector) && rule.declarations.padding).declarations;
	// Either there is room inside for the 3px it takes, which the margin takes back…
	for (const selector of [".zs-panel-body", '.zs-root[data-chatting="true"] .zs-quick']) {
		const { padding, margin = "0" } = box(selector);
		for (const side of ["left", "right"]) {
			assert.ok(sides(padding)[side] >= 3 && sides(margin)[side] <= -3, selector + ", " + side);
		}
	}
	// …or, in the log and in Minimal's row of prompts, the ring is drawn inside the control. A
	// margin there would reach past the pane: Flat has no padding at the sides in the item pane.
	const minimalQuick = '.zs-root[data-layout="minimal"][data-chatting="true"] .zs-quick';
	for (const selector of [".zs-log", minimalQuick]) {
		const { margin = "0" } = box(selector);
		assert.deepEqual([sides(margin).left, sides(margin).right], [0, 0], selector + " reaches past the pane");
	}
	for (const control of [":is(.zs-activity-head, .zs-footer button):focus-visible", minimalQuick.replace("quick", "pill") + ":focus-visible"]) {
		assert.ok(STYLES.some(rule => rule.selectors.includes(control) && rule.declarations["outline-offset"] === "-2px"), control);
	}
});

test("the focus ring shows at 3:1 on every ground, whatever the accent", () => {
	for (const layers of [[], [HOVER], [TINT]]) {
		assertContrast(SEEN, [ROOT, GLASS, PREFS], ":is(.zs-root, .zs-prefs) :focus-visible", "outline", { layers });
	}
	assertContrast(SEEN, [DOCK], ".zs-dock-resizer:focus-visible", "outline");
});

test("nothing that is read is faint or faded: those are for lines, icons and what is off", () => {
	for (const { file, selectors, declarations } of STYLES) {
		const where = file + ": " + selectors.join(", ");
		if (/--zs-faint/.test(declarations.color || "") || /text/.test(declarations["background-clip"] || "") && /--zs-faint/.test(declarations.background)) {
			assert.ok(selectors.every(s => /:disabled$/.test(s)), where + " sets text in the faint colour");
		}
		if (declarations.opacity > 0 && declarations.opacity < 1) {
			assert.ok(selectors.every(s => /:disabled$|icon$|chevron$|\.zs-duo$|\.zs-i$|::before$|^\d+%$/.test(s)), where + " fades text");
		}
	}
});

test("a field has its own ground and edge in the chat too, not only in Settings", () => {
	// The wizard's select and prompt, and a memory note being edited. With these unset the whole
	// border was dropped, and the colour it takes on focus had nothing to show on.
	for (const theme of ["light", "dark"]) {
		for (const name of ["--zs-field", "--zs-stroke"]) {
			assert.ok(declared(theme, ROOT, name), name);
		}
	}
});
