"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Projects: a folder on this computer whose CLAUDE.md, files and skills Claude Code
	// works with while it answers about the paper. Chosen for each paper.
	// ---------------------------------------------------------------------

	RECENT_PROJECTS: 8,

	// project.json: `path`, the paper's project ("" for none), and `chats`, the archive of
	// the chat put away when the paper left each project, by the project's path.
	async loadProjectState(dir) {
		let state = await this.readJSON(OS.Path.join(dir, "project.json"), {});
		return { path: (state && state.path) || "", chats: (state && state.chats) || {} };
	},

	async loadProject(dir) {
		return (await this.loadProjectState(dir)).path;
	},

	projectName(path) {
		return OS.Path.basename(path.replace(/[\\/]+$/, "")) || path;
	},

	recentProjects() {
		let list = this.getJSONPref("recentProjects", []);
		return Array.isArray(list) ? list.filter(path => typeof path === "string" && path) : [];
	},

	rememberProject(path) {
		let list = [path, ...this.recentProjects().filter(other => other !== path)];
		this.setPref("recentProjects", JSON.stringify(list.slice(0, this.RECENT_PROJECTS)));
	},

	// Each project has its own chat about the paper: the current one is put away, and the
	// one last held in `path` comes back. Agents' sessions belong to the chat put away.
	async switchProject(view, path) {
		let { dir } = view.ctx;
		if (this._pending.has(dir)) {
			return;
		}
		let state = await this.loadProjectState(dir);
		if (state.path === path) {
			return;
		}
		// Read first: an archive that cannot be parsed stops the switch with nothing changed.
		let name = state.chats[path];
		let file = name && OS.Path.join(dir, name);
		let restored = file && (await OS.File.exists(file)) ? JSON.parse(await Zotero.File.getContentsAsync(file)) : null;

		let history = await this.loadHistory(dir);
		let archived = await this.archiveHistory(dir, history);
		let chats = Object.assign({}, state.chats);
		delete chats[path];
		delete chats[state.path];
		if (archived) {
			chats[state.path] = archived;
		}
		await this.withDirLock(dir, () => this.writeAtomic(OS.Path.join(dir, "project.json"), JSON.stringify({ path, chats }, null, 2)));
		await this.saveHistory(dir, restored || []);
		await this.saveSessions(dir, {});
		await this.startMemoryEpoch(dir, history, archived, restored ? { restored: name } : undefined);
		if (restored) {
			await OS.File.remove(file);
		}
		if (path) {
			this.rememberProject(path);
		}
		for (let root of this.allRoots()) {
			let shown = this._views.get(root);
			if (shown && shown.ctx.dir === dir) {
				shown.project = path;
				this.renderMessages(shown, restored || []);
				this.setBusy(shown, false);
				this.renderProject(root);
			}
		}
	},

	// Only Claude Code reads a CLAUDE.md and skills, so the button is its own.
	renderProject(root) {
		let button = root.querySelector(".zs-project-btn");
		if (!button) {
			return;
		}
		let path = this._views.get(root)?.project || "";
		button.hidden = this.getBackend() !== "claude";
		button.setLabel(path ? this.projectName(path) : "Project");
		button.setAttribute("aria-pressed", String(!!path));
		button.title = path
			? "Project: " + path + " — Claude reads its CLAUDE.md, files and skills"
			: "Answer in the context of a project folder";
	},

	openProjectMenu(root, anchor) {
		let doc = root.ownerDocument;
		let view = this._views.get(root);
		if (!view) {
			return;
		}
		this.openMenu(root, anchor, (menu) => {
			let current = view.project || "";
			let busy = this._pending.has(view.ctx.dir);
			let choose = (path) => {
				this.closeMenu(root);
				this.changeProject(view, path);
			};
			this.menuSection(doc, menu, "Project for this paper");
			this.menuItem(doc, menu, { label: "No project", desc: "Only the paper", checked: !current, disabled: busy, onSelect: () => choose("") });
			let paths = this.recentProjects();
			if (current && !paths.includes(current)) {
				paths.unshift(current);
			}
			for (let path of paths) {
				this.menuItem(doc, menu, { label: this.projectName(path), desc: path, checked: path === current, disabled: busy, onSelect: () => choose(path) });
			}
			this.menuItem(doc, menu, {
				label: "Choose a folder…",
				disabled: busy,
				onSelect: () => {
					this.closeMenu(root);
					this.pickProject(view).catch(e => this.logError("pickProject", e));
				},
			});
			menu.appendChild(this.el(doc, "div", "zs-menu-note",
				"Claude can read the folder but not change it. Its hooks don't run. Each project keeps its own chat."));
		});
	},

	async changeProject(view, path) {
		try {
			await this.switchProject(view, path);
			view.input.focus();
		}
		catch (e) {
			this.logError("switchProject", e);
			this.appendError(view, String((e && e.message) || e), { title: "The project could not be changed" });
		}
	},

	async pickProject(view) {
		let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let picker = new FilePicker();
		picker.init(view.doc.defaultView, "Choose a project folder", picker.modeGetFolder);
		if (await picker.show() === picker.returnOK) {
			await this.changeProject(view, picker.file);
		}
	},
});
