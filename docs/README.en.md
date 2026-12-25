# <img src="../assets/icon.svg" alt="" width="30" height="30"> DSH Skydive

**Computer-use acceleration for DeepSeek Harness.** Current version: **0.9.0** · **203 / 203 automated tests passing** on this source tree.

> This README is written for someone who has never installed a DSH plugin before.
> You only need to copy, paste and press Enter. Every step tells you what success looks like.

[中文](../README.md) · [Install details](./guides/installation.md) · [Examples](./guides/usage.md) · [Token-flow cursor](./architecture/token-flow.md) · [Cursor skins](./guides/skins.md) · [Windows benchmark](../benchmarks/README.md) · [Invariants](./architecture/INVARIANTS.md)

---

## 1. What does this plugin do? (30-second version)

DSH Skydive is a plugin you install into **DeepSeek Harness (DSH)**. When DSH operates desktop windows, the plugin:

- **Cuts unnecessary round trips.** `act` and `apply` can keep clearly bounded batches inside one tool call, and Windows UI Automation controls can be read and invoked.
- **Clicks more precisely when the information allows it.** A relative `click` / `hold` without an element ID snaps to the smallest enabled interactive AX control containing the point, provided the view is complete and has real geometry. The `trace` then says `snapped: true`.
- **Shows that a screen operation is running.** While DSH is executing a screen-operation tool call, a blue-and-white **Shouzhuo pointer** appears with a trail. It follows the visible output rate and has waiting, subtle arc, click-recoil and fade-out motion.
- **Picks a new cursor skin each time.** Version 0.7.0 embeds six skins and randomly chooses one whenever the pointer appears for a new screen-operation call. It avoids repeating the immediately previous choice.
- **Bundles the `shouzhuo-cursor` skill.** The skill is for **simulated pointers inside animations**, not for controlling the operating-system pointer.

### Remember these three things

1. **It is a DSH plugin, not a separate app.** Install DSH first, then this plugin.
2. **The Shouzhuo pointer on screen is an overlay, not your system mouse.** It never moves or replaces the system cursor. DSH's computer-use service performs the real clicks. Ordinary chat, a brand-new conversation, file-only scripts and completed calls show nothing.
3. **The default mode is preview.** To make it actually click or type, confirm and ask for `background`. The system-level `drive` mode requires authorization.

**If you only chat with DSH, you do not need this plugin.** If you ask DSH to work with Windows or macOS windows, it is worth installing.

---

## 2. Before you start: only four things

| You need | Why |
| --- | --- |
| **DeepSeek Harness (DSH)** | Installed and able to open a new conversation. Update to the latest version. |
| **Node.js 22 or newer** | Required runtime. In a terminal, run `node -v`; `v22.x.x` or newer is good. |
| **An internet connection** | Installation fetches the plugin from GitHub. |
| **Windows 10/11 or macOS** | Windows uses UI Automation; macOS uses Accessibility permissions. The voice panel is macOS-only; other features are unaffected. |

You do **not** need to install Python, Git or any npm dependency separately. For your first test, keep just one target window open.

---

## 3. Install in three minutes (choose one method)

### Method A: click-install in DSH Desktop (easiest)

1. Open **DSH Desktop**.
2. Go to the **Plugins** page. Next to **Add plugin**, choose **Install third-party plugin**.
3. In **Package name or address**, paste this line exactly:

   ```text
   github:qq123443/dsh-skydive
   ```

4. Confirm the source says `dsh-skydive`, click install and wait.
   GitHub can be slow: **do not click repeatedly**. Let it finish, or retry once.
5. After installation, click **Enable now** and make sure **Automatic computer use** is also enabled.
6. **Fully quit DSH** (not just the window close button), then reopen it.
7. Open a new conversation. That's it.

> **Seeing `qq123443` is expected.** The GitHub account was later renamed to **`chugou1`**, and GitHub redirects the old URL to the new one. The install identifier stays `github:qq123443/dsh-skydive` so existing instructions keep working. The canonical repository URL for your browser is <https://github.com/chugou1/dsh-skydive>.

### Method B: install from a terminal

**Fully quit DSH Desktop first.** Then run the command that matches the client you actually use:

```sh
dsh plugin --profile desktop add github:qq123443/dsh-skydive
```

```sh
dsh plugin --profile web add github:qq123443/dsh-skydive
```

- **Desktop app user** → `--profile desktop`.
- **Browser DSH Web user** → `--profile web`.
- The two profiles are separate. Install only into the one you use; do not mix them.
- If the terminal says `dsh` is not found, use Method A instead, or set up the CLI entry that ships with your DSH installation and is described in your local DSH docs.

Reopen DSH and run the four checks below.

---

## 4. Did it work? Send these four messages in order

Open a **new conversation** and send them one at a time.

### Message 1 — is the computer-use service actually alive?

> Use cua_flow with `status`. Tell me only `caps.sessionLocked`, the methods available in `caps`, and `transport`. Do not open or operate any window.

**Success:** the reply contains `caps` and `transport`, and `caps.sessionLocked` is `false`.

- If `sessionLocked` is `true`, unlock your screen and send it again.
- If DSH says `cua_flow` does not exist, go to section 10.

### Message 2 — can it see windows?

> Use cua_flow's `windows` operation to list the currently visible windows. Give me only the list; do not click or type.

**Success:** you get a list of visible windows (possibly with `appHandle`, `windowId`, etc.) containing names you recognise.

### Message 3 — read-only observation, no clicks

Manually open **Notepad** on Windows (or **TextEdit** on macOS), then send:

> Use cua_flow to observe the Notepad window. Read only the title and menu bar; do not type or click anything.

**Success:** it returns window controls/text (or explains that screenshots would be needed) and touches neither your mouse nor your keyboard.

### Message 4 — see the Shouzhuo pointer

In the same conversation, send:

> Use cua_flow to observe the Notepad window once more without changing anything. Tell me the title you see.

While this `cua_flow` call is waiting or its arguments are streaming, a blue-and-white Shouzhuo pointer with a trail should appear on screen. It animates on its own; **your operating-system pointer does not move**.

- A very fast call may flash so briefly that you miss it. The pointer exists only while a screen-operation call is active. Ordinary chat, a new empty conversation, file-only scripts and completed calls never show it.
- Each new screen-operation call randomly picks one of six skins. The skin does not change during that call.
- Not seeing it? First make sure the call is `cua_flow`, `cua`, or a `cua_run_code` whose code really calls `cua`; then check section 10.

If all four checks pass, you are ready to use it.

---

## 5. Ask it to do work: copy this recipe

The plugin handles window operations; DSH itself understands what you want. Just talk naturally.

A safe request names five things: **the window, the goal, what is allowed, what is forbidden, and what done looks like.**

```text
Use cua_flow on the window named "WINDOW NAME".
Goal: ...
Observe first; do not touch any other window.
Allowed: ...
Never: delete, send messages, pay, or guess-click an uncertain control.
Afterwards, read the current state back to me. If a label does not match or several controls share a name, stop and ask me.
```

### Three copy-paste examples

**1 — Read only**

> Use cua_flow to open the Notepad window, observe its menu bar and list the items in the “File” menu. Read only — do not open any menu.

**2 — Preview a form filling first**

> Use cua_flow on the “Example Form” window. Preview only: set `Name` to `Test User`, check `Agree`, then click `Save`. Do not execute yet. Once I have reviewed the preview, run it again in `background` mode.

**3 — Multi-step, check as you go**

> Use cua_flow to move the “Example Settings” window to the Advanced tab. Read the current page after each switch; stop if anything is unclear. Do not change any settings.

### Confirmation and safety — short, important

- The default is a **preview plan**, not real clicks. To execute: **“Confirmed. Run that plan in `background` mode.”**
- `background` dispatches to the authorized window. `drive` sends system-level keyboard/mouse input and needs approval. Read the request before approving it.
- Inputs accepted by an application **cannot be automatically rolled back**. If the result is uncertain, make DSH stop and `observe` the window again. Never replay an already acknowledged input.
- Work on one window per call. With several windows, use `windows` and pick a `windowId`; do not guess.
- **Never let it guess passwords, pay, delete, send messages or perform any other irreversible action without your explicit approval.**

---

## 6. The six random skins

Version 0.9.0 embeds six original token-flow skins:

| Skin ID | Display name | Trail |
| --- | --- | --- |
| `cinnabar` | Cinnabar | Ember trail |
| `celadon` | Celadon | Glazed bubbles |
| `pine` | Pine soot | Pine-needle trail |
| `frost` | Moon white | Frost stars |
| `indigo` | Indigo | Stardust trail |
| `tide` | Tide blue | Sea-spray trail |

**The rules:**

- Whenever the pointer goes from hidden to visible for a **new screen-operation call**, one skin is picked at random.
- The skin stays the same for the whole call.
- If the random pick equals the previous one, the next skin is used, so consecutive appearances never repeat.
- With operating-system “reduce motion” enabled, the selected skin is shown as a still image with no animation.

**Skins change only the overlay.** They do not affect the system pointer, clicks, snapping or computer-use behaviour.

> These six abstract designs were newly drawn for this project. Their source SVGs and embedded forms are **CC BY 4.0**: reuse and commercial redistribution are allowed with [attribution and the licence link](../assets/skins/ATTRIBUTION.md). Third-party fan art shipped in 0.8.1 and earlier was removed and is not covered by that licence. See [Cursor skins](./guides/skins.md).

---

## 7. What it does behind the scenes (cheat sheet)

Skip this section if you only want to use it.

| Situation | Operation | What it does |
| --- | --- | --- |
| A window is open; you need to see its controls | `windows` → `observe` | Lists windows and reads the accessibility tree; falls back to screenshot coordinates when only window chrome is exposed |
| Every exact label and value is known | `apply` | Fills fields, toggles checkboxes, clicks Save — reading the values back before submitting |
| The steps are certain: clicks, typing, keys | `act` | Validates a whole action plan; a relative point can snap to the interactive control it hits |
| You must read the next screen before deciding | `task` | The planner streams instruction lines; without an explicit `until`, safe field edits can be batched into the last read |
| You need to wait for a change | `watch` | Waits for a state or `until`; once matched, it stops further dispatches |
| You want to know what happened | `history` | Shows the call history and receipts |

**Safety rules that are enforced, not just advice:**

- Omitting `mode` means **preview**. `background` performs dispatch; `drive` uses system input and requires approval.
- Screenshots are off by default. `vision: true` attaches a screenshot to an observation; `screenOnly: true` uses screenshot-derived coordinates.
- A relative `click` / `hold` becomes an element ID **only when** the AX view is complete, the control is enabled, has an interactive role and finite geometry, and contains the point. A title-bar-only tree, text fields, missing geometry and `screenOnly` are left as raw coordinates. Do not call “screenshot + AX” a universal double guarantee.
- Previews can still expose window text to the model. Accepted inputs are not undone by cancellation. Inspect receipts before continuing.

Full parameter and syntax reference: [Examples](./guides/usage.md) and [Reference](./reference/tools.md).

---

## 8. What changed from 0.4.0 to 0.9.0

- **0.9.0** — split source into planner, observation and runtime layers, mirrored tests to match, grouped documentation by purpose and collected benchmark scripts and evidence under `benchmarks/`; tool behaviour is unchanged, with new structural contracts and a complete repository map.
- **0.4.0** — Windows UI Automation support and an in-program fast path for complete, approval-free `act` plans.
- **0.5.0** — token-flow Shouzhuo pointer, bundled `shouzhuo-cursor` skill, delayed `task` verification and conditional geometric snapping.
- **0.5.1** — clearer guidance when AX exposes only window chrome, receipt-suffix fixes, and extra regression coverage for minimized windows and PTC duplicate protection.
- **0.6.0** — PTC cancellation and terminal history; explicit-window activation with `windowId`; whitelisted Windows `cmd` shortcut normalization; separate `acknowledged` inputs and `unacknowledged attempts`.
- **0.6.1** — the cursor appears only while a screen-operation tool call is active — not during chat, a new session or file-only scripts.
- **0.7.0** — six random cursor skins on each appearance, no immediate repeat, one skin per call.
- **0.8.0** — integrates the PTC / Mission cancellation, version-isolation and receipt fixes, bounded caches with copy-on-write Maps, and canonical repository metadata. Hot-path microbenchmarks are not an end-to-end speedup claim; see the [changelog](../CHANGELOG.md).
- **0.8.2** — removed six fan-art skins with restricted terms and replaced them with original SVG trails under CC BY 4.0; added a scoped MIT licence for the independently added source and test files explicitly listed in NOTICE, with unresolved contributor attribution called out.
- **0.8.1** — documentation-only revision: accurate cache wording, bundled GIF previews and publication records; runtime code is unchanged.

More detail: [Changelog](../CHANGELOG.md), [Installation](./guides/installation.md), [Token-flow cursor](./architecture/token-flow.md), [Cursor skins](./guides/skins.md), and the [commit history](https://github.com/chugou1/dsh-skydive/commits/main).

---

## 9. Measured numbers (honestly: not 100×)

On a real WinForms form on Windows 11, three alternating A/B rounds with the same inputs and the same observed snapshot gave:

| Call | Tool-internal median | Observation | Host programs | CUA calls |
| --- | ---: | ---: | ---: | ---: |
| `act`, baseline | 4200.68 ms | 2036.79 ms | 11 | 13 |
| `act`, 0.4.0 | **3249.16 ms** | **1100.13 ms** | **1** | 10 |
| `act` + explicit `until`, baseline | 4169.60 ms | 2038.85 ms | 11 | 13 |
| `act` + explicit `until`, 0.4.0 | 4176.35 ms | 2040.86 ms | **1** | 13 |

The ordinary 0.4.0 `act` path reduced the **tool-internal** median by **22.65%** (951.52 ms), cut window reads from six to three and still dispatched the same five inputs. It is **not a 100× speed-up**, and does not include model generation time. An explicit `until` needs stepwise checking and showed no saving. These numbers belong to 0.4.0; there has been no new real-timing evidence since 0.5.0.

The 0.5.0 `task` batching check reduced reads from five to three for the same four dispatches on a deterministic mock fixture. That is a read count, not wall time. Full raw data, limits and reproduction: [benchmarks/README.md](../benchmarks/README.md).

A separate pure-function A/B run on 2026-12-26 used the same synthetic 1,200-row tree. On repeated reads, `summarize` went from a 1,862,680 ns median to 1,943 ns (−99.90% median change; sample-minima ratio 1,321.23×). The final version uses a lazy copy-on-write view instead of populating a fresh 1,200-entry native Map on every call. This measures only computation on a repeated tree; a brand-new tree was 3.71% faster in this final sample, while same-day reruns changed direction, so neither a stable gain nor a stable regression is claimed. No end-to-end click or conversation latency was measured. The [hot-path note](../benchmarks/hotpath-cache.md) covers normal Map operations, isolation, native-slot compatibility limits, bounds and reproduction; do not turn the minima ratio into a perceived-speed claim.

---

## 10. Troubleshooting: find your exact symptom

| What you see | Most likely cause | What to do now |
| --- | --- | --- |
| No “Install third-party plugin” entry | DSH is too old | Update DSH, or use the CLI in section 3 |
| Installation hangs or fails | GitHub is slow | Wait, retry once, or use the CLI; do not click repeatedly |
| Installed, but there is no `cua_flow` | Not enabled, not restarted, wrong profile or no new conversation | Enable SkyDive, fully quit/reopen, start a new conversation; keep `--profile desktop` and `--profile web` separate |
| It only shows a plan, no clicks | Default preview mode | Reply: “Confirmed. Run that plan in `background` mode.” |
| `sessionLocked: true` | The desktop is locked | Unlock it, then send the request again |
| It returns `ptc` | The current preset is not the standard one | See [program preset](./reference/configuration.md#程序预设), or start a new conversation with the standard preset |
| Windows controls cannot be read, or `axEmpty: true` | The app paints its own UI and exposes only window chrome | Ask for `vision: true` / `screenOnly: true` and use screenshot-relative coordinates; automatic snapping is not available there |
| No pointer in a fresh conversation | By design: it only shows during screen-operation calls | Send a request that actually invokes `cua_flow`; a fast `status` call can finish before you notice |
| An old pointer lingers during ordinary chat | The page is running the old bundle, or the plugin is outdated | Fully quit/reopen DSH or reload the page; confirm version 0.9.0 |
| The skin never changes | It is fixed for one call; asking in chat does not change it | Finish the call and start a new screen-operation call; each new appearance is random |
| My system mouse did not change | By design | The Shouzhuo pointer is an overlay that follows the call's output rhythm; it is not the system pointer |
| Clicks miss in a Windows app | The view has only a title bar, or the point is over a text field | `observe` first and look for `AX*` controls; otherwise use screenshot coordinates; text fields do not snap — check `trace` for `snapped: true` |
| It clicked twice / not sure whether a click landed | An accepted input cannot be rolled back | `observe` the current state; inspect `acknowledged inputs` vs `unacknowledged attempts`. An unacknowledged attempt may still have been delivered — do not blindly retry |
| Locked desktop, permission denied or refused | The system or DSH has not granted access | Stop input, unlock/authorize, then observe again; do not bypass a refusal |
| `npm test` fails | Wrong Node version or wrong folder | Run `node -v` (must be ≥22), then `npm test` inside the repository |

More installation checks: [docs/guides/installation.md](./guides/installation.md).

---

## 11. Update, uninstall and run from source

### Update

Remove the old version from the plugin manager (or the matching CLI profile), **fully quit**, then install the new version as in section 3 and reopen. **Never let two versions share one profile.**

### Uninstall

In Desktop, remove it in the plugin manager and **fully quit and reopen**. For Web:

```sh
dsh plugin --profile web remove dsh-skydive
```

### Run from source (for developers)

```sh
git clone https://github.com/chugou1/dsh-skydive.git
cd dsh-skydive
npm test
npm pack
```

Tests use a simulated driver: they request no desktop permission, call no online model and need no old macOS benchmark scripts. On this source tree all **203 tests pass** (documentation links/packaging checks, client events, skin randomness and image validation, geometric snapping, batched `task` reads, AX-shell guidance, PTC protection, Mission contracts and properties, bounded state enumeration, minimized-window regressions, layered-import checks and layout guards). Passing `npm test` is not a real-desktop acceptance run; see [docs/engineering/BUGS.md](./engineering/BUGS.md) for the host probes actually executed, measured facts and blockers. Start with the [architecture map](../ARCHITECTURE.md) and [CONTRIBUTING.md](../CONTRIBUTING.md).

---

## 12. Limits, origin and notices

- The measured scope is one local WinForms form, three rounds, no model requests — not every app.
- The token-flow pointer reflects the recent visible-delta rate, not billed tokens, and cannot prove the server is still generating.
- Screenshot targeting and AX snapping need a complete view and accurate provider geometry. Title-bar-only apps, text fields and canvases without AX are not snapped. **Do not present “screenshot + AX” as a universal dual guarantee.** Millimetre physical accuracy is not a promise of this plugin.
- The voice panel is macOS-only.
- This fork started from [howtomakeaname/dsh-skydive](https://github.com/howtomakeaname/dsh-skydive) 0.3.0 and is maintained as [chugou1/dsh-skydive](https://github.com/chugou1/dsh-skydive) (formerly `qq123443`). The original project credits ChatGPT's SkyDive and [Freefall](https://github.com/walidboulanouar/freefall). Its notice still applies to upstream-derived parts: **for research and educational use only; commercial use is prohibited.** Only the eight independently added source and test files explicitly listed in [NOTICE.md](../NOTICE.md) use the root [MIT licence](../LICENSE); the six original SVG skins use [CC BY 4.0](../assets/skins/ATTRIBUTION.md); the vendored cursor skill and its demo GIFs keep their [nested MIT licence](../skills/shouzhuo-cursor/LICENSE). These grants do not override upstream terms, other documentation or unconfirmed contributors' rights. See [NOTICE.md](../NOTICE.md) for the full scope and attribution items still to confirm.
