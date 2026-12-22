# <img src="../icon.svg" alt="" width="30" height="30"> DSH Skydive

**Faster computer use for DeepSeek Harness.** Fill a form, save it and verify the result in one tool call. When the screen changes, Skydive can execute a validated step while the model generates the next one.

[中文](../README.md)　·　[Install](installation.md)　·　[Examples](usage.md)　·　[Benchmarks](../BENCHMARK.md)

> Read the manifest. Migrate only the bookmarks marked ready for this batch. Record the old and new URL IDs in the handover document and leave every other entry untouched.

[![One three-window trial. Read the manifest in Writer, update four Chrome bookmarks and save the report. All nine checks passed in 43.15 seconds.](assets/handover.en.svg)](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/extended.md)

The diagram follows one of four bookmarks. Each tick is a recorded input from this run. **8× is the playback speed.** [See all results, including failures](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/extended.md)

## Quick start

Install the [latest npm release](https://www.npmjs.com/package/dsh-skydive) in the profile you use. Desktop and Web manage plugins independently.

**Desktop** — On the Plugins page, open the menu next to Add plugin. Choose the third-party option, enter `dsh-skydive`, install it and enable it.

To install from the terminal instead, launch Desktop once and quit it completely before running this command.

```sh
dsh plugin --profile desktop add dsh-skydive
```

**Web**

```sh
dsh plugin --profile web add dsh-skydive
```

After a CLI install, restart the selected app. Check that both SkyDive and computer use are enabled on the Plugins page and that DSH has macOS Accessibility access. With a model configured, open a new chat and check the connection.

> Call status with cua_flow. Report the current transport and desktop lock state. Do not open an app or send input.

Once `caps.sessionLocked` is `false`, try an edit in a test window.

> In Chrome Bookmark Manager, rename the only “Project draft” bookmark to “Project docs”. Keep the URL. Preview first. After I confirm, save once in the background and verify the new title in the list.

If `dsh` is missing from your PATH, use the CLI bundled with Desktop. Version 0.3.0 adds batch dialogs, table calculations and whole-document text replacement. [Versions and installation](installation.md#选择版本)

<details>
<summary>Build a local archive</summary>

```sh
git clone https://github.com/howtomakeaname/dsh-skydive.git
cd dsh-skydive
npm test
archive="$(npm pack --silent)"
printf '%s\n' "$PWD/$archive"
```

Select the printed path in Desktop. For Web, run `dsh plugin --profile web add "$PWD/$archive"` in the same shell. Remove the previous version before switching builds in the same profile.

</details>

## Where the time goes

**Batch known changes.** In the bookmark example, `apply` opens the menu, finds the field, edits it, checks the new value and saves within a single call. If the value does not match, it stops before saving. Use `items` to handle up to six similar dialogs in one call. [Examples](usage.md)

**Stream dynamic tasks.** Give `task` the goal and boundaries. Skydive validates each complete command as it arrives, refreshes controls when the window changes and stops on the requested confirmation. [Tool reference](reference.md)

## Speed and accuracy

We ran DSH with the official `deepseek-flash` model, comparing DSH’s built-in CUA (`cua_run_code`) with a development build of DSH-SkyDive (`eaa264b`, `cua_flow`) in Writer and Chrome. **Skydive passed 9 of 10 office tasks and the built-in tool passed 5.** Independent checks of the saved files found 53/58 and 33/58 correct items respectively.

| Task | DSH built-in CUA | DSH-SkyDive | End-to-end time on shared successes |
| --- | ---: | ---: | --- |
| [Two-window office work](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/fresh.md#双窗口) | 5/6 | 6/6 | Faster in 4/5 pairs, median **4.63 s saved** |
| [Three-window handovers and audits](https://github.com/howtomakeaname/dsh-skydive/blob/main/bench/office/fresh.md#三窗口) | 0/4 | 3/4 | No shared successes to compare |

Across the five shared two-window successes, first input came **1.73 s earlier** and end-to-end time fell **28.9%**, using medians of within-pair differences and percentages. Skydive was faster in only one of three shared successes in an earlier run. In this round it once reported completion after updating the bookmarks without saving the report. Check the saved result in each window. [Methods, versions and failures](../BENCHMARK.md)

## Controls

- **Execution.** Omitting the mode previews actions. Request `background` explicitly. System input requires `drive` and approval. Preview can expose window text to the model. Screenshots are opt-in. [Privacy](reference.md#模式与隐私)
- **Pointer and voice.** Background input usually leaves the physical mouse in place. DSH can draw a [virtual pointer](configuration.md#虚拟指针). The optional [local macOS voice panel](voice.md) waits for transcript confirmation.
- **Recovery.** Stop from DSH. Completed inputs are not rolled back. [Check the current state](reference.md#回执与恢复) before resuming.

[Contributing](https://github.com/howtomakeaname/dsh-skydive/blob/main/CONTRIBUTING.md)　·　[Configuration](configuration.md)　·　[Issues](https://github.com/howtomakeaname/dsh-skydive/issues)

## Acknowledgments

Thanks to ChatGPT’s **SkyDive** and [Freefall](https://github.com/walidboulanouar/freefall) for inspiring how DSH Skydive streams desktop actions.

## Usage restrictions

**DSH Skydive is for research and educational purposes only. Commercial use is prohibited.** Third-party projects and components remain subject to their respective licenses.
