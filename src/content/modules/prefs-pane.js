"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Settings pane (Zotero Settings → Zusia)
	// ---------------------------------------------------------------------

	renderPrefsPane(doc, container) {
		container.textContent = "";
		let prefs = this.el(doc, "div", "zs-prefs");
		this.applyAppearance(prefs);
		prefs.append(
			this.buildAssistantsCard(doc),
			this.buildChatCard(doc),
			this.buildAppearanceCard(doc, prefs),
			this.buildBehaviourCard(doc),
			this.buildTroubleshootingCard(doc),
		);
		container.appendChild(prefs);
	},

	card(doc, title, description) {
		let card = this.el(doc, "section", "zs-card");
		let head = this.el(doc, "div", "zs-card-head");
		head.appendChild(this.el(doc, "h2", "zs-card-title", title));
		if (description) {
			head.appendChild(this.el(doc, "p", "zs-card-desc", description));
		}
		let body = this.el(doc, "div", "zs-card-body");
		card.append(head, body);
		card.body = body;
		return card;
	},

	row(doc, label, control, hint, { stack = false } = {}) {
		let row = this.el(doc, "div", "zs-row" + (stack ? " zs-row-stack" : ""));
		let labelEl = this.el(doc, "label", "zs-row-label", label);
		let controlEl = this.el(doc, "div", "zs-row-control");
		controlEl.append(...[].concat(control));
		let focusable = controlEl.querySelector("input, select, textarea");
		if (focusable) {
			focusable.id = focusable.id || "zs-" + Math.random().toString(36).slice(2, 9);
			labelEl.htmlFor = focusable.id;
		}
		row.append(labelEl, controlEl);
		if (hint) {
			row.appendChild(this.el(doc, "div", "zs-row-hint", hint));
		}
		return row;
	},

	select(doc, options, value, onChange) {
		let select = this.el(doc, "select", "zs-select");
		let fill = (opts, selected) => {
			select.textContent = "";
			for (let [optValue, optLabel] of opts) {
				let option = doc.createElement("option");
				option.value = optValue;
				option.textContent = optLabel;
				option.selected = optValue === selected;
				select.appendChild(option);
			}
		};
		fill(options, value);
		select.refill = fill;
		select.addEventListener("change", () => onChange(select.value));
		return select;
	},

	switchControl(doc, checked, onChange) {
		let button = this.el(doc, "button", "zs-switch");
		button.type = "button";
		button.setAttribute("role", "switch");
		button.setAttribute("aria-checked", String(!!checked));
		button.addEventListener("click", () => {
			let next = button.getAttribute("aria-checked") !== "true";
			button.setAttribute("aria-checked", String(next));
			onChange(next);
		});
		return button;
	},

	// A radio group of icon cards: the visual picker used in Settings and the setup wizard.
	tiles(doc, options, value, onChange) {
		let group = this.el(doc, "div", "zs-tiles");
		group.setAttribute("role", "radiogroup");
		for (let option of options) {
			let tile = this.el(doc, "button", "zs-tile");
			tile.type = "button";
			tile.setAttribute("role", "radio");
			tile.setAttribute("aria-checked", String(option.value === value));
			tile.title = option.label;
			tile.dataset.value = option.value;
			tile.appendChild(this.svgIcon(doc, option.icon, "zs-tile-icon"));
			tile.appendChild(this.el(doc, "span", "zs-tile-label", option.label));
			tile.addEventListener("click", () => {
				group.querySelectorAll(".zs-tile").forEach(t => t.setAttribute("aria-checked", String(t === tile)));
				onChange(option.value);
			});
			group.appendChild(tile);
		}
		return group;
	},

	range(doc, { min, max, step = 1, value, unit = "" }, onChange) {
		let wrap = this.el(doc, "div", "zs-range");
		let input = doc.createElement("input");
		input.type = "range";
		input.min = String(min);
		input.max = String(max);
		input.step = String(step);
		input.value = String(value);
		let output = this.el(doc, "span", "zs-range-value", value + unit);
		input.addEventListener("input", () => {
			output.textContent = input.value + unit;
			onChange(Number(input.value));
		});
		wrap.append(input, output);
		return wrap;
	},

	segmented(doc, options, value, onChange) {
		let group = this.el(doc, "div", "zs-segmented");
		group.setAttribute("role", "radiogroup");
		for (let [optValue, optLabel] of options) {
			let button = this.el(doc, "button", null, optLabel);
			button.type = "button";
			button.setAttribute("role", "radio");
			button.setAttribute("aria-checked", String(optValue === value));
			button.addEventListener("click", () => {
				group.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b === button)));
				onChange(optValue);
			});
			group.appendChild(button);
		}
		return group;
	},

	buildAssistantsCard(doc) {
		let card = this.card(doc, "Assistants",
			"Command-line agents that answer in the sidebar. Each one uses your own subscription login, so no API key is needed. Model and effort can also be changed from the chat box. Add an agent that speaks ACP below, or connect a local model or another API last.");

		let syncBadges = () => {
			let current = this.getBackend();
			card.querySelectorAll(".zs-agent").forEach(a => {
				a.querySelector(".zs-badge").hidden = a.dataset.backend !== current;
			});
		};
		let backendOptions = () => this.orderedBackends().map(([key, b]) => [key, b.fullName]);
		let backendSelect = this.select(doc, backendOptions(), this.getBackend(), (value) => {
			this.setPref("backend", value);
			syncBadges();
		});
		card.body.appendChild(this.row(doc, "Answer with", backendSelect));

		for (let [key, backend] of Object.entries(this.BACKENDS).filter(([, info]) => info.kind === "cli")) {
			let { details, status, body } = this.agentCard(doc, key, "Checking…");
			let modelSelect = this.select(doc, this.modelSelectOptions(key), this.getModel(key),
				value => this.setPref(key + ".model", value));
			body.appendChild(this.row(doc, "Model", modelSelect));
			if (key === "agy") {
				this.loadLiveModels(key).then(() => modelSelect.refill(this.getModels(key).map(m => [m.id, m.label]), this.getModel(key)));
			}
			body.appendChild(this.effortRow(doc, key));
			if (key === "codex") {
				let models = doc.createElement("input");
				models.type = "text";
				models.className = "zs-field";
				models.placeholder = "e.g. gpt-5.5, gpt-5.5-mini";
				models.value = this.getPref("codex.models") || "";
				models.addEventListener("change", () => {
					this.setPref("codex.models", models.value);
					modelSelect.refill(this.getModels(key).map(m => [m.id, m.label]), this.getModel(key));
				});
				body.appendChild(this.row(doc, "Extra models", models, "Comma-separated model names to offer in the model menu."));
			}
			let path = doc.createElement("input");
			path.type = "text";
			path.className = "zs-field";
			path.placeholder = "Detect “" + backend.command + "” automatically";
			path.value = this.getPref(backend.pathPref) || "";
			path.addEventListener("change", () => {
				this.setPref(backend.pathPref, path.value.trim());
				refreshStatus();
			});
			body.appendChild(this.row(doc, "Command path", path));
			if (key === "claude") {
				body.appendChild(this.row(doc, "Use my Claude Code settings",
					this.switchControl(doc, !!this.getPref("useClaudeUserSettings"), v => this.setPref("useClaudeUserSettings", v)),
					"Loads ~/.claude settings, CLAUDE.md and MCP servers. Off by default: instructions written for the terminal do not fit a sidebar."));
				body.appendChild(this.row(doc, "Run my Claude Code hooks and plugins",
					this.switchControl(doc, !!this.getPref("claudeUserHooks"), v => this.setPref("claudeUserHooks", v)),
					"With your settings on, their hooks (Stop, PreCompact…) run in every answer. Off by default: a Stop hook can keep the assistant working after it has answered."));
			}
			card.body.appendChild(details);

			// Checked again whenever the path changes: the row of the last check goes first.
			let signIn = null;
			let refreshStatus = () => {
				let refused = {};
				return this.probeBinary(key, refused).then(async (found) => {
					signIn?.remove();
					signIn = null;
					details.dataset.found = String(!!found);
					// An npm .cmd on Windows with no program beside it is installed, yet cannot start,
					// for the reason the model menu gives too.
					status.textContent = found || (refused[key] ? "Cannot start" : "Not found — install the " + backend.command + " CLI or set its path");
					status.title = found || refused[key] || "";
					if (found && key === "agy") {
						await this.loadLiveModels(key);
						if (this._agyModelsError) {
							details.dataset.found = "false";
							status.textContent = "Signed-in check failed — open for details";
							signIn = this.row(doc, "Sign-in", this.el(doc, "div", "zs-row-hint", this._agyModelsError), null, { stack: true });
							body.insertBefore(signIn, body.firstChild);
						}
					}
				});
			};
			refreshStatus();
		}

		// An agent added or removed changes the assistants on offer, and maybe the one in use.
		card.body.appendChild(this.buildAcpAgentsSection(doc, () => {
			backendSelect.refill(backendOptions(), this.getBackend());
			syncBadges();
			this.refreshAllSidebars();
		}));

		let apiKeys = Object.keys(this.BACKENDS).filter(key => this.BACKENDS[key].kind === "api");
		if (apiKeys.length) {
			card.body.appendChild(this.el(doc, "div", "zs-card-subhead", "Optional: local models and other APIs"));
			for (let key of apiKeys) {
				card.body.appendChild(this.buildAPIAssistant(doc, key));
			}
		}
		return card;
	},

	// The disclosure a CLI or an ACP agent sits in: its name, status, In use badge, and a body
	// the caller fills.
	agentCard(doc, key, statusText) {
		let details = this.el(doc, "details", "zs-agent");
		details.dataset.backend = key;
		let summary = this.el(doc, "summary");
		let name = this.el(doc, "span", "zs-agent-name");
		let status = this.el(doc, "span", "zs-agent-status", statusText);
		name.append(this.el(doc, "strong", null, this.BACKENDS[key].fullName), status);
		let badge = this.el(doc, "span", "zs-badge", "In use");
		badge.hidden = key !== this.getBackend();
		summary.append(this.el(doc, "span", "zs-agent-dot"), name, badge, this.svgIcon(doc, "chevron", "zs-agent-chevron"));
		let body = this.el(doc, "div", "zs-agent-body");
		details.append(summary, body);
		return { details, status, body };
	},

	effortRow(doc, key) {
		return this.row(doc, "Reasoning effort", this.select(doc,
			this.BACKENDS[key].efforts.map(e => [e, this.EFFORTS[e].label + " — " + this.EFFORTS[e].desc]),
			this.getEffort(key),
			value => this.setPref(key + ".effort", value)));
	},

	buildAcpAgentsSection(doc, onChange) {
		let section = this.el(doc, "div", "zs-acp-section");
		section.appendChild(this.el(doc, "div", "zs-card-subhead", "Optional: ACP agents"));
		section.appendChild(this.el(doc, "div", "zs-card-desc zs-acp-desc",
			"Any agent that speaks the Agent Client Protocol can answer here. Add the command and arguments its own documentation gives, or fill them from the ACP registry. The agent must be installed, unless npx or uvx fetches it, and signed in with its own CLI."));
		let list = this.el(doc, "div", "zs-acp-list");
		section.appendChild(list);

		let renderAgents = () => {
			list.textContent = "";
			// An agent written into the pref while Zotero runs is registered only at the next start.
			for (let config of this.acpAgents().filter(config => this.BACKENDS[this.acpAgentKey(config.id)])) {
				list.appendChild(this.buildAcpAgentCard(doc, config, changed));
			}
		};
		let changed = () => {
			renderAgents();
			onChange();
		};

		let name = doc.createElement("input");
		name.type = "text";
		name.className = "zs-field";
		name.placeholder = "e.g. OpenCode";
		let command = doc.createElement("input");
		command.type = "text";
		command.className = "zs-field";
		command.placeholder = "e.g. opencode, or /full/path/to/agent";
		let args = this.el(doc, "textarea", "zs-textarea");
		args.rows = 3;
		args.placeholder = "One argument per line, e.g.\nacp";
		let error = this.el(doc, "div", "zs-acp-error");
		error.hidden = true;

		let registry = this.buildAcpRegistryPicker(doc, { name, command, args });

		let add = this.el(doc, "button", "zs-button zs-acp-add-button", "Add agent");
		add.type = "button";
		add.addEventListener("click", () => {
			let result = this.addAcpAgent({ name: name.value, command: command.value, args: args.value });
			if (result.error) {
				error.textContent = result.error;
				error.hidden = false;
				return;
			}
			name.value = "";
			command.value = "";
			args.value = "";
			error.hidden = true;
			registry.clearDetail();
			changed();
		});

		let form = this.el(doc, "div", "zs-acp-add");
		form.append(
			this.el(doc, "div", "zs-acp-add-title", "Add an ACP agent"),
			registry,
			this.row(doc, "Name", name),
			this.row(doc, "Command", command, "The ACP server command, a name on PATH or a full path."),
			this.row(doc, "Arguments", args, "One argument per line, as the agent's own documentation lists them."),
		);
		let buttons = this.el(doc, "div", "zs-button-row");
		buttons.appendChild(add);
		form.append(buttons, error);
		section.appendChild(form);

		renderAgents();
		return section;
	},

	// Fills the add form from the official registry. Nothing is installed or started here:
	// the reader reviews the form and adds the agent, and the detail says what that runs.
	buildAcpRegistryPicker(doc, fields) {
		let registry = this.el(doc, "div", "zs-acp-registry");
		let browse = this.el(doc, "button", "zs-button zs-acp-browse", "Browse the ACP registry");
		browse.type = "button";
		let note = this.el(doc, "div", "zs-row-hint zs-acp-registry-note",
			"Fetch the official registry and fill the form with an agent's command and arguments.");
		note.setAttribute("role", "status");
		note.setAttribute("aria-live", "polite");
		let choice = this.el(doc, "div", "zs-acp-registry-choice");
		let detail = this.el(doc, "div", "zs-acp-registry-detail");
		detail.hidden = true;
		registry.append(browse, note, choice, detail);
		registry.clearDetail = () => {
			detail.textContent = "";
			detail.hidden = true;
		};

		let line = (...parts) => {
			let el = this.el(doc, "div");
			el.append(...parts.map(part => (typeof part === "string" ? part : this.el(doc, "code", null, part.code))));
			detail.appendChild(el);
		};
		let fill = (preset) => {
			registry.clearDetail();
			fields.name.value = preset.name;
			fields.args.value = preset.args.join("\n");
			if (preset.source === "binary") {
				// The reader installs it, so the Command field keeps what they typed.
				line("Download ", { code: preset.archive });
				if (preset.sha256) {
					line("SHA-256 ", { code: preset.sha256 });
				}
				line("Then set Command to the full path of ", { code: preset.cmd }, " once you have extracted it.");
			}
			else {
				fields.command.value = preset.command;
				line({ code: preset.package }, " comes from " + preset.source +
					". Add agent downloads it and starts it now, with your account's permissions.");
			}
			let about = [preset.repository && "Repository: " + preset.repository, preset.license && "License: " + preset.license]
				.filter(Boolean);
			if (about.length) {
				line(about.join(" · "));
			}
			detail.hidden = false;
		};

		browse.addEventListener("click", async () => {
			choice.textContent = "";
			registry.clearDetail();
			browse.disabled = true;
			browse.textContent = "Loading…";
			note.textContent = "Reading the ACP registry…";
			try {
				let { presets, listed } = await this.fetchAcpRegistryPresets();
				if (!presets.length) {
					note.textContent = "None of the registry's " + listed + " agents can be added on this platform.";
					return;
				}
				// No entry is preselected: picking one is the reader's choice, not the registry's order.
				let use = this.el(doc, "button", "zs-button zs-acp-use", "Use this agent");
				use.type = "button";
				use.disabled = true;
				let picker = this.select(doc, [["", "Choose an agent…"], ...presets.map((preset, i) =>
					[String(i), preset.name + "  (" + preset.source + ")"])], "", value => { use.disabled = !value; });
				picker.options[0].disabled = true;
				use.addEventListener("click", () => fill(presets[picker.selectedIndex - 1]));
				choice.append(picker, use);
				note.textContent = presets.length === listed
					? "Pick an agent, then review its command and arguments."
					: "Pick an agent, then review its command and arguments. " + (listed - presets.length) + " of the registry's " +
						listed + " agents are left out: they have no build for this platform, or need environment variables Zusia does not set.";
			}
			catch (e) {
				note.textContent = "Could not read the ACP registry: " + e.message;
			}
			finally {
				browse.disabled = false;
				browse.textContent = "Browse the ACP registry";
			}
		});
		return registry;
	},

	buildAcpAgentCard(doc, config, changed) {
		let key = this.acpAgentKey(config.id);
		let { label } = this.BACKENDS[key];
		let { details, status, body } = this.agentCard(doc, key, "Checking…");
		body.appendChild(this.row(doc, "Command", this.el(doc, "code", "zs-acp-command", this.acpCommandLine(config))));

		let model = this.select(doc, this.modelSelectOptions(key), this.getModel(key),
			value => this.setPref(key + ".model", value));
		body.appendChild(this.row(doc, "Model", model));
		let hint = this.el(doc, "div", "zs-row-hint");
		hint.setAttribute("role", "status");
		hint.setAttribute("aria-live", "polite");
		let reason = this.el(doc, "span", "zs-acp-model-error");
		let again = this.el(doc, "button", "zs-button zs-acp-retry", "Try again");
		again.type = "button";
		body.appendChild(hint);
		let showModels = () => {
			let { models, error } = this.acpModelEntry(key);
			model.refill(this.modelSelectOptions(key), this.getModel(key));
			hint.hidden = !!models;
			if (!error) {
				hint.textContent = "Loading the model list…";
				return;
			}
			reason.textContent = "Models could not be loaded. " + error;
			// Cut at three lines by the stylesheet, so the whole error is the tooltip.
			reason.title = error;
			hint.replaceChildren(reason, again);
		};
		let listModels = (retry) => {
			this.loadLiveModels(key, { retry }).then(() => {
				// The agent may have been removed, or Settings closed, while it listed its models.
				if (this.BACKENDS[key] && model.isConnected) {
					showModels();
				}
			});
			showModels();
		};
		// Building the card starts nothing, and opening it asks without retrying: an agent that
		// is not signed in, or an npx one offline, would otherwise start again on every visit to
		// Settings and every Add or Remove, which rebuild the cards. A failure stays until Try again.
		showModels();
		details.addEventListener("toggle", () => {
			if (details.open) {
				listModels(false);
			}
		});
		again.addEventListener("click", () => listModels(true));
		body.appendChild(this.effortRow(doc, key));
		let background = this.switchControl(doc, !!config.background, value => this.setAcpAgentBackground(key, value));
		// A switch is a button, which the row's <label> does not name.
		background.setAttribute("aria-label", "Background memory");
		body.appendChild(this.row(doc, "Background memory", background,
			"Runs the study-memory calls through this agent, in the background, with its own tools and permission settings. Off until you turn it on."));

		let signIn = this.el(doc, "button", "zs-button zs-acp-signin", "Sign in");
		signIn.type = "button";
		let note = this.el(doc, "div", "zs-row-hint");
		note.setAttribute("role", "status");
		note.setAttribute("aria-live", "polite");
		signIn.addEventListener("click", async () => {
			signIn.disabled = true;
			note.textContent = "Asking " + label + " to sign in…";
			let { error } = await this.acpAuthenticate(key);
			signIn.disabled = false;
			// Only the first sign-in method is ever used, so the others are not named.
			note.textContent = error || "Sign-in step sent to " + label + ".";
			// A list that failed for want of a sign-in is kept until asked again, in this card and
			// in the menu, so ask once now, unless the agent was removed while it signed in.
			if (!error && this.BACKENDS[key]) {
				listModels(true);
			}
		});
		let remove = this.el(doc, "button", "zs-button zs-acp-remove", "Remove");
		remove.type = "button";
		remove.addEventListener("click", () => {
			this.removeAcpAgent(key);
			changed();
		});
		let actions = this.el(doc, "div", "zs-button-row");
		actions.append(signIn, remove);
		let wrap = this.el(doc, "div", "zs-acp-signin-wrap");
		wrap.append(actions, note);
		body.appendChild(wrap);

		this.findBinary(key).then((found) => {
			details.dataset.found = "true";
			status.textContent = found;
			status.title = found;
		}, (e) => {
			details.dataset.found = "false";
			// On Windows an npm agent whose .cmd shim Zusia does not know is found and refused:
			// installed, yet it cannot start.
			status.textContent = e.notFound ? "Not found" : "Cannot start";
			status.title = e.message;
		});
		return details;
	},

	buildChatCard(doc) {
		let card = this.card(doc, "Chat", "Quick prompts appear as buttons above the message box.");

		let languageSelect = this.select(doc,
			this.LANGUAGES.map(language => [language, language || "Same as my question"]),
			this.getLanguage(), value => this.setPref("language", value));
		card.body.appendChild(this.row(doc, "Where the chat is",
			this.segmented(doc, [["left", "Left"], ["right", "Right"], ["pane", "Item pane"]], this.placement(), v => this.setPlacement(v)),
			"Left or Right: its own panel at that edge of the window, beside the library and the reader. Item pane: a section among Zotero's item details."));
		card.body.appendChild(this.row(doc, "Answer language", languageSelect,
			"The assistants answer in this language whatever language you write in."));
		card.body.appendChild(this.row(doc, "Send the paper's full text",
			this.switchControl(doc, this.sendingFullText(), v => this.setPref("fullText", v)),
			"The text Zotero extracts from the PDF, EPUB or snapshot goes to the assistant on your computer, " +
			"so answers come from the paper and not just its abstract. Off: of the paper, only the metadata, abstract and your annotations go. " +
			"What you write or attach, the chat and the reading memory still go with each question, and an earlier answer can quote the paper: start a new chat, and reset the memory, to leave those out."));
		card.body.appendChild(this.row(doc, "Track reading progress",
			this.switchControl(doc, this.trackingReading(), v => this.setPref("trackReading", v)),
			"Zusia notes the pages you turn to in Zotero's reader, so the assistant knows where you are and what " +
			"you have read. Kept in the paper's folder on this computer."));

		let prompts = this.getPrompts();
		let list = this.el(doc, "div", "zs-prompt-list");
		let save = () => this.savePrompts(prompts);
		let draw = () => {
			list.textContent = "";
			prompts.forEach((entry, index) => {
				let row = this.el(doc, "div", "zs-prompt-row");
				let label = doc.createElement("input");
				label.type = "text";
				label.className = "zs-field";
				label.placeholder = "Label";
				label.value = entry.label || "";
				label.addEventListener("input", () => {
					entry.label = label.value;
					save();
				});
				let text = this.el(doc, "textarea", "zs-textarea zs-autogrow");
				text.rows = 1;
				text.placeholder = "Prompt sent when the button is clicked";
				text.value = entry.prompt;
				text.addEventListener("input", () => {
					entry.prompt = text.value;
					save();
					this.autoGrow(text);
				});
				doc.defaultView.setTimeout(() => this.autoGrow(text), 0);
				let move = (delta) => {
					let [moved] = prompts.splice(index, 1);
					prompts.splice(index + delta, 0, moved);
					save();
					draw();
				};
				let tools = this.el(doc, "div", "zs-prompt-tools");
				let up = this.iconButton(doc, "", "Move up", "up", () => move(-1));
				up.disabled = index === 0;
				let down = this.iconButton(doc, "", "Move down", "down", () => move(1));
				down.disabled = index === prompts.length - 1;
				let remove = this.iconButton(doc, "", "Remove", "remove", () => {
					prompts.splice(index, 1);
					save();
					draw();
				});
				tools.append(up, down, remove);
				row.append(label, text, tools);
				list.appendChild(row);
			});
		};
		draw();
		let buttons = this.el(doc, "div", "zs-button-row");
		let add = this.el(doc, "button", "zs-button", "Add prompt");
		add.type = "button";
		add.addEventListener("click", () => {
			prompts.push({ label: "", prompt: "" });
			save();
			draw();
			list.lastElementChild?.querySelector("input")?.focus();
		});
		let reset = this.el(doc, "button", "zs-button", "Restore defaults");
		reset.type = "button";
		reset.addEventListener("click", () => {
			prompts = this.DEFAULT_PROMPTS.map(p => Object.assign({}, p));
			save();
			draw();
		});
		buttons.append(add, reset);
		card.body.appendChild(this.row(doc, "Quick prompts", [list, buttons], null, { stack: true }));

		let explain = this.el(doc, "textarea", "zs-textarea");
		explain.rows = 3;
		explain.value = this.getExplainPrompt();
		explain.addEventListener("input", () => this.setPref("explainPrompt", explain.value));
		let restore = this.el(doc, "button", "zs-button", "Restore default");
		restore.type = "button";
		restore.addEventListener("click", () => {
			this.setPref("explainPrompt", "");
			explain.value = this.DEFAULT_EXPLAIN_PROMPT;
		});
		let restoreRow = this.el(doc, "div", "zs-button-row");
		restoreRow.appendChild(restore);
		card.body.appendChild(this.row(doc, "“Explain better” request", [explain, restoreRow],
			"Sent when you click Explain better under an answer.", { stack: true }));

		let shown = this.getModeButtons();
		for (let [id, mode] of Object.entries(this.MODES)) {
			card.body.appendChild(this.row(doc, "“" + mode.label + "” button",
				this.switchControl(doc, shown[id], (on) => {
					shown[id] = on;
					this.setPref("modeButtons", JSON.stringify(shown));
				}),
				(id === "drawing"
					? "Shows a Drawing button in the message box. When it is on, answers include a drawing."
					: "Shows a LaTeX button in the message box. When it is on, answers write the maths out in displayed LaTeX equations.") +
				" Shortcut: " + this.shortcutLabel(mode.key) + "."));
		}
		return card;
	},

	buildAppearanceCard(doc, prefsRoot) {
		let card = this.card(doc, "Appearance", "Colours follow Zotero's light and dark themes.");
		let appearance = this.getAppearance();
		let glassRows = [];
		let imageRows = [];
		let glowRows = [];
		let update = (changes) => {
			appearance = Object.assign({}, appearance, changes);
			this.saveAppearance(appearance);
			this.applyAppearance(prefsRoot, appearance);
			this.markAccent(swatches, appearance.accent);
			glassRows.forEach(row => (row.hidden = appearance.style !== "glass"));
			glowRows.forEach(row => (row.hidden = appearance.style !== "glass" || !appearance.glow));
			imageRows.forEach(row => (row.hidden = !appearance.background));
			preview.style.backgroundImage = appearance.background
				? "url(\"" + this.backgroundURL(appearance.background) + "\")" : "";
			preview.hidden = !appearance.background;
			removeImage.disabled = !appearance.background;
			// Corners follow the style until one is picked, so show the effective choice.
			corners.querySelectorAll("button").forEach((button, i) => button.setAttribute("aria-checked",
				String(["square", "rounded", "round"][i] === prefsRoot.dataset.corners)));
		};

		let swatches = this.accentSwatches(doc, accent => update({ accent }));
		let custom = this.el(doc, "label", "zs-swatch zs-swatch-custom");
		custom.title = "Custom colour";
		let picker = doc.createElement("input");
		picker.type = "color";
		picker.value = appearance.accent || this.ZOTERO_ACCENT;
		picker.setAttribute("aria-label", "Custom colour");
		picker.addEventListener("input", () => update({ accent: picker.value }));
		custom.appendChild(picker);
		swatches.appendChild(custom);

		// Background image: a thumbnail with Choose and Remove.
		let preview = this.el(doc, "span", "zs-bg-preview");
		let chooseImage = this.el(doc, "button", "zs-button", "Choose image…");
		chooseImage.type = "button";
		let imageError = this.el(doc, "div", "zs-bg-error");
		imageError.setAttribute("role", "status");
		imageError.hidden = true;
		chooseImage.addEventListener("click", async () => {
			imageError.hidden = true;
			try {
				let name = await this.pickBackground(doc.defaultView);
				if (name) {
					let old = appearance.background;
					update({ background: name });
					await this.removeBackgroundFile(old);
				}
			}
			catch (e) {
				this.logError("pickBackground", e);
				imageError.textContent = String((e && e.message) || e);
				imageError.hidden = false;
			}
		});
		let removeImage = this.el(doc, "button", "zs-button", "Remove");
		removeImage.type = "button";
		removeImage.addEventListener("click", async () => {
			let old = appearance.background;
			update({ background: "" });
			await this.removeBackgroundFile(old);
		});
		let imageControls = this.el(doc, "div", "zs-button-row");
		imageControls.append(preview, chooseImage, removeImage);

		let corners = this.segmented(doc, [["square", "Square"], ["rounded", "Rounded"], ["round", "Round"]],
			"", v => update({ corners: v }));

		let row = (...args) => this.row(doc, ...args);
		let slider = (key, min, max, unit) => this.range(doc, { min, max, value: appearance[key], unit }, v => update({ [key]: v }));
		imageRows.push(
			row("Image visibility", slider("imageVisibility", 0, 100, "%"), "Lower values fade the image into the pane so text stays readable."),
			row("Image blur", slider("imageBlur", 0, 20, "px")),
		);
		glassRows.push(
			row("Glass opacity", slider("glassOpacity", 10, 95, "%"), "How solid messages and the message box are."),
			row("Glass blur", slider("glassBlur", 0, 40, "px"), "How much the message box and menus blur what is behind them."),
			row("Background glow", this.switchControl(doc, appearance.glow, v => update({ glow: v }))),
		);
		glowRows.push(row("Glow intensity", slider("glowStrength", 0, 100, "%")));

		let layouts = this.tiles(doc, Object.entries(this.LAYOUTS).map(([value, l]) => ({ value, label: l.label, icon: l.icon })),
			appearance.layout, (v) => {
				update(this.layoutLook(v, appearance));
				// A layout sets several of the rows below, which only show the new values when drawn again.
				card.replaceWith(this.buildAppearanceCard(doc, prefsRoot));
			});
		for (let tile of layouts.querySelectorAll(".zs-tile")) {
			let { label, hint } = this.LAYOUTS[tile.dataset.value];
			tile.title = label + ": " + hint;
		}
		card.body.append(
			row("Layout", layouts, this.LAYOUTS[appearance.layout].label + ": " + this.LAYOUTS[appearance.layout].hint +
				" Choosing a layout also sets the style, buddy, pattern, spacing and labels below, which you can then change one by one.",
			{ stack: true }),
			row("Style", this.segmented(doc, [["glass", "Glass"], ["flat", "Flat"]], appearance.style, v => update({ style: v }))),
			row("Buddy", this.tiles(doc, Object.entries(this.MASCOTS).map(([value, m]) => ({ value, label: m.label, icon: m.icon || "none" })),
				appearance.mascot, v => update({ mascot: v })), null, { stack: true }),
			row("Pattern", this.tiles(doc, Object.entries(this.PATTERNS).map(([value, p]) => ({ value, label: p.label, icon: p.icon })),
				appearance.pattern, v => update({ pattern: v })), null, { stack: true }),
			row("Button labels", this.segmented(doc, [["icons", "Icons only"], ["text", "Icons + text"]], appearance.labels, v => update({ labels: v }))),
			row("Accent colour", swatches, "Used for the send button, links, theorem boxes and drawings."),
			row("Background image", [imageControls, imageError], "Shown behind the chat."),
			...imageRows,
			...glassRows,
			...glowRows,
			row("Corners", corners),
			row("Spacing", this.segmented(doc, [["compact", "Compact"], ["comfortable", "Comfortable"], ["roomy", "Roomy"]], appearance.density, v => update({ density: v }))),
			row("Font", this.segmented(doc, Object.entries(this.FONTS), appearance.font, v => update({ font: v }))),
			row("Your messages", this.segmented(doc, [["neutral", "Neutral"], ["accent", "Tinted"]], appearance.bubble, v => update({ bubble: v }))),
			row("Text size", this.segmented(doc, [["small", "Small"], ["default", "Default"], ["large", "Large"]], appearance.size, v => update({ size: v }))),
		);
		update({});
		return card;
	},

	buildBehaviourCard(doc) {
		let card = this.card(doc, "Behaviour", "How answers are written and how the chat behaves.");
		let behaviour = this.getBehaviour();
		let update = (changes) => {
			behaviour = Object.assign({}, behaviour, changes);
			this.saveBehaviour(behaviour);
		};
		let row = (...args) => this.row(doc, ...args);
		let tilesFor = key => this.tiles(doc,
			Object.entries(this.BEHAVIOUR[key]).map(([value, o]) => ({ value, label: o.label, icon: o.icon })),
			behaviour[key], v => update({ [key]: v }));
		let custom = this.el(doc, "textarea", "zs-textarea");
		custom.rows = 6;
		custom.maxLength = this.CUSTOM_PROMPT_CHARS;
		custom.placeholder = "e.g. Use SI units. Relate ideas to linear algebra.";
		custom.value = behaviour.custom || this.PERSONAS.colleague.text;
		custom.addEventListener("input", () => update({ custom: this.customFor(custom.value) }));
		custom.addEventListener("blur", () => {
			if (!custom.value.trim()) {
				custom.value = this.PERSONAS.colleague.text;
			}
		});
		let toggle = key => this.switchControl(doc, behaviour[key], v => update({ [key]: v }));
		card.body.append(
			row("Answer length", tilesFor("length"), null, { stack: true }),
			row("Level", tilesFor("level"), null, { stack: true }),
			row("Tone", tilesFor("tone"), null, { stack: true }),
			row("System prompt", custom, "How Zusia talks to you. Your text replaces the default voice and wins over " +
				"the presets above, while page citations and the safety rules stay; empty it to go back to the default. " +
				"A change starts a fresh assistant session, with the chat carried over.", { stack: true }),
			row("Send with", this.segmented(doc, [["enter", "Enter"], ["mod-enter", "⌘/Ctrl + Enter"]], behaviour.sendKey, v => update({ sendKey: v }))),
			row("Follow the answer", toggle("autoScroll"), "Scroll along while the answer is written."),
			row("Thinking steps", toggle("showSteps"), "Show what the assistant read and searched."),
			row("Quick prompts", toggle("showQuick")),
		);
		return card;
	},

	buildTroubleshootingCard(doc) {
		let card = this.card(doc, "Troubleshooting",
			"Conversations are stored per paper in the data folder. The debug log records what the sidebar ran and any errors.");
		let folder = this.el(doc, "button", "zs-button", "Show data folder");
		folder.type = "button";
		folder.addEventListener("click", async () => {
			await Zotero.File.createDirectoryIfMissingAsync(this.getDataDir());
			Zotero.File.reveal(this.getDataDir());
		});
		let logButton = this.el(doc, "button", "zs-button", "Open debug log");
		logButton.type = "button";
		logButton.addEventListener("click", () => Zotero.launchFile(this.getLogPath()));
		let setup = this.el(doc, "button", "zs-button", "Run setup again");
		setup.type = "button";
		setup.addEventListener("click", () => this.setPref("onboarded", false));
		let buttons = this.el(doc, "div", "zs-button-row");
		buttons.append(folder, logButton, setup);
		card.body.appendChild(this.row(doc, "Files", buttons));
		let rebuild = this.el(doc, "button", "zs-button", "Rebuild reading map");
		rebuild.type = "button";
		let rebuildRow = this.row(doc, "Reading map", rebuild,
			"Page numbers, sections and the book's text files are worked out again on each paper's next question.");
		rebuild.addEventListener("click", () => {
			rebuild.disabled = true;
			let hint = rebuildRow.querySelector(".zs-row-hint");
			this.rebuildReadingMaps().then((count) => {
				rebuild.disabled = false;
				hint.textContent = count
					? count + (count > 1 ? " reading maps" : " reading map") + " will be rebuilt on the next question."
					: "No reading map was built yet.";
			}, (e) => {
				this.logError("rebuildReadingMaps", e);
				rebuild.disabled = false;
				hint.textContent = "Could not rebuild: " + ((e && e.message) || e);
			});
		});
		card.body.appendChild(rebuildRow);
		return card;
	},
});
