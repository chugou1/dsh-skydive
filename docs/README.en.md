# <img src="../icon.svg" alt="" width="30" height="30"> DSH Skydive

**Computer-use acceleration for DeepSeek Harness.** Version 0.4.0 added Windows UI Automation support and an in-program fast path for complete, approval-free `act` plans. Version 0.5.0 adds a token-flow cursor, the bundled Shouzhuo pointer-motion skill, delayed verification for `task`, and geometric point snapping.

[中文](../README.md) · [Install](installation.md) · [Examples](usage.md) · [Token-flow cursor and pointer](token-flow.md) · [Windows benchmark](../BENCHMARK.md) · [Invariants](INVARIANTS.md)

## Measured result

On Windows 11, against one real WinForms form, the same input values and the same observed snapshot, three alternating A/B rounds gave:

| Call | Tool-internal median | Observation | Host programs | CUA calls |
| --- | ---: | ---: | ---: | ---: |
| `act`, baseline | 4200.68 ms | 2036.79 ms | 11 | 13 |
| `act`, this version | **3249.16 ms** | **1100.13 ms** | **1** | 10 |
| `act` + explicit `until`, baseline | 4169.60 ms | 2038.85 ms | 11 | 13 |
| `act` + explicit `until`, this version | 4176.35 ms | 2040.86 ms | **1** | 13 |

Ordinary `act` reduced median tool-internal time by **22.65%** (951.52 ms), read the window three times instead of six, and still dispatched the same five inputs. This is **not a 100× speed-up**, and it excludes model generation time. With an explicit `until`, the plugin must keep checking for an early match; no wall-time saving was measured. [Full breakdown, raw data and limits](../BENCHMARK.md)

On a deterministic mock fixture, the 0.5.0 `task` batching path reduced `getState` reads from five to three for the same four dispatches. That is a read-count check, not a real-world timing result. [Task benchmark and reproduction](../BENCHMARK.md#task-延迟验证)

## 0.5.0 additions

- **Token-flow cursor:** while a DSH Web session is producing visible output, a Shouzhuo cursor overlay follows the recent visible delta rate. It sends no input, does not move the system pointer, and calls no model. See [the cursor and pointer guide](token-flow.md).
- **Bundled `shouzhuo-cursor` skill:** instructions and assets for simulated mouse motion inside existing animations, not operating-system pointer control.
- **Precise clicking:** a relative `click` or `hold` without an element ID is snapped to the smallest enabled interactive AX control that contains the point, using the latest window bounds and AX rectangles; the trace records `snapped: true`. Text fields are intentionally excluded. With `vision: true` the caller gets a screenshot alongside the AX tree, but a `screenOnly` canvas without an AX tree still uses raw coordinates. This is not a claim of physical millimetre precision.
- **Delayed `task` verification:** a `task` without an explicit `until` can batch verifiable field edits until the next required read or the end. Explicit `until` conditions and incomplete views keep the stepwise policy.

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
