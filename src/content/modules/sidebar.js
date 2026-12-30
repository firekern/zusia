"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Sidebar UI
	// ---------------------------------------------------------------------

	renderSkeleton(doc, body) {
		body.textContent = "";

		let root = this.el(doc, "div", "zs-root");
		// Background image, veil and glow, behind everything else (see .zs-backdrop).
		let backdrop = this.el(doc, "div", "zs-backdrop");
		backdrop.setAttribute("aria-hidden", "true");
		backdrop.appendChild(this.el(doc, "div", "zs-backdrop-image"));
		root.appendChild(backdrop);
		this.applyAppearance(root);

		let header = this.el(doc, "div", "zs-header");
		let moreButton = this.iconButton(doc, "zs-header-more", "More", "more", () => this.openHeaderMenu(root, moreButton));
		header.append(
			this.svgIcon(doc, this.MASCOTS[this.getAppearance().mascot].header, "zs-header-icon"),
			this.el(doc, "span", "zs-header-title", "Paper chat"),
			// The paper's title stands in for Zotero's title bar, which the chat view hides.
			this.el(doc, "span", "zs-header-paper"),
			this.iconButton(doc, "zs-clarifications", "Clarifications of highlighted text", "clarifications",
				() => this.openClarifications(root).catch(e => this.logError("openClarifications", e))),
			this.iconButton(doc, "zs-search", "Search all chats", "search", () => this.openSearchMenu(root)),
			this.iconButton(doc, "zs-history", "Previous chats", "history", () => this.openHistoryMenu(root)),
			this.iconButton(doc, "zs-new-chat", "New chat", "newChat", () => this.newChat(root)),
			this.iconButton(doc, "zs-open-settings", "Settings", "settings", () => this.openSettings()),
			this.iconButton(doc, "zs-view-chat", "Fill the side pane with the chat", "expand", () => {
				this.setView(doc, "chat");
				root.querySelector(".zs-input")?.focus();
			}),
			this.iconButton(doc, "zs-view-details", "Back to the item details", "collapse", () => {
				this.setView(doc, "details");
				root.closest("item-details")?.scrollToPane?.(this.paneID, "instant");
			}),
			this.iconButton(doc, "zs-dock-hide", "Hide Zusia (" + this.shortcutLabel(this.DOCK_KEY) + ")", "dock", () => this.setDockOpen(false)),
			moreButton,
		);
		// The Rich layout writes these beside the icons.
		for (let [name, label] of Object.entries({ search: "Search", history: "History", "new-chat": "New chat" })) {
			header.querySelector(".zs-" + name).dataset.label = label;
		}

		let paperCard = this.el(doc, "div", "zs-paper-card");
		paperCard.hidden = true;
		this.asButton(paperCard, () => this.openMemory(root).catch(e => this.logError("openMemory", e)));

		let log = this.el(doc, "div", "zs-log");
		log.appendChild(this.el(doc, "div", "zs-notice", "Loading…"));
		let logWrap = this.el(doc, "div", "zs-log-wrap");
		let jump = this.iconButton(doc, "zs-jump", "Scroll to latest", "jump", () => {
			log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
		});
		jump.hidden = true;
		log.addEventListener("scroll", () => {
			this.trackPin(log);
			this.updateJump(root);
		});
		this.watchCopy(doc);
		// Refit formulas and tables when the pane is resized or the maths font arrives.
		let win = doc.defaultView;
		if (doc.fonts && doc.fonts.addEventListener) {
			this.watchFonts(doc);
			doc.fonts.ready.then(() => log.isConnected && this.fitWideContent(log, { fresh: true }));
		}
		if (win && win.ResizeObserver) {
			let pendingFit = null;
			let lastWidth = 0;
			// Of the conversation and of each message in it: the room changes when the pane or
			// the message box does, a message's height when the maths font arrives, a drawing
			// gets its size or a formula is refitted.
			let sizes = new win.ResizeObserver((entries) => {
				let own = entries.find(entry => entry.target === log);
				let width = own ? Math.round(own.contentRect.width) : lastWidth;
				if (width !== lastWidth) {
					lastWidth = width;
					win.cancelAnimationFrame(pendingFit);
					pendingFit = win.requestAnimationFrame(() => this.fitWideContent(log));
				}
				// An answer being written follows Settings → Follow the answer instead (ask.js).
				if (this._pins.get(log)?.pinned && !log.querySelector(".zs-live")) {
					this.scrollToEnd(log);
				}
				// No scroll event says that the end moved away, or came back.
				this.updateJump(root);
			});
			sizes.observe(log);
			new win.MutationObserver((records) => {
				for (let record of records) {
					for (let node of record.addedNodes) {
						if (node.nodeType === node.ELEMENT_NODE) {
							sizes.observe(node);
						}
					}
					for (let node of record.removedNodes) {
						if (node.nodeType === node.ELEMENT_NODE) {
							sizes.unobserve(node);
						}
					}
				}
			}).observe(log, { childList: true });
		}
		let back = this.ghostButton(doc, "zs-back", "back", "Back", () => {
			this.goBack(root);
			// An answer rendered again took the reference with it, and hidden, this button
			// would leave the keyboard nowhere.
			if (back.hidden && doc.activeElement === back) {
				input.focus();
			}
		});
		back.hidden = true;
		let follow = (event) => {
			let ref = event.target.closest(".zs-ref-ok");
			if (!ref) {
				return;
			}
			event.preventDefault();
			// Only the place reached now glows, which is also how it is found here.
			log.querySelectorAll(".zs-flash").forEach(node => node.classList.remove("zs-flash"));
			this.followRef(root, ref);
			// The focus goes with the eye: left on the reference, the next Tab would scroll back to it.
			let place = log.querySelector(".zs-flash");
			place.tabIndex = -1;
			place.focus({ preventScroll: true });
		};
		log.addEventListener("click", follow);
		log.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				follow(event);
			}
		});
		logWrap.append(log, jump, back);

		let quick = this.el(doc, "div", "zs-quick");

		let composer = this.el(doc, "div", "zs-composer");
		let input = this.el(doc, "textarea", "zs-input");
		input.rows = 2;
		input.disabled = true;
		composer.addEventListener("mousedown", (event) => {
			if (event.target === composer) {
				event.preventDefault();
				input.focus();
			}
		});

		let controls = this.el(doc, "div", "zs-controls");
		let attachButton = this.iconButton(doc, "zs-attach", "Add an image or screenshot (" + this.shortcutLabel(this.ATTACH_KEY) + ")", "attach", () => this.openAttachMenu(root, attachButton));
		let modelButton = this.ghostButton(doc, "zs-model-btn", null, "", () => this.openModelMenu(root, modelButton), { chevron: true });
		modelButton.title = "Assistant and model";
		let effortButton = this.ghostButton(doc, "zs-effort-btn", "effort", "", () => this.openEffortMenu(root, effortButton), { chevron: true });
		effortButton.title = "Reasoning effort";
		let send = this.iconButton(doc, "zs-send", "Send (" + this.sendKeyLabel() + ")", "send", () => this.sendOrStop(root));
		send.className = "zs-send";
		send.disabled = true;
		let modeButtons = Object.entries(this.MODES).map(([id, mode]) => {
			let button = this.ghostButton(doc, "zs-mode zs-mode-" + id, mode.icon, mode.label, () => {
				this.setPref("mode." + id, !this.isModeOn(id));
				this.updateControls(root);
			});
			button.dataset.mode = id;
			button.title = mode.title + " (" + this.shortcutLabel(mode.key) + ")";
			return button;
		});
		controls.append(attachButton, ...modeButtons, modelButton, effortButton, this.el(doc, "span", "zs-spacer"), send);

		let context = this.el(doc, "div", "zs-context");
		context.hidden = true;
		let attachments = this.el(doc, "div", "zs-attachments");
		attachments.hidden = true;
		let runtime = this.el(doc, "div", "zs-api-runtime");
		runtime.hidden = true;
		let state = this.el(doc, "details");
		state.append(this.el(doc, "summary"), this.el(doc, "div", "zs-api-runtime-detail"));
		let refresh = this.iconButton(doc, "zs-api-runtime-refresh", "Refresh model status", "retry", () => {
			refresh.disabled = true;
			this.refreshAPIRuntime(this.getBackend(), { force: true }).finally(() => { refresh.disabled = false; });
		});
		runtime.append(state, refresh);
		composer.append(context, runtime, attachments, input, controls);
		// Outside the log, which every render empties, and instead of making the log itself a
		// live region: an answer being written would be read out token by token.
		let announcer = this.el(doc, "div", "zs-announcer");
		announcer.setAttribute("role", "status");
		announcer.setAttribute("aria-live", "polite");
		root.append(header, paperCard, logWrap, quick, composer, announcer);
		root.addEventListener("keydown", event => this.handleShortcut(root, event));
		// A sheet or the wizard lies over the chat and needs room even when the chat is
		// short. Marked with a class, since Zotero 7's Gecko has no :has() to ask with.
		if (win && win.MutationObserver) {
			new win.MutationObserver(() => {
				root.classList.toggle("zs-overlaid", !!root.querySelector(":scope > .zs-panel, :scope > .zs-wizard"));
			}).observe(root, { childList: true });
		}
		body.appendChild(root);

		this.updateControls(root);
		this.renderQuickPrompts(root, quick);
		this.checkInstalledBackends(root);
		if (!this.getPref("onboarded")) {
			this.showWizard(root);
		}
	},

	updateControls(root) {
		let backend = this.getBackend();
		let info = this.BACKENDS[backend];
		let model = this.getModel(backend);
		let effort = this.getEffort(backend);
		if (root._installed) {
			for (let key of Object.keys(this.BACKENDS).filter(key => this.isAPIBackend(key))) {
				root._installed[key] = this.getModel(key) ? this.getAPIConfig(key).baseURL : null;
			}
		}
		let modelButton = root.querySelector(".zs-model-btn");
		if (modelButton) {
			let full = model ? info.label + " · " + this.modelLabel(backend, model) : info.label;
			// Long model names drop the assistant prefix, as Beaver drops the vendor name.
			modelButton.setLabel(full.length > 22 && model ? this.modelLabel(backend, model) : full);
			modelButton.title = full + " — choose assistant and model";
		}
		let effortButton = root.querySelector(".zs-effort-btn");
		if (effortButton) {
			let choice = this.isAPIBackend(backend) ? this.apiReasoningChoices(backend).find(c => c.id === effort) : this.EFFORTS[effort];
			effortButton.setLabel(choice?.label || "Provider default");
			effortButton.hidden = this.isAPIBackend(backend) && !this.getAPIConfig(backend).reasoning;
		}
		let shown = this.getModeButtons();
		for (let button of root.querySelectorAll(".zs-mode")) {
			let id = button.dataset.mode;
			button.hidden = !shown[id];
			button.setAttribute("aria-pressed", String(this.isModeOn(id)));
		}
		let input = root.querySelector(".zs-input");
		if (input) {
			let modelName = model ? this.modelLabel(backend, model) : "";
			input.placeholder = "Ask " + (modelName || info.label) + " about this paper…";
		}
		root.querySelector(".zs-menu")?.refresh?.();
		this.renderAPIRuntime(root);
	},

	async checkInstalledBackends(root) {
		root._installed = root._installed || {};
		root._refused = {};
		// Each search walks PATH, and the chat is drawn again for every item selected.
		await Promise.all(Object.keys(this.BACKENDS).map(async (key) => {
			root._installed[key] = await this.probeBinary(key, root._refused);
		}));
		root.querySelector(".zs-menu")?.refresh?.();
	},

	// The program's path, or an API's URL, or null when there is none to use. A program that
	// is there but refused (an npm .cmd on Windows) is not missing: why goes into `refused`.
	async probeBinary(key, refused = {}) {
		try {
			if (this.isAPIBackend(key)) return this.getModel(key) ? this.normalizeAPIURL(this.getAPIConfig(key).baseURL) : null;
			return await this.findBinary(key);
		}
		catch (e) {
			if (!e.notFound) {
				refused[key] = e.message;
			}
			return null;
		}
	},

	openModelMenu(root, anchor) {
		let doc = root.ownerDocument;
		let expanded = new Set([this.getBackend()]);
		// An API assistant is optional: it is listed once it is set up in Settings,
		// where a CLI that is missing is named so that it can be installed.
		let listed = key => !this.isAPIBackend(key) || this.getModel(key);
		let menu = this.openMenu(root, anchor, (menu) => {
			let current = this.getBackend();
			for (let [key, backend] of this.orderedBackends().filter(([key]) => listed(key))) {
				let installed = root._installed ? root._installed[key] : undefined;
				let open = expanded.has(key);
				this.menuSection(doc, menu, backend.fullName, {
					key,
					expanded: open,
					onToggle: () => {
						if (expanded.has(key)) {
							expanded.delete(key);
						}
						else {
							expanded.add(key);
							this.loadLiveModels(key);
						}
						menu.refresh();
					},
				});
				if (!open) {
					continue;
				}
				// A program that is not there offers no models, only the note saying so.
				let models = installed === null ? [] : this.getModels(key);
				for (let model of models) {
					this.menuItem(doc, menu, {
						key: key + "/" + model.id,
						label: model.label,
						desc: this.isAPIBackend(key) || !model.id ? model.desc : "",
						checked: key === current && model.id === this.getModel(key),
						onSelect: () => {
							if (this.isAPIBackend(key) && !model.id) { this.closeMenu(root); this.openSettings(); return; }
							if (this.isAPIBackend(key)) this.setAPIModel(key, model.id);
							else this.setPref(key + ".model", model.id);
							this.setPref("backend", key);
							this.closeMenu(root);
							this.updateControls(root);
						},
					});
				}
				// The one note under the section's models: why its program cannot run, or how its
				// list stands. Only Antigravity and the ACP agents keep how their listing went: an
				// API list that fails is only logged.
				let note = "";
				if (installed === null) {
					note = root._refused[key] || "Not installed. " + this.commandFixHint(key);
				}
				else if (key === "agy" || backend.kind === "acp") {
					let entry = key === "agy" ? { models: this._agyModels, error: this._agyModelsError } : this.acpModelEntry(key);
					note = entry.promise || (!entry.models && !entry.error) ? "Loading models…"
						: entry.error ? "Models could not be loaded. " + entry.error : "";
				}
				if (note) {
					// Cut at three lines by the stylesheet, so the whole note is the tooltip.
					menu.appendChild(this.el(doc, "div", "zs-menu-note", note)).title = note;
				}
			}
		});
		// Only an open section lists models, so only its assistant is asked, whatever its kind:
		// a folded one starts no agent and fetches no list. Each listing ends by refreshing every
		// chat's controls, and this menu with them.
		if (menu) {
			for (let key of [...expanded].filter(listed)) {
				this.loadLiveModels(key);
			}
		}
	},

	openEffortMenu(root, anchor) {
		let doc = root.ownerDocument;
		this.openMenu(root, anchor, (menu) => {
			let backend = this.getBackend();
			let current = this.getEffort(backend);
			this.menuSection(doc, menu, "Reasoning effort · " + this.BACKENDS[backend].label);
			let choices = this.isAPIBackend(backend) ? this.apiReasoningChoices(backend) : this.BACKENDS[backend].efforts.map(id => ({ id, ...this.EFFORTS[id] }));
			for (let choice of choices) {
				this.menuItem(doc, menu, {
					label: choice.label,
					desc: choice.desc,
					checked: choice.id === current,
					onSelect: () => {
						this.setPref(backend + ".effort", choice.id);
						this.closeMenu(root);
						this.updateControls(root);
					},
				});
			}
		});
	},

	renderQuickPrompts(root, quick) {
		let doc = root.ownerDocument;
		quick.textContent = "";
		for (let { label, prompt } of this.getPrompts()) {
			if (!prompt.trim()) {
				continue;
			}
			let pill = this.el(doc, "button", "zs-pill", label.trim() || prompt);
			pill.type = "button";
			pill.title = prompt;
			pill.addEventListener("click", () => this._views.get(root)?.send(prompt));
			quick.appendChild(pill);
		}
		quick.hidden = !quick.childElementCount;
		let view = this._views.get(root);
		if (view) {
			this.setBusy(view, this._pending.has(view.ctx.dir));
		}
	},

	// Going to the latest message holds the conversation there: what it shows may still
	// grow (see the size observer in renderSkeleton), and the end would move away.
	scrollToEnd(logEl) {
		logEl.scrollTop = logEl.scrollHeight;
		this._pins.set(logEl, { pinned: true, top: logEl.scrollTop });
	},

	// On every scroll. Content that grows leaves the position where it was, so being away
	// from the end says nothing: only moving up is someone going back to read.
	trackPin(logEl) {
		let pin = this._pins.get(logEl) || { pinned: true, top: 0 };
		let top = logEl.scrollTop;
		if (logEl.scrollHeight - top - logEl.clientHeight < 40) {
			pin.pinned = true;
		}
		else if (top < pin.top) {
			pin.pinned = false;
		}
		pin.top = top;
		this._pins.set(logEl, pin);
	},

	updateJump(root) {
		let log = root.querySelector(".zs-log");
		let jump = root.querySelector(".zs-jump");
		if (log && jump) {
			let below = log.scrollHeight - log.scrollTop - log.clientHeight;
			jump.hidden = below < 120;
			// The stylesheet fades the lines at an edge with more beyond it, so text is never
			// cut mid-letter there nor legible under the button.
			log.parentNode.classList.toggle("zs-more-below", below > 8);
			log.parentNode.classList.toggle("zs-more-above", log.scrollTop > 8);
		}
	},

	// Renders Markdown/LaTeX into `node`, falling back to plain text if the
	// renderer throws, so one odd answer cannot blank the whole conversation.
	renderRich(doc, node, text) {
		node.classList.add("zs-rich");
		try {
			this.renderMarkdown(doc, node, text);
		}
		catch (e) {
			this.logError("renderMarkdown", e);
			node.textContent = text;
			node.classList.add("zs-plain");
		}
	},

	// Puts a question back into the composer so it can be changed and sent again.
	editPrompt(view, text, images = []) {
		view.input.value = text;
		this.autoGrow(view.input);
		if (images.length) {
			this._staged.set(view.ctx.dir, images.map(path => ({ path, sent: true })));
			this.renderAttachments(view);
		}
		if (!this._pending.has(view.ctx.dir)) {
			view.root.querySelector(".zs-send").disabled = !this.canSend(view);
		}
		view.input.focus();
		view.input.setSelectionRange(text.length, text.length);
	},

	appendUser(view, text, images = [], modes = []) {
		let card = this.el(view.doc, "div", "zs-msg zs-user");
		card.dataset.text = text;
		card.images = images;
		if (images.length) {
			let strip = this.el(view.doc, "div", "zs-user-images");
			for (let path of images) {
				strip.appendChild(this.imageThumb(view.doc, path, {
					onOpen: () => Zotero.launchFile(path),
				}));
			}
			card.appendChild(strip);
		}
		if (text) {
			let body = this.el(view.doc, "div", "zs-user-text");
			try {
				this.renderInline(view.doc, body, text);
			}
			catch (e) {
				this.logError("renderInline", e);
				body.textContent = text;
			}
			card.appendChild(body);
		}
		let tags = modes.filter(id => this.MODES[id]);
		if (tags.length) {
			let row = this.el(view.doc, "div", "zs-user-modes");
			for (let id of tags) {
				let tag = this.el(view.doc, "span", "zs-user-mode");
				tag.append(this.svgIcon(view.doc, this.MODES[id].icon), this.el(view.doc, "span", null, this.MODES[id].label));
				row.appendChild(tag);
			}
			card.appendChild(row);
		}
		let edit = this.iconButton(view.doc, "zs-small zs-user-edit", "Edit and resend", "edit", (event) => {
			event.stopPropagation();
			this.editPrompt(view, text, images);
		});
		card.appendChild(edit);
		view.logEl.appendChild(card);
		if (card.scrollHeight > 150) {
			let fold = (clamped) => {
				card.classList.toggle("zs-clamped", clamped);
				card.title = clamped ? "Click to show the whole message" : "";
				toggle.title = clamped ? "Show the whole message" : "Show less";
				toggle.setAttribute("aria-expanded", String(!clamped));
			};
			// The card holds links and buttons, so it cannot be a button too: the keyboard gets one of its own.
			let toggle = this.iconButton(view.doc, "zs-small zs-user-expand", "Show the whole message", "chevron", (event) => {
				event.stopPropagation();
				fold(!card.classList.contains("zs-clamped"));
			});
			card.insertBefore(toggle, edit);
			card.addEventListener("click", () => {
				if (!view.doc.defaultView.getSelection().toString()) {
					fold(!card.classList.contains("zs-clamped"));
				}
			});
			fold(true);
		}
		this.scrollToEnd(view.logEl);
		return card;
	},

	appendError(view, text, { title, retry, expanded, recovery } = {}) {
		let { doc } = view;
		let card = this.el(doc, "div", "zs-msg zs-error");
		card.setAttribute("role", "alert");
		let head = this.el(doc, "button", "zs-error-head");
		head.type = "button";
		head.setAttribute("aria-expanded", "false");
		let icon = this.el(doc, "span", "zs-error-icon");
		icon.appendChild(this.svgIcon(doc, "alert"));
		head.append(icon, this.el(doc, "span", "zs-error-title", title || "Something went wrong"),
			this.svgIcon(doc, "chevronRight", "zs-error-chevron"));
		let details = this.el(doc, "div", "zs-error-details");
		details.appendChild(this.el(doc, "div", "zs-error-text", text));
		let actions = this.el(doc, "div", "zs-error-actions");
		if (recovery) actions.appendChild(this.ghostButton(doc, "zs-error-recovery", "settings", recovery.label, recovery.run));
		if (retry) {
			actions.appendChild(this.ghostButton(doc, "zs-error-retry", "retry", "Try again", retry));
		}
		let copy = this.ghostButton(doc, "", "copy", "Copy details", () => {
			Zotero.Utilities.Internal.copyTextToClipboard(text);
			copy.setLabel("Copied");
		});
		actions.appendChild(copy);
		details.appendChild(actions);
		// Short errors are shown straight away; long ones start collapsed.
		let open = expanded ?? text.length < 240;
		let setOpen = (value) => {
			open = value;
			details.hidden = !open;
			head.setAttribute("aria-expanded", String(open));
			card.classList.toggle("zs-open", open);
		};
		head.addEventListener("click", () => setOpen(!open));
		setOpen(open);
		card.append(head, details);
		view.logEl.appendChild(card);
		this.scrollToEnd(view.logEl);
		return card;
	},

	// "Surname et al., 2022" and whether the PDF text can be read, for the paper chip.
	paperInfo(ctx) {
		let item = ctx && ctx.paperItem;
		if (!item) {
			return null;
		}
		let creators = (item.getCreators && item.getCreators()) || [];
		let first = creators[0] ? (creators[0].lastName || creators[0].name || "") : "";
		let authors = first ? first + (creators.length > 2 ? " et al." : creators.length === 2 ? " & " + (creators[1].lastName || creators[1].name || "") : "") : "";
		let year = (this.safeField(item, "date").match(/\d{4}/) || [""])[0];
		let title = this.safeField(item, "title");
		let label = [authors, year].filter(Boolean).join(", ") || title || "This item";
		let attachment = ctx.attachmentItem;
		let isPDF = !!(attachment && attachment.isPDFAttachment && attachment.isPDFAttachment());
		let itemType = isPDF ? "attachmentPDF" : (item.itemType || "document");
		return { label, title, itemType };
	},
});
