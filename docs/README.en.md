# <img src="../icon.svg" alt="" width="30" height="30"> DSH Skydive

**Computer-use acceleration for DeepSeek Harness.** Version 0.4.0 added Windows UI Automation support and an in-program fast path for complete, approval-free `act` plans. Version 0.5.0 adds a token-flow cursor, the bundled Shouzhuo pointer-motion skill, delayed verification for `task`, and geometric point snapping. Version 0.5.1 fixes misleading guidance when the accessibility tree exposes only window chrome and the input-receipt suffix before any dispatch, and extends duplicate-submit protection, rename-row checks, minimized-window diagnostics, and `table` regression coverage to the PTC path. Version 0.6.0 adds terminal PTC history for failed and cancelled runs, explicit-window activation, Windows `cmd` shortcut normalization, and separate guidance for acknowledged and unacknowledged inputs. Version 0.6.1 limits the token-flow cursor to active screen-operation tool calls. Version 0.7.0 adds six cursor skins that rotate randomly on every appearance.

[中文](../README.md) · [Install](installation.md) · [Examples](usage.md) · [Token-flow cursor and pointer](token-flow.md) · [Cursor skins](skins.md) · [Windows benchmark](../BENCHMARK.md) · [Invariants](INVARIANTS.md)

## 0.4.0 Windows benchmark (not re-timed since 0.5.0)

On Windows 11, against one real WinForms form, the same input values and the same observed snapshot, three alternating A/B rounds gave:

| Call | Tool-internal median | Observation | Host programs | CUA calls |
| --- | ---: | ---: | ---: | ---: |
| `act`, baseline | 4200.68 ms | 2036.79 ms | 11 | 13 |
| `act`, 0.4.0 version | **3249.16 ms** | **1100.13 ms** | **1** | 10 |
| `act` + explicit `until`, baseline | 4169.60 ms | 2038.85 ms | 11 | 13 |
| `act` + explicit `until`, 0.4.0 version | 4176.35 ms | 2040.86 ms | **1** | 13 |

The 0.4.0 ordinary `act` path reduced median tool-internal time by **22.65%** (951.52 ms), read the window three times instead of six, and still dispatched the same five inputs. This is **not a 100× speed-up**, and it excludes model generation time. With an explicit `until`, the plugin must keep checking for an early match; no wall-time saving was measured. These numbers belong to 0.4.0; there has been no new real-timing evidence since 0.5.0. [Full breakdown, raw data and limits](../BENCHMARK.md)

On a deterministic mock fixture, the 0.5.0 `task` batching path reduced `getState` reads from five to three for the same four dispatches. That is a read-count check, not a real-world timing result. [Task benchmark and reproduction](../BENCHMARK.md#task-延迟验证)

## 0.5.0 additions

- **Token-flow cursor:** visible only while the main-view session is executing a screen-operation tool call (`cua_flow`, `cua`, or a `cua_run_code` whose code calls `cua`). A Shouzhuo overlay follows the recent visible delta rate during that call; ordinary conversation, new sessions, file-only scripts and finished calls stay hidden. It sends no input, does not move the system pointer, and calls no model. See [the cursor and pointer guide](token-flow.md).
- **Bundled `shouzhuo-cursor` skill:** instructions and assets for simulated mouse motion inside existing animations, not operating-system pointer control.
- **Precise clicking (conditional snapping):** a relative `click` or `hold` without an element ID is snapped to the smallest enabled interactive AX control containing the point only when the view is complete, usable AX rows exist, and the point lies inside their finite rectangles; the trace records `snapped: true`. A title-bar-only tree, missing geometry, text fields or a `screenOnly` canvas keep raw coordinates. `vision: true` adds a screenshot but does not supply missing snapping inputs. Screenshots plus AX are not a universal dual guarantee.
- **Delayed `task` verification:** a `task` without an explicit `until` can batch verifiable field edits until the next required read or the end. Explicit `until` conditions and incomplete views keep the stepwise policy.

## 0.6.0 audit fixes

- **PTC terminal history:** `flow(input, { signal })` (or a directly supplied `AbortSignal`) can cancel an in-flight operation. Success, failure and cancellation each write one terminal `history` entry. Failed entries carry `status: failed` and `error`; cancelled entries use `status: cancelled`.
- **Explicit window activation:** `activate [WINDOW_ID]`, or activation with `windowId`, first verifies that the window still belongs to the target app. Multi-window targets use a targeted `show` followed by a focus read; only a sole visible window uses app-level `activate`. Invalid window IDs return the current candidate IDs.
- **Windows key normalization:** only whitelisted ordinary editing/application shortcuts map `cmd` to Windows `control`; system combinations such as `cmd+tab` are rejected, `win` keeps its meaning, and macOS stays unchanged.
- **Attempted versus dispatched:** failure messages report acknowledged inputs and unacknowledged attempts separately. An unacknowledged attempt may still have been delivered: `observe` the same target's current state before deciding whether to retry, and never replay acknowledged inputs.

## 0.6.1 token-flow visibility fix

- **Only during screen-tool calls:** the overlay is now driven by active `tool/call` / matching `tool/result` entries. `cua_flow`, `cua`, and a `cua_run_code` whose `code` actually invokes `cua` count as screen work; ordinary chat, a fresh session, file/test-only scripts and completed calls do not. It closes on the matching result, session stop, or whole-window replacement and stops scheduling frames after fading out.

## 0.7.0 random cursor skins

- **Six randomly rotating skins:** Da Qiao · 时之奇旅, Daji · 心动, Daji · 抹茶甜心, Xiao Qiao · 天鹅之梦, Xiao Qiao · 线条小狗 and Dolia · 潮汐. Every new appearance of the token-flow cursor picks one at random; a repeat of the previous pick steps to the next skin so consecutive appearances do not repeat. The skin stays fixed for the whole call; reduced motion shows the chosen skin as a still image. Skins only change the overlay and never touch the system pointer or computer-use behavior. See [cursor skins](skins.md).

## Install

In the Desktop plugin page, choose “install third-party plugin” and enter `github:qq123443/dsh-skydive`. Or fully quit the target client and use its CLI:

```sh
dsh plugin --profile desktop add github:qq123443/dsh-skydive
dsh plugin --profile web add github:qq123443/dsh-skydive
```

Reopen DSH, enable SkyDive and automatic computer use, and call `cua_flow` with `{"op":"status"}`. Start with the guide and see [installation](installation.md) for details.

From source:

```sh
git clone https://github.com/qq123443/dsh-skydive.git
cd dsh-skydive
npm test
npm pack
```

## Usage

- **`apply`** edits labelled fields, toggles and menu items within one call, including up to six similar menu items. It stops before submitting if a confirmation value is absent.
- **`act`** validates a whole action plan. The fast path merges independent field validation into the next required read. Relative `click`/`hold` points can snap to the containing interactive control. Windows is supported through UI Automation role and checkbox-state normalisation.
- **`task` / `watch`** continue after window changes and stop before actions following an already satisfied `until` condition. A `task` without `until` can batch safe field edits like `act`.

The default is preview. `background` dispatches to the authorisation window; system input needs `drive` and approval. Preview can still expose window text to the model; screenshots are opt-in. Inputs already accepted by an application are not rolled back, so [inspect the receipt](reference.md#回执与恢复) before retrying. The voice panel is macOS-only.

## Development

```sh
npm test
npm pack --dry-run
```

Tests use a simulated driver and do not request desktop permission, call an online model or rely on the removed macOS benchmark scripts. See [CONTRIBUTING.md](../CONTRIBUTING.md).

## Origin and notice

This fork started from [howtomakeaname/dsh-skydive](https://github.com/howtomakeaname/dsh-skydive) 0.3.0 and is maintained by qq123443 with Windows support and the batched fast path. The original project credits ChatGPT’s SkyDive and [Freefall](https://github.com/walidboulanouar/freefall). The original notice remains applicable: **for research and educational use only; commercial use is prohibited**. Third-party components keep their own terms.
