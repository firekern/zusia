# Changelog

## Unreleased

- 🔒 **With the full text off, nothing of the paper goes.** With *Send the paper's full text* off, Claude Code and Codex still got images of the pages, a section summary could still be written from the text, and a chat begun with the text on went on with it. None of that happens now, and the copies of the text in Zusia's folder are deleted. The chat and the reading memory do still go with each question, and Settings now says so.
- 🔒 **A PDF cannot speak for you.** A PDF names its own pages, and those names were written among the instructions the assistant trusts. Only what looks like a page number is used now, and a section title is quoted. A drawing can no longer load anything from the network, however its style is spelled.
- 🔁 **Retry loses nothing.** The old answer stays until the new one is finished; before, a Retry that failed or was stopped had already deleted it. The reading memory takes in the new answer instead of counting the old one.
- 💾 **What was written before a failure is kept**, marked as incomplete, and *Try again* replaces it. A question you stop while the message box already holds the next one stays in the chat with *Try again*, instead of vanishing.
- 🗂️ **Previous chats and Search open a chat as it is now.** Opening a search result could bring back an old copy of a chat and delete the newer one.
- 🧠 **A background memory call that hangs no longer stops all the others** until Zotero restarts, and a chat you put away while one was running is no longer read twice.
- 📌 **Clarifications**: *Show in the chat* finds the question even in a chat you have put away, and two saved at once no longer lose one.
- ⌨️ **Without a mouse**: links and references in an answer, a long message that is folded, and the edge of the panel now work from the keyboard, and so do the images of a question. What has the focus is always outlined, grey and coloured text is stronger in light and dark, and a screen reader says when an answer is in.
- 📖 **An answer that finishes while you read further up** no longer takes you to its end. While an answer is being written, a `$` inside code no longer hides the text after it.
- 🖼️ More than six images, or one over 10 MB, are refused when you add them, with a line that says so.
- 🔌 **Failures are read for what they are.** A rate limit or a lost connection in a resumed chat is shown at once, instead of sending the paper and the whole chat again. An effort an ACP agent does not take is said above its answer. API servers that keep the connection open after the last word, or give no reason for ending, no longer lose the answer.

## 1.9.2

- 🆕 **Zusia runs on Zotero 11.** Zotero 11 turned it off as not compatible.
- 🔑 **API keys work on Zotero 11.** Zotero 11 removed the call Zusia read your saved keys with, so a connection with an API key would have failed there. Keys you already saved are found again.
- 🗂️ **The panel follows every library tab.** In a Zotero 11 window opened on a PDF alone, the panel now follows the selection in a library tab you open later.
- 🔌 **ACP agents start on a new profile.** Before you had opened any paper, Settings started an agent in a folder that did not exist yet, which failed, so its models never loaded. The folder is made first now.
- 🧹 Closing an ACP agent no longer writes *ERROR … File closed* to `debug.log`. When an agent does go away on its own, the log says in which folder, with which exit code and what it printed.

## 1.9.1

- 🔌 **Older ACP agents list their models.** An agent that sends its model list in the older ACP format, such as Gemini CLI 0.70, showed only *Default* in the model menu. Its models are listed now, and the one you pick is set before the question is sent, in a resumed session too. If the agent refuses that model, the question is not sent and the message says why. By @holamochi (#11).
- 🧠 **Extra high effort for ACP agents.** *Extra high* is in the effort menu of ACP agents, and is passed on when the agent offers it. By @achcyano (#10).

## 1.9.0

- 🔍 **Zusia follows Zotero's text size.** **View → Font Size** (⌘+ and ⌘−, Ctrl on Windows and Linux) now grows and shrinks the chat, its maths and its drawings with the rest of Zotero; before, Zusia stayed at 13px whatever Zotero showed. *Settings → Appearance → Size* is now a step around Zotero's size, and wide formulas are fitted again when the size changes. The Settings pane follows the same size.
- 🖼️ **Drawings read like the text beside them.** A drawing is sized so its labels match the prose and grow with the font, instead of being stretched or squeezed to the pane's width. **Click a drawing** to see it over the whole window; Escape or a click closes it. Labels written as TeX (`v_out`, `W^{T}`, `\lambda`) are typeset with real subscripts, superscripts and Greek letters.
- ➗ **Maths fixes.** Inline maths written as `$x_5 = $ B`, with a space before the closing `$`, showed raw `$` and `\hat`; it renders now. Punctuation after a formula stays on its line instead of starting the next one alone. The ∎ beside a final display equation no longer runs into a wide equation.
- 👀 **The assistant can look at the page.** With Claude Code or Codex, each question saves the page you are on, the next one and the quoted passage's page as images in the paper's folder, and the assistant is told to open them for figures, colours, tables and any equation the extracted text garbled ("the green square in Figure 3" now has an answer). At most 1600 px, copied from what the reader has already drawn, the 8 most recent kept.
- 📍 **It finds the page without searching.** The context names the lines of the text file that hold the page on screen and where the quoted passage starts, so the assistant opens them directly instead of searching for page markers first.
- ✂️ **Text selected in the PDF goes with your message.** Type "translate this" or "what does this mean?" while text is selected in the reader, and the selection is sent as the quoted passage with its page, as *Ask about this* would.
- 🔒 **Claude Code reads only the paper's folder.** It was allowed to read any file on your computer, so text hidden in a PDF could ask it to quote, say, a key from `~/.ssh` in its answer. Reads outside the paper's folder are now refused.
- 🔒 **Your own Claude Code hooks and plugins stay out of Zusia.** With *Use my Claude Code settings* on, a Stop hook written for the terminal could keep the assistant working after its answer. Hooks and the plugin folders your settings add are now off in Zusia's chats and memory jobs, unless you turn on the new **Run my Claude Code hooks and plugins**.
- 💬 **LaTeX and Drawing modes apply when they fit.** They stay on for the whole chat, but a vocabulary question or a plain-prose answer no longer gets displayed equations or a forced drawing.
- 🪜 **Explain better gives a shorter, simpler answer**, from the intuition, with every symbol defined and one small example, and asks which step lost you. It is no longer offered under two-line answers.
- ✏️ The assistant is asked to keep drawings to about 25 elements and to break long displays with `aligned`.

## 1.8.2

- 📋 **Ctrl+C copies what you select in the chat.** Zotero could show a selection in a question or an answer and still leave the clipboard empty, reported on Windows. A selection inside one conversation is now copied as plain text; copying anywhere else in Zotero works as before.

## 1.8.1

- 🐛 **Restoring a chat no longer deletes the one it replaces.** When the restored chat ended at the same moment as the current one, both archives got one file name, and the current chat was lost. Archives never share a name now.
- 🧠 Opening an earlier chat from **Search all chats** hands the chat it replaces to the reading memory, as **Previous chats** does.
- 🔎 A search result whose paper was deleted is greyed out, instead of swapping the chats and then doing nothing.
- 📚 In a book whose outline opens with a subsection before the first chapter, the pages before that chapter were in no section file, so the assistant could not read them. They are front matter now.
- ⌨️ macOS: in the message box, ⌥D, ⌥L, ⌥I and ⌥← type ∂, ¬ and ¡ or move back a word again, instead of switching Drawing or LaTeX or opening the image menu. Outside a text field they are still shortcuts.
- 🪟 The Reading memory and Clarifications sheets take the focus when they open, so Escape closes them at once.
- 📊 A table whose delimiter row uses single hyphens (`|-|-|`, `|:-:|-:|`) is drawn as a table.
- 🧹 Each paper shown left a listener behind that kept its old chat in memory. Formulas are now refitted when the maths font arrives through one listener per window.
- 🔧 Settings: the Antigravity card shows its Sign-in row once, not once per check; a background image that cannot be used is reported in its row, not in a dialog; an ACP agent's command line escapes the quotes inside a quoted argument.
- ⚡ The programs of all assistants are looked for at once when a chat opens, not one after the other.
- 🐛 A CLI printing a bare `null` line no longer turns the answer into an error.

## 1.8.0

- 🔌 **Agent Client Protocol support.** An ACP agent can answer in the panel. The model menu lists the agent's own models, and the reasoning effort you pick is passed on when the agent offers that level. A follow-up question resumes the agent's session when the agent can load it again, and otherwise starts a new one with the recent chat.
- 🔒 **Zusia answers the agent's permission requests.** A read or a search is allowed once, and only when every path it names is inside the paper's folder. Changes, commands, network calls, and reads elsewhere or naming no path are refused, and Zusia serves file reads only from that folder. This binds only an agent that asks: what an agent does with its own tools without asking follows its own settings.
- 🧩 **ACP agents are added in Settings.** **Settings → Zusia → Assistants → ACP agents** takes the agent's name, its command (a name on your PATH, a full path, or a path starting with `~`) and its arguments, one per line. An agent is available as soon as you add it. **Sign in** on its card asks the agent to run its first sign-in method. **Remove** takes away its card and its saved model and effort, and puts Claude back if the agent was in use. Command Code is in the list from the start, and can be removed like any other.
- ⏱️ **An agent is started to list its models only when you add it, or open its card or its section of the model menu**, and has 30 s to answer. A list that failed stays failed, with the reason on the card and in the menu, until **Try again** or a successful **Sign in** on the card; opening Settings or the menu again does not start that agent again.
- 📇 **Browse the ACP registry** in the **Add an ACP agent** form fetches the official list and fills the name, command and arguments of the agent you pick; no entry is chosen for you. Nothing runs until **Add agent**, and the form says what that does: an npx or uvx agent's package is downloaded from npm or PyPI and started at once, with your account's permissions. A binary agent leaves the command to you, with its archive and SHA-256 to download and check. The repository and license are shown when the registry gives them. Entries with no build for your platform, or that need environment variables, are left out.
- 🖼️ **ACP agents can see images and, if you let them, keep the memory.** An agent that supports images receives attached images with the question; one that does not says so instead of answering. Background memory through an ACP agent is off until you turn on **Background memory** on its card, and then uses the model and effort chosen for that agent.
- 🗂️ **The model menu folds by assistant.** It opens on the assistant in use, and only an open section asks its assistant for models. The folded sections are reachable with the arrow keys, and focus stays on a section as it opens and as its list arrives. Assistants are listed CLIs first, then ACP agents, then APIs: in the menu, in **Answer with** and in Settings.
- 💬 The message box names the model it will ask ("Ask Opus about this paper…"), or the assistant when its default model is chosen.
- 📂 **An assistant's command can be a full path or start with `~`**, in a CLI's **Command path** as in an ACP agent's command. A Command path that does not exist now reads as not found in Settings instead of failing when you ask. On macOS and Linux the folder the command is in goes first on its PATH, so an agent installed with nvm, fnm or volta and added by its full path finds the `node` beside it.
- 🧭 **Settings says why an assistant cannot start.** Its card reads *Not found* for a missing program, and *Cannot start* for one that is there but refused, such as an npm `.cmd` shim on Windows with no native program behind it; the tooltip and the model menu give the reason. The message for a missing CLI points at its card's Command path instead of the Config Editor; for an ACP agent it says to add the agent again with the program's full path. Long errors in the model menu and on an agent's card are cut at three lines, with the whole text as the tooltip.
- 🪟 Windows: Zusia runs no batch file. Command Code's and npx's npm shims are resolved to the script they run with `node.exe`, as Codex's is; other ACP agents installed by npm cannot start there. npx itself then starts the package through cmd.exe, which the prompt never reaches: an ACP agent receives it on stdin. The registry fills in a native build before npx there, when it has one.

## 1.7.0

- 🔑 **Connect a local model, if you want one.** In **Settings → Zusia → Assistants**, Ollama, Unsloth or an OpenAI-compatible API can answer about the paper. Claude Code, Codex and Antigravity stay the default and need no key; an API assistant joins the wizard and the model menu once it has a model. It comes with model discovery, streamed answers, Stop, optional images and document tools that search and read the paper. Unlike the CLIs, these models get the pages that fit their context, chosen around your question. Keys stay in Zotero's OS key store where available, or only in the session on older versions.
- 🧠 **Use the provider's model settings.** Native profiles supply the active context and generation settings, with optional overrides per endpoint and model. Reading memory and section summaries fit that context, including small models and unavailable tokenizers. A default Ollama starts with too small a context for a paper, so Zusia asks it for 8,192 tokens.
- 🛑 **Model changes wait for the current answer.** Unsloth keeps the chosen model and profile through the full answer and tool loop. Matching calls can run together; model changes queue, Stop cancels a waiting call, and shutdown stops active and queued work. Saved reasoning choices survive cold starts and long tool loops.
- ⏳ **Slow local models are not cut off.** An answer or a model load has no fixed time limit: it ends when the server goes silent. An answer that reaches the output limit is kept and marked.
- 🔒 **Remote APIs require HTTPS.** Plain HTTP is limited to loopback. Extra background calls to custom endpoints are off until you enable them for that endpoint, since they can cost money.
- 🐛 Loading before choosing a model now shows a message beside the field instead of an unhandled error.

- ➡️ **The panel is on the right, and you choose the side.** Zusia's panel now sits at the right edge of the window. **Settings → Zusia → Chat → *Where the chat is*** has three choices: Left, Right, or the item pane. Changing sides keeps the conversation as it is.
- 👋 If your panel was on the left, a note above the chat says once that it is now on the right, with a **Back to the left** button.
- 🪟 **The panel fills its column.** The chat was drawn as a rounded card inside a gutter of the pane's colour, one frame inside another; its background now runs from edge to edge.
- ⬇️ Where the conversation goes on past the top or the bottom of the panel, the lines at that edge fade out instead of being cut mid-letter, and the *Scroll to latest* button sits in the middle of that fade, no longer on words you are reading.
- 🪟 **Glass style: menus, sheets and the setup wizard no longer let the conversation show through.** Lines of the chat were faintly readable behind the Reading memory sheet and the model menu; they are opaque now, whatever *Glass opacity* is set to.
- 🔎 A formula too wide for the panel even at its smallest size is no longer shrunk: it was tiny and still cut off. It keeps the size of the formulas around it and scrolls sideways. Formulas that fit when shrunk still shrink.
- ∎ The square that ends a proof closes the proof's last line, or sits beside its last equation, instead of taking a line of its own.
- 🫥 The row of quick prompts above the message box fades at its far end in every layout, so a prompt cut by the edge reads as "more this way"; the send button stays readable while the box is empty.
- 🐛 **macOS and Windows: menu rows with a second line ran over each other.** Zotero sizes every button itself, at most 25px high on macOS and exactly 28px on Windows, and Zusia's taller ones were cut to that with their text spilling over the rows around them: *Default* in the model menu, every row of the reasoning-effort and attachment menus, the error card's title when it wraps, the arrows and tiles of the setup wizard. They have their own height now.
- 🐛 **The chat opens at its latest message.** It stopped short of the end, with the last lines faded as if there were more, when the maths font or a drawing arrived after it had scrolled down. It now stays at the end while what it shows settles and while the message box grows as you type; scrolling up to read still leaves it where you put it.
- 🐛 **An answer being written looks like a finished one.** Its headings, tables and code were unstyled until the answer ended, and then jumped into place.
- 🐛 **Beside a PDF, the panel's edge follows the pointer.** While the edge was dragged the panel kept jumping back to the width it had before, and only took the new one on release: every step of the drag resizes the PDF, and each of those resizes put the saved width back. It now stays under the pointer, also when the hand pauses mid-drag.
- ⚡ **Less stutter while an answer is written and while the panel's edge is dragged.** Every formula in the answer was put back to full size and fitted again several times a second, and on every frame of a drag; now only a formula whose room changed is fitted, starting from the width already measured.
- 🪟 Glass style: menus and sheets no longer blur the conversation under them, which their opaque background hid anyway.
- 🧪 Every push now also runs the packaged plugin inside Zotero 7, 8, 9 and 10 on GitHub, and a release is published only after that, with the very `.xpi` those checks ran on.

## 1.6.4

- 🐛 Zotero 7: a sheet (Clarifications, Reading memory) or the setup wizard opened over a short chat in the item pane was squeezed to the chat's height. It now gets the room it needs, as on newer Zotero.
- 🧪 The checks inside a real Zotero now also run on Zotero 7, 8 and 9.

## 1.6.3

Found by a review of everything new since 1.2.0.

- 🐛 **Selecting a paper could hang while an answer was being written.** With the left panel, choosing a paper whose answer was still coming in made Zotero wait for the whole answer before it finished the selection: opening a result of *Search all chats*, or a Related item, stalled for as long as the assistant took.
- 🐛 *Minimal*: **Previous chats** and **Search all chats**, opened from the header's menu, appeared at the top-left corner of the window or out of sight. They now open under that menu's button.
- 🐛 Finishing the setup wizard briefly showed the note meant for people who update.
- 🐛 Dragging the panel's edge past its limit saved the width the pointer asked for, not the one shown, so a wider screen later opened the panel far too wide. A drag interrupted by switching apps no longer leaves the edge following the pointer.
- 🐛 After Zotero reloads its data (a sync restore, for example) the panel follows the library's selection again.
- 🐛 Zotero 7: the tools on a drawing (save, copy) were never visible.

## 1.6.2

- 🐛 **The left panel could stop following the paper you select in the library** after a restart: when Zotero had not finished building its items list as the panel was made, the panel never started listening to it. It now waits for the list however long the window takes.
- ⌨️ On a Mac, ⌥Z typed in a text field stays a character (ż on a Polish layout, Ω on others) and only toggles the panel elsewhere.
- 🎛️ **Settings → Appearance → *Layout*** now says in words what the layout you picked is.

## 1.6.1

- 🧰 *Rich* in Zotero's item pane: the header stays on one row. The button that gives the chat the whole pane used to wrap onto a row of its own.

## 1.6.0

- 👋 **A note for people who update.** The first time the left panel shows after an update, a note above the chat says that Zusia moved there and that ⌥Z / Alt+Z hides it, with a button to put the chat back in Zotero's item pane. It shows once. A new install gets the setup wizard, which says the same.
- 📐 The left panel now also makes room when you collapse, reopen or drag one of Zotero's own panes, not only when the window is resized.

## 1.5.1

- 💻 **The left panel no longer pushes Zotero's item pane off a laptop screen.** On a window about 1300px wide or less, the panel at its usual width left the library less room than its three columns need, and the item pane and its side rail slid past the right edge. The panel now narrows to the room there is; when even its narrowest does not fit, it lies over the library as a drawer (⌥Z / Alt+Z puts it away). The width you chose comes back on a wider window.
- 🐱 *Visual*: a ring breathes around your buddy's face while it is writing an answer.
- ⬇️ The scroll-to-latest button sits at the end of the row, off the text being read. In a short window *Rich* keeps its prompts to one row once the chat has started.

## 1.5.0

- ⌨️ **Alt+Z** (⌥Z on macOS) shows and hides the left panel from anywhere in the window; opening it puts the cursor in the message box. The rail the hidden panel leaves now wears your buddy and accent colour.
- 🎨 **A second design pass on every layout.**
  - *Minimal*: the paper's title, New chat and one menu in the header; your messages as quiet bubbles on the right; the prompts stay as one dim line of words once you are chatting; controls are dim until you reach for them, never below a readable contrast.
  - *Rich*: a toolbar with Search, History and New chat by name, which sheds labels as the panel narrows; the paper card aligned on one edge; prompts on an even grid; the message box's tools named, on two rows when one will not fit; who answered under every answer.
  - *Visual*: your buddy's own face beside each answer; an aurora of your accent colour behind the header and the message box; prompt cards with coloured icons; the start page says "Ask about this paper" in a speech bubble.
  - *Standard*: the start page is centred in the panel instead of sitting at its top.
- 🐱 The buddy's sparkle and blush are drawn in colour again in every layout; the three dots under an answer no longer sit on a blue pill; the hint in the message box, accent-coloured text on a dark pane and the paper card's keyboard focus are easier to see.
- 🪟 **Menus, sheets and the setup wizard read clearly over the chat.** In the glass style they were clear enough for the conversation behind them to show through their own text; they now stay nearly opaque whatever the glass opacity, and the wizard dims the chat behind it more.

## 1.4.0

- 🎛️ **Four layouts.** **Settings → Zusia → Appearance → *Layout***, also in the setup wizard's look step. *Minimal*: the conversation and the message box, the tools in one menu. *Standard*: as before. *Rich*: a card with the paper, your reading progress and a progress bar, tools with their names, every prompt in view. *Visual*: your buddy beside each answer, your messages as bubbles on the right, prompts as cards and more colour. Choosing one also sets the style, buddy, spacing and labels it starts from; each stays changeable on its own.

## 1.3.0

- ⬅️ **The chat has its own panel on the left.** Zusia is now a column at the left edge of the window, beside the library and the reader, and no longer a section among Zotero's item details. It follows the paper you select or open and stays on it while nothing is selected. Drag its edge to resize it (double-click to reset), hide it with the button in its header and bring it back from the rail it leaves. **Settings → Zusia → Chat → *Where the chat is*** puts it back in the item pane.
- 🪟 **Windows:** the assistants are now found wherever they are on your `Path` (winget, scoop, a custom folder), and so is `node.exe` for the npm install of Codex; before, only four fixed folders were searched. A `HOME` set by Git Bash, a path setting typed with forward slashes and a chat folder copied from a Mac no longer end in a path error.
- 🔢 A formula a few pixels wider than the panel is shown slightly smaller instead of behind a scrollbar.
- 🧪 The checks that run inside a real Zotero now run on Linux (Docker) and on the Windows build (Wine) as well as on macOS.

## 1.2.0

- 🗺️ **A reading map for every paper and book.** Zusia works out the printed page labels (*PDF 41 = printed 18*), the outline with page ranges, and where each equation, figure and table is. "Page 18" in a question means the printed page. Books from 150 pages on are split into section files, with no cap on their length. Antigravity, which cannot read files, gets pages chosen around the question, with the page on screen last, and can ask for up to three more pages. **Settings → Zusia → Troubleshooting → *Rebuild reading map*** works it out again.
- 📍 **Reading progress.** The pages you turn to in Zotero's reader are noted, so the assistant knows where you are and what you have read. Turn it off in **Settings → Zusia → Chat → *Track reading progress***.
- 🧠 **A memory per paper.** What you understood, what is still shaky, open questions, how you like answers and a running summary are kept in the paper's `memory.json` and sent with every question. `/remember <text>` or `ricorda: <text>` adds a note, `/remember` lists the notes, `/forget <n>` drops one. Click the paper chip above the message box to see, edit or reset it.
- 🔄 **Memory kept in the background.** About every 5 questions, and when you move to another chapter or close the chat, one call to a cheap model (Claude Haiku, or Antigravity at low effort) folds the chat into the memory; its result is checked before it is written. On by default; Codex is never used for it. Per-section summaries are off by default. Both switches are in the Memory sheet. Antigravity has no way to keep these calls out of its history, so they show up in your `agy` conversations.
- 🗣️ **A new setup step, *Your voice*.** Pick a preset (Colleague, Patient tutor, Quiz me, Just the facts) or edit the system prompt yourself, up to 4000 characters, also in **Settings → Zusia → Behaviour → *System prompt***. The default voice is "a sharp colleague, not a textbook"; *LaTeX* now changes the notation, not the genre of the answer.
- ⚠️ **Your own text now replaces the default voice** instead of being appended to it. If you wrote a short custom instruction before, it is now the whole voice: add to it, or empty the box to go back to the default.
- 🔁 **Sessions restart when the prompt changes.** Editing the system prompt, the style presets or the answer language starts a fresh session on every assistant, with the chat carried over.
- 🔢 **Labelled equations number and link.** `\label` and `\eqref` on displayed equations no longer show as raw TeX or broken references.
- 🪟 **Windows:** `--setting-sources=` is passed as one argument, so its empty value is no longer lost ([#1](https://github.com/firekern/zusia/issues/1)). Prompts go to every assistant on stdin, never on the command line. npm's `claude.cmd` and `codex.cmd` shims are swapped for the program they run, and any other `.cmd` or `.bat` is refused, because `cmd.exe` re-parses the command line and prompt text could run commands.

## 1.1.0

- 📄 **The assistant reads the paper.** Zusia now sends the full text Zotero extracts from the PDF, EPUB or web snapshot, with page markers, instead of only the metadata, abstract and annotations. Answers cite pages as *(p. N)*. When the text is missing (a scan, no attachment) or cut to fit, the assistant is told and says so. Turn it off in **Settings → Zusia → Chat → *Send the paper's full text***.
- 🎯 **Where you are comes first.** The page on screen and the page of the selected passage are always sent, also in a continued Antigravity chat.
- 🧭 **A clearer system prompt**, the same for every assistant: what each source is, which one wins, PDF page numbers versus printed labels, and paper text treated as content, never as instructions.
- 🪟 **The chat fills the side pane.** Zusia's icon in the side nav hides Zotero's title bar and the other sections; any other icon brings them back.
- 🔁 Codex and Antigravity chats started with 1.0 begin a new session on the next question, so they drop the old prompt that withheld the paper.

## 1.0.0

First public release.
