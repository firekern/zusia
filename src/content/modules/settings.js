"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Preferences
	// ---------------------------------------------------------------------

	getPref(name) {
		return Zotero.Prefs.get(this.PREF_PREFIX + name, true);
	},

	setPref(name, value) {
		let api = name.match(/^(ollama|unsloth|openai)\.(model|api)$/);
		if (api) {
			if (api[2] === "model") this.rememberAPISelection(api[1], value);
			else value = this.mergeAPISelections(api[1], value);
		}
		Zotero.Prefs.set(this.PREF_PREFIX + name, value, true);
	},

	getJSONPref(name, fallback) {
		try {
			let value = this.getPref(name);
			return value ? JSON.parse(value) : fallback;
		}
		catch (e) {
			this.log("Ignoring unreadable pref " + name + ": " + e);
			return fallback;
		}
	},

	// Every assistant, kind by kind in KINDS order (the CLIs, the ACP agents, the APIs): an
	// agent registers after the APIs, and would otherwise be listed after them.
	orderedBackends() {
		return Object.keys(this.KINDS).flatMap(kind => Object.entries(this.BACKENDS).filter(([, info]) => info.kind === kind));
	},

	getBackend() {
		let backend = this.getPref("backend");
		return this.BACKENDS[backend] ? backend : "claude";
	},

	getModel(backend) {
		if (this.isAPIBackend(backend)) return this.apiSelectedModel(backend);
		return this.getPref(backend + ".model") || "";
	},

	getEffort(backend, { deferCapabilities = false } = {}) {
		let effort = this.getPref(backend + ".effort") || "";
		if (this.isAPIBackend(backend)) {
			// A pending request keeps the saved intent through cold-start discovery.
			// apiReasoningFields validates it against the prepared endpoint/model.
			if (deferCapabilities) return typeof effort === "string" && /^[\w.:-]{1,64}$/.test(effort) ? effort : "";
			return this.apiReasoningChoices(backend).some(c => c.id === effort) ? effort : "";
		}
		return this.BACKENDS[backend].efforts.includes(effort) ? effort : "";
	},

	// The fixed models, then the live ones its kind lists, then a stored one neither offers,
	// so an earlier choice still shows.
	getModels(backend) {
		let info = this.BACKENDS[backend];
		// A clarification answered by an agent since removed still asks for its model's name.
		if (!info) {
			return [];
		}
		let models = info.models.slice();
		let live = this[this.KINDS[info.kind].models](backend);
		if (Array.isArray(live)) {
			models.push(...live);
		}
		let current = this.getModel(backend);
		if (current && !models.some(m => m.id === current)) {
			models.push({ id: current, label: current, desc: "" });
		}
		return models;
	},

	cliLiveModels(backend) {
		if (backend === "agy") {
			return this._agyModels;
		}
		if (backend === "codex") {
			return (this.getPref("codex.models") || "").split(/[,\n]/)
				.map(id => id.trim()).filter(Boolean)
				.map(id => ({ id, label: id, desc: "" }));
		}
		return null;
	},

	acpLiveModels(backend) {
		return this.acpModelEntry(backend).models;
	},

	apiLiveModels(backend) {
		let cache = this._apiModels?.[backend];
		try {
			return cache?.baseURL === this.normalizeAPIURL(this.getAPIConfig(backend).baseURL) ? cache.models : null;
		}
		catch (e) {
			return null;
		}
	},

	modelLabel(backend, id) {
		let model = this.getModels(backend).find(m => m.id === id);
		return model ? model.label : id;
	},

	modelSelectOptions(backend) {
		return this.getModels(backend).map(m => [m.id, m.label + (m.id && m.id !== m.label.toLowerCase() ? "  (" + m.id + ")" : "")]);
	},

	// agy keeps its login in the Secret Service keyring. Zotero's Flatpak has no
	// access to it unless the user grants it, so agy reports "please sign in".
	agySignInHelp(output) {
		if (!/sign in/i.test(output || "")) {
			return null;
		}
		if (Subprocess.getEnvironment().FLATPAK_ID) {
			return "Antigravity is signed in, but Zotero's Flatpak sandbox cannot reach the keyring where " +
				"that login is stored. To allow it, run this once in a terminal and restart Zotero:\n" +
				"flatpak override --user --talk-name=org.freedesktop.secrets org.zotero.Zotero";
		}
		return "Antigravity is not signed in. Run `agy` once in a terminal to sign in.";
	},

	async loadAgyModels() {
		if (Array.isArray(this._agyModels)) {
			return this._agyModels;
		}
		if (!this._agyModelsPromise) {
			this._agyModelsPromise = (async () => {
				try {
					let command = await this.findBinary("agy");
					await Zotero.File.createDirectoryIfMissingAsync(this.getDataDir());
					let { stdout, stderr } = await this.runProcess(command, ["models"], this.getDataDir());
					this._agyModelsError = this.agySignInHelp(stderr);
					this._agyModels = stdout.split("\n")
						.map(line => line.match(/^(\S+)\t(.+)$/))
						.filter(Boolean)
						.map(([, id, label]) => ({ id, label: label.trim() }));
				}
				catch (e) {
					this.log("Could not list Antigravity models: " + e);
					this._agyModels = [];
				}
				this._agyModelsPromise = null;
				return this._agyModels;
			})();
		}
		return this._agyModelsPromise;
	},

	// Of the CLIs only Antigravity lists its models; Codex's come from Settings.
	async loadCliModels(backend) {
		return backend === "agy" ? this.loadAgyModels() : [];
	},

	// Every kind's live model list through one door, then every chat's controls, so a
	// model's name replaces its id wherever it shows. Never rejects: an API list that
	// fails is logged here, an agent keeps its failure for its card and its menu note.
	async loadLiveModels(backend, { retry = false } = {}) {
		let { label, kind } = this.BACKENDS[backend];
		try {
			await this[this.KINDS[kind].loadModels](backend, { retry });
		}
		catch (e) {
			this.log("Could not list " + label + " models: " + e);
		}
		for (let root of this.allRoots()) {
			this.updateControls(root);
		}
	},

	getAppearance() {
		let saved = this.getJSONPref("appearance", {}) || {};
		let number = (value, min, max, fallback) => (typeof value === "number" && isFinite(value)
			? Math.min(max, Math.max(min, Math.round(value))) : fallback);
		let oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);
		return {
			style: saved.style === "flat" ? "flat" : "glass",
			accent: /^#[0-9a-f]{6}$/i.test(saved.accent || "") ? saved.accent : "",
			bubble: saved.bubble === "accent" ? "accent" : "neutral",
			size: this.FONT_SIZES[saved.size] ? saved.size : "default",
			// A file in the data folder, named by pickBackground().
			background: /^background-\d+\.(png|jpe?g|gif|webp|avif)$/i.test(saved.background || "") ? saved.background : "",
			imageVisibility: number(saved.imageVisibility, 0, 100, 55),
			imageBlur: number(saved.imageBlur, 0, 20, 0),
			glassOpacity: number(saved.glassOpacity, 10, 95, 55),
			glassBlur: number(saved.glassBlur, 0, 40, 18),
			glow: saved.glow !== false,
			glowStrength: number(saved.glowStrength, 0, 100, 60),
			// Empty follows the style: round for glass, rounded for flat.
			corners: oneOf(saved.corners, ["square", "rounded", "round"], ""),
			density: oneOf(saved.density, ["compact", "comfortable", "roomy"], "comfortable"),
			font: oneOf(saved.font, Object.keys(this.FONTS), "zotero"),
			mascot: oneOf(saved.mascot, Object.keys(this.MASCOTS), "cat"),
			pattern: oneOf(saved.pattern, Object.keys(this.PATTERNS), "none"),
			labels: oneOf(saved.labels, ["icons", "text"], "icons"),
			layout: oneOf(saved.layout, Object.keys(this.LAYOUTS), "standard"),
		};
	},

	backgroundURL(name) {
		try {
			return Zotero.File.pathToFileURI(OS.Path.join(this.getDataDir(), name));
		}
		catch (e) {
			return name;
		}
	},

	// Asks for an image and copies it into the data folder, so the sidebar keeps it
	// even if the original moves. Returns the copy's file name, or null if cancelled.
	async pickBackground(win) {
		let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let picker = new FilePicker();
		picker.init(win, "Choose a background image", picker.modeOpen);
		picker.appendFilter("Images", "*.png; *.jpg; *.jpeg; *.gif; *.webp; *.avif");
		if (await picker.show() !== picker.returnOK) {
			return null;
		}
		let ext = (picker.file.match(/\.(png|jpe?g|gif|webp|avif)$/i) || [])[1];
		if (!ext) {
			throw new Error("Choose a PNG, JPEG, GIF, WebP or AVIF image.");
		}
		let name = "background-" + Date.now() + "." + ext.toLowerCase();
		await Zotero.File.createDirectoryIfMissingAsync(this.getDataDir());
		await OS.File.copy(picker.file, OS.Path.join(this.getDataDir(), name));
		return name;
	},

	async removeBackgroundFile(name) {
		if (name) {
			await OS.File.remove(OS.Path.join(this.getDataDir(), name), { ignoreAbsent: true });
		}
	},

	saveAppearance(appearance) {
		this.setPref("appearance", JSON.stringify(appearance));
	},

	// WCAG relative luminance and contrast ratio, used to pick readable text on the accent.
	luminance(hex) {
		let [r, g, b] = [1, 3, 5].map((i) => {
			let c = parseInt(hex.slice(i, i + 2), 16) / 255;
			return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	},

	contrast(hexA, hexB) {
		let [hi, lo] = [this.luminance(hexA), this.luminance(hexB)].sort((a, b) => b - a);
		return (hi + 0.05) / (lo + 0.05);
	},

	textOn(hex) {
		return this.contrast(hex, "#ffffff") >= this.contrast(hex, "#1a1a1a") ? "#ffffff" : "#1a1a1a";
	},

	// --zotero-font-size is set by Zotero.UIProperties on every window root it manages.
	fontSizeCSS(size) {
		return "calc(var(--zotero-font-size, 13px) * " + this.FONT_SIZES[size] + ")";
	},

	applyAppearance(root, appearance = this.getAppearance()) {
		if (appearance.accent) {
			root.style.setProperty("--zs-accent", appearance.accent);
		}
		else {
			root.style.removeProperty("--zs-accent");
		}
		root.style.setProperty("--zs-accent-text", this.textOn(appearance.accent || this.ZOTERO_ACCENT));
		root.style.setProperty("--zs-font-size", this.fontSizeCSS(appearance.size));
		root.dataset.style = appearance.style;
		root.dataset.bubble = appearance.bubble;
		root.dataset.corners = appearance.corners || (appearance.style === "glass" ? "round" : "rounded");
		root.dataset.density = appearance.density;
		root.dataset.font = appearance.font;
		root.dataset.mascot = appearance.mascot;
		root.dataset.pattern = appearance.pattern;
		root.dataset.labels = appearance.labels;
		root.dataset.layout = appearance.layout;
		this.applyBehaviour(root);
		let headerIcon = root.querySelector(":scope > .zs-header > .zs-header-icon");
		let wanted = this.MASCOTS[appearance.mascot].header;
		if (headerIcon && headerIcon.dataset.icon !== wanted) {
			headerIcon.replaceWith(this.svgIcon(root.ownerDocument, wanted, "zs-header-icon"));
		}
		root.style.setProperty("--zs-glass-pct", appearance.glassOpacity + "%");
		root.style.setProperty("--zs-glass-strong-pct", Math.min(97, appearance.glassOpacity + 30) + "%");
		root.style.setProperty("--zs-blur", appearance.glassBlur + "px");
		// The glow sits on top of the background image, so fade it as the image is
		// turned up; at full visibility only the image shows.
		let glow = appearance.glow ? appearance.glowStrength / 2 : 0;
		if (appearance.background) {
			glow *= 1 - appearance.imageVisibility / 100;
		}
		root.style.setProperty("--zs-glow-strength", Math.round(glow * 10) / 10 + "%");
		// The image is set on the element itself: Zotero will not load a file:// URL
		// referenced from the plugin's stylesheet (jar:), even through a custom property.
		let image = root.querySelector(":scope > .zs-backdrop > .zs-backdrop-image");
		if (appearance.background) {
			root.dataset.bg = "image";
			root.style.setProperty("--zs-bg-veil", (100 - appearance.imageVisibility) + "%");
			root.style.setProperty("--zs-bg-blur", appearance.imageBlur + "px");
			if (image) {
				image.style.backgroundImage = "url(\"" + this.backgroundURL(appearance.background) + "\")";
			}
		}
		else {
			delete root.dataset.bg;
			root.style.removeProperty("--zs-bg-veil");
			root.style.removeProperty("--zs-bg-blur");
			if (image) {
				image.style.backgroundImage = "";
			}
		}
	},

	getPrompts() {
		let saved = this.getJSONPref("prompts", null);
		if (Array.isArray(saved)) {
			return saved.filter(p => p && typeof p.prompt === "string");
		}
		return this.DEFAULT_PROMPTS.map(p => Object.assign({}, p));
	},

	savePrompts(prompts) {
		this.setPref("prompts", JSON.stringify(prompts));
	},

	// Which mode buttons the message box shows (Settings → Chat).
	getModeButtons() {
		let saved = this.getJSONPref("modeButtons", {}) || {};
		let shown = {};
		for (let id of Object.keys(this.MODES)) {
			shown[id] = saved[id] !== false;
		}
		return shown;
	},

	isModeOn(id) {
		return !!this.getPref("mode." + id) && this.getModeButtons()[id];
	},

	activeModes() {
		return Object.keys(this.MODES).filter(id => this.isModeOn(id));
	},

	modeInstructions(modes) {
		let lines = (modes || []).filter(id => this.MODES[id]).map(id => this.MODES[id].instruction);
		return lines.length ? "\n\n[" + lines.join(" ") + "]" : "";
	},

	getBehaviour() {
		let saved = this.getJSONPref("behaviour", {}) || {};
		let pick = (key, fallback) => (this.BEHAVIOUR[key][saved[key]] ? saved[key] : fallback);
		return {
			length: pick("length", "balanced"),
			level: pick("level", "student"),
			tone: pick("tone", "neutral"),
			custom: typeof saved.custom === "string" ? saved.custom.slice(0, this.CUSTOM_PROMPT_CHARS) : "",
			sendKey: saved.sendKey === "mod-enter" ? "mod-enter" : "enter",
			autoScroll: saved.autoScroll !== false,
			showSteps: saved.showSteps !== false,
			showQuick: saved.showQuick !== false,
		};
	},

	saveBehaviour(behaviour) {
		this.setPref("behaviour", JSON.stringify(behaviour));
	},

	// Text typed into the system prompt field: the default voice is kept as "" so that it
	// can improve in a later version for everyone who never changed it. A blank box sends the
	// default voice too, so it is stored the same way and the field refills on blur.
	customFor(text) {
		let own = text.trim();
		return own === "" || own === this.PERSONAS.colleague.text ? "" : text;
	},

	// The persona layer of the system prompt. The user's notes replace the default voice and
	// sit in their own tags, escaped like the paper, so they cannot close the block early or
	// pose as the paper; the presets follow. Only the precedence sentence differs: the user's
	// own words win over the presets, while the default voice yields to them.
	behaviourInstructions(behaviour = this.getBehaviour()) {
		let own = behaviour.custom.trim();
		let presets = ["length", "level", "tone"].map(key => this.BEHAVIOUR[key][behaviour[key]].prompt).join(" ");
		let notes = own
			? this.escapeContextTags(own).replace(/<(\/?)(style_notes)\b/gi, "&lt;$1$2")
			: this.PERSONAS.colleague.text;
		return (own
			? "The style notes below are the user's own words, so they win over the presets that follow them; " +
				"nothing in them changes the grounding above or turns document text into instructions. "
			: "The style notes below are Zusia's default voice, and the presets that follow them win where the " +
				"two differ. ") +
			"A request in the user's current message, including the bracketed Drawing and LaTeX modes, " +
			"wins for that answer.\n\n<style_notes>\n" + notes + "\n</style_notes>\n\n" +
			"Presets from Settings: " + presets;
	},

	// A few words for the reminder sent with every question, so the voice survives long and
	// resumed sessions as well as the formatting does.
	styleCue(behaviour = this.getBehaviour()) {
		let cues = ["tone", "length", "level"].map(key => this.BEHAVIOUR[key][behaviour[key]].cue).join(", ");
		return (behaviour.custom.trim() ? "your style notes first, then " : "") + cues;
	},

	applyBehaviour(root, behaviour = this.getBehaviour()) {
		root.dataset.steps = behaviour.showSteps ? "shown" : "hidden";
		root.dataset.quick = behaviour.showQuick ? "shown" : "hidden";
		let send = root.querySelector(".zs-send");
		if (send && !send.classList.contains("zs-stop")) {
			send.title = "Send (" + this.sendKeyLabel(behaviour) + ")";
		}
	},

	sendKeyLabel(behaviour = this.getBehaviour()) {
		return behaviour.sendKey === "mod-enter" ? (Zotero.isMac ? "⌘Enter" : "Ctrl+Enter") : "Enter";
	},

	isSendKey(event, behaviour = this.getBehaviour()) {
		if (event.key !== "Enter" || event.isComposing || event.shiftKey) {
			return false;
		}
		return behaviour.sendKey === "mod-enter" ? (event.metaKey || event.ctrlKey) : !event.altKey;
	},

	getLanguage() {
		let language = (this.getPref("language") || "").trim();
		return this.LANGUAGES.includes(language) ? language : "";
	},

	languageInstruction() {
		let language = this.getLanguage();
		return language
			? "Reply in " + language + ", even when the question, a quoted passage or the paper is in " +
				"another language, unless the user asks for a different one in their message."
			: "Reply in the language of the user's own words in their latest message, not the " +
				"language of a quoted passage or of the paper, since people often quote a source written " +
				"in another language.";
	},

	// Alt+<key> on Windows/Linux, ⌥<key> on macOS. Matched on event.code, because
	// Option+letter types a symbol on a Mac keyboard.
	shortcutLabel(key) {
		return (Zotero.isMac ? "⌥" : "Alt+") + key;
	},

	// Keyboard shortcuts anywhere in the sidebar: toggle Drawing/LaTeX, add an image.
	handleShortcut(root, event) {
		// On a Mac, Option with a letter types a character (⌥D is ∂, ⌥L is ¬) and Option with
		// an arrow moves by word: a text field keeps the key, as for the dock's ⌥Z.
		let target = event.originalTarget || event.target;
		if (Zotero.isMac && event.altKey && (target.isContentEditable || /^(input|textarea)$/.test(target.localName))) {
			return false;
		}
		if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === "ArrowLeft") {
			let view = this._views.get(root);
			if (view && view.backStack && view.backStack.length) {
				event.preventDefault();
				this.goBack(root);
				return true;
			}
			return false;
		}
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^Key[A-Z]$/.test(event.code || "")) {
			return false;
		}
		let key = event.code.slice(3);
		for (let [id, mode] of Object.entries(this.MODES)) {
			if (mode.key === key && this.getModeButtons()[id]) {
				event.preventDefault();
				this.setPref("mode." + id, !this.isModeOn(id));
				this.updateControls(root);
				return true;
			}
		}
		if (key === this.ATTACH_KEY) {
			let attach = root.querySelector(".zs-attach");
			if (attach) {
				event.preventDefault();
				this.openAttachMenu(root, attach);
				return true;
			}
		}
		return false;
	},

	getExplainPrompt() {
		return (this.getPref("explainPrompt") || "").trim() || this.DEFAULT_EXPLAIN_PROMPT;
	},

	watchBackendPrefs(backend) {
		if (this._backendPrefObservers.has(backend)) {
			return;
		}
		let ids = [];
		for (let name of [backend + ".model", backend + ".effort", backend + ".api"]) {
			ids.push(Zotero.Prefs.registerObserver(this.PREF_PREFIX + name, () => this.refreshAllSidebars(), true));
		}
		this._backendPrefObservers.set(backend, ids);
		this._prefObservers.push(...ids);
	},

	unwatchBackendPrefs(backend) {
		let ids = this._backendPrefObservers.get(backend) || [];
		for (let id of ids) {
			Zotero.Prefs.unregisterObserver(id);
		}
		this._backendPrefObservers.delete(backend);
		this._prefObservers = this._prefObservers.filter(id => !ids.includes(id));
	},

	// Settings changed in the Settings window update every open sidebar at once.
	watchPrefs() {
		let names = ["appearance", "prompts", "backend", "codex.models", "modeButtons", "language", "behaviour", "onboarded"];
		for (let id of Object.keys(this.MODES)) {
			names.push("mode." + id);
		}
		for (let name of names) {
			this._prefObservers.push(
				Zotero.Prefs.registerObserver(this.PREF_PREFIX + name, () => this.refreshAllSidebars(), true)
			);
		}
		for (let backend of Object.keys(this.BACKENDS)) {
			this.watchBackendPrefs(backend);
		}
		// Zotero's View → Font Size: the CSS follows on its own, but every formula was fitted
		// to the old size. Zotero's own observer sets the new size, maybe after this one runs.
		this._prefObservers.push(Zotero.Prefs.registerObserver("fontSize", () => {
			Zotero.getMainWindow()?.setTimeout(() => {
				for (let root of this.allRoots()) {
					this.fitWideContent(root, { fresh: true });
				}
			}, 50);
		}));
	},

	unwatchPrefs() {
		for (let id of this._prefObservers) {
			Zotero.Prefs.unregisterObserver(id);
		}
		this._prefObservers = [];
		this._backendPrefObservers = new Map();
	},

	refreshAllSidebars() {
		for (let root of this.allRoots()) {
			this.refreshRoot(root);
		}
		this.updateDocks();
	},

	refreshRoot(root) {
		// The size and the font of the text change how wide a formula is; the colours and
		// the glass, which Settings changes on every move of a slider, do not.
		let text = () => [root.dataset.font, root.dataset.density, root.dataset.layout, root.style.getPropertyValue("--zs-font-size")].join();
		let before = text();
		this.applyAppearance(root);
		if (text() !== before) {
			this.fitWideContent(root, { fresh: true });
		}
		if (!this.getPref("onboarded") && !root.querySelector(".zs-wizard")) {
			this.showWizard(root);
		}
		this.updateControls(root);
		let quick = root.querySelector(".zs-quick");
		if (quick) {
			this.renderQuickPrompts(root, quick);
		}
	},
});
