<div align="center">

<img src="icons/icon128.png" width="96" height="96" alt="">

# Timestamped Summary for YouTube

**Read the video before you watch it.**

A sectioned, timestamped AI summary lives in the YouTube sidebar — click any line to jump straight to that moment.

[![CI](https://github.com/priyank1205/youtube-timestamped-summary/actions/workflows/ci.yml/badge.svg)](https://github.com/priyank1205/youtube-timestamped-summary/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/priyank1205/youtube-timestamped-summary?label=release&color=2ea043)](https://github.com/priyank1205/youtube-timestamped-summary/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Chrome · Edge · Brave](https://img.shields.io/badge/Chrome%20%C2%B7%20Edge%20%C2%B7%20Brave-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](#install)
[![Dependencies](https://img.shields.io/badge/dependencies-0-success)](package.json)
[![Telemetry](https://img.shields.io/badge/telemetry-none-success)](#privacy-and-data-handling)

[**Install**](#install) · [**Set up a key**](#step-3--add-an-api-key) · [**Troubleshooting**](#troubleshooting) · [**How it works**](#how-it-works) · [**Privacy**](#privacy-and-data-handling) · [**Development**](#development)

<img src="docs/screenshots/panel-on-video-page.webp" alt="The Timestamped Summary panel in the YouTube sidebar beside a playing video, showing an overview card above a list of clickable timestamped points">

</div>

---

## Why this exists

YouTube is one of the best libraries on the internet — tutorials, lectures, conference talks, three-hour podcasts. It is also the one library with no index. Watching an hour to find one answer, or to decide whether an hour is worth spending at all, is a bad trade.

This extension builds the index. It reads the video's own transcript, sends it to an LLM you choose, and renders the result as a **sectioned outline where every line is a link into the video**. No new tab, no copy-paste, no chatbot to prompt.

> [!NOTE]
> **You bring the API key.** There is no server, no account and no subscription in between — the extension talks to your provider directly, and you pay them for what you generate. Google Gemini has a free tier that covers casual use.

<div align="center">
<img src="docs/screenshots/settings-your-usage.webp" width="820" alt="The Your usage settings screen: a bloom of one seed per summary beside 118 summaries generated and 2d 19h of watching saved, then 83h of video against 15h of reading — 5.4 times shorter — and cells for the longest video, timestamps written and films-equivalent">
</div>

<p align="center"><sup>The trade, counted: 83 hours of video read back in 15. Kept on your machine, shown under <strong>Your usage</strong>.</sup></p>

<br>

## A guided tour

<div align="center">
<img src="docs/screenshots/summary-generated.webp" width="340" alt="The full panel after generating: an overview card holding a paragraph about the video, with Show more, Copy and an In-depth badge, above sectioned rows such as 02:04 China's Strategic Preparations and 02:29 India-US Relations">
</div>

<p align="center"><sup>The whole panel. Below, what each part of it does.</sup></p>

<table>
<tr>
<td width="45%"><img src="docs/screenshots/panel-empty-state.webp" alt="The panel's empty state: a Timestamped Summary header with an In-depth detail chip carrying a small density mark, and a settings gear, two placeholder rows, the line 'An overview, then chapters linked to the video', and a Generate summary button"></td>
<td valign="top">

### Already in the sidebar

Open any video and the panel is sitting at the top of the sidebar, above the recommendations.

One button, and nothing is sent anywhere until you press it.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/detail-selector.webp" alt="The Detail selector open on In-depth: a field of marks across the video's runtime reading about 36 points, a 0:00 to 1:12:42 scale beneath it, and Brief, Standard and In-depth as three stops, over a dimmed panel"></td>
<td valign="top">

### Three levels of detail

**Brief** marks the major sections. **Standard** is the default. **In-depth** keeps the names, numbers and conclusions.

The selector draws what you are picking: a field of marks across the video's runtime, one lit for every point that level returns, with the count read out above it. The panel behind dims and blurs while you choose.

Counts come from the video's real runtime, so a two-hour talk earns more rows than a ten-minute clip — [see the density model](#detail-levels).

</td>
</tr>
<tr>
<td><img src="docs/screenshots/overview.webp" alt="The overview card: a paragraph summarising the whole video, with Show less, Copy and an In-depth badge beneath it"></td>
<td valign="top">

### An overview before the outline

What the video is actually about, in plain sentences. Nothing else: the runtime is on the player, and the list below already says what is in here and where.

Enough to decide in five seconds whether to keep going.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/click-timestamp.webp" alt="A cursor hovering a summary row whose timestamp reads 4:32 in red with a play triangle, between the rows for 2:53 and 6:11"></td>
<td valign="top">

### Every row jumps the video

This is the whole point: click a row and the video seeks to that moment. The entire row is the target, not just the timestamp.

The point playing now stays marked as the video moves, so the list always shows you where you are.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/timestamp-row-expanded.webp" alt="A timestamp row expanded to show its explanation beneath the heading"></td>
<td valign="top">

### Open a point for the detail

Headings stay scannable. Expand one for the explanation behind it.

Often that answers the question, and the video never has to play at all.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/panel-collapsed.webp" alt="The panel collapsed to a single header row reading Timestamped Summary with a Start over control"></td>
<td valign="top">

### Collapse it when you're watching

The panel folds to a single bar and stays out of the way until you want it back.

**Start over** discards the summary and lets you generate again at a different level.

</td>
</tr>
</table>

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Install

> [!IMPORTANT]
> This extension is **not on the Chrome Web Store**. You install it yourself, from a folder on your computer. That sounds harder than it is — it takes about three minutes, and the steps below assume you have never done it before.

**What you need**

| | |
|---|---|
| 🌐 **A Chromium browser** | Chrome, Edge, Brave, Arc, Opera, Vivaldi — anything built on Chromium |
| 🔑 **An API key** | Free to obtain from [Google Gemini](https://aistudio.google.com/apikey) |
| ⏱️ **About three minutes** | Once, ever |

<br>

### Step 1 — Get the extension onto your computer

<details open>
<summary><b>🟢 The easy way — download the zip</b> (recommended if you don't use git)</summary>

<br>

1. Go to the **[latest release page](https://github.com/priyank1205/youtube-timestamped-summary/releases/latest)**.
2. Under **Assets**, click the file ending in **`.zip`** — something like `timestamped-summary-for-youtube-v1.2.zip`. It downloads like any other file.
3. **Unzip it properly.** This step is where most people get stuck:
   - **Windows:** right-click the file → **Extract All…** → **Extract**. Do *not* just double-click and drag files out of the preview window — Windows will hand you an incomplete copy.
   - **macOS:** double-click the file. A folder appears next to it.
4. Move the unzipped **folder** somewhere permanent — your Documents folder is fine. Do not put it in Downloads if you regularly empty that.

> [!WARNING]
> **Keep that folder.** Chrome does not copy the extension anywhere; it loads it from this folder every time the browser starts. If you delete or move the folder later, the extension stops working.

</details>

<details>
<summary><b>⚙️ The git way</b> — clone the repo and run it from source</summary>

<br>

The extension runs from the source tree as-is. There is no build step and nothing to install.

```bash
git clone https://github.com/priyank1205/youtube-timestamped-summary.git
cd youtube-timestamped-summary
```

The repo root *is* the extension folder — point **Load unpacked** at it. Update with `git pull`, then reload the extension and refresh your YouTube tabs.

</details>

<br>

### Step 2 — Load it into your browser

> [!TIP]
> `chrome://extensions` is not a normal web address and **cannot be opened by clicking a link**. You have to type or paste it into the address bar yourself.

1. Open a new tab, type **`chrome://extensions`** in the address bar and press <kbd>Enter</kbd>.
   *(Edge: `edge://extensions`. Brave: `brave://extensions`.)*
2. Find the **Developer mode** switch in the **top-right corner** and turn it **on**. Three new buttons appear.
3. Click **Load unpacked**.
4. In the file picker, select **the folder that directly contains `manifest.json`** and confirm.

<details>
<summary>❓ How do I know I picked the right folder?</summary>

<br>

Open the folder before selecting it. You should see these items *inside* it:

```
manifest.json     ← this file must be here
background/
icons/
options/
scripts/
styles/
```

If you instead see a single folder with the project's name inside it, you're one level too high — go into that folder and select *it*.

If Chrome shows the error *"Manifest file is missing or unreadable"*, this is why.

</details>

**That's it — the extension is installed.** A short setup guide opens automatically on first install. Leave it open; that's Step 3.

<br>

### Step 3 — Add an API key

The extension does not include an AI model. You point it at a provider you have an account with, and your key stays on your machine.

| Provider | Free tier? | Where to get a key | Default model |
|---|:---:|---|---|
| **Google Gemini** ⭐ | ✅ Yes — no billing setup needed | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | `gemini-flash-lite-latest` |
| **OpenAI** | ❌ Paid | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | `gpt-4o-mini` |
| **Anthropic** | ❌ Paid | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) | `claude-haiku-4-5-20251001` |
| **Any OpenAI-compatible endpoint** | — | Your own URL — Mistral, Groq, DeepSeek, OpenRouter, Together, a local model, anything that speaks the OpenAI chat API | Yours to list |

⭐ **New here? Start with Gemini.** It is free, needs no card, and takes about a minute. Any provider that is not in the table is reached by adding a **custom provider** with its endpoint URL and your key — the setup is the same three fields for all of them.

1. The setup guide opened itself on install. If you closed it, every route back leads to the same place: **click the extension's icon** in the toolbar, press **Add API key** in the panel, open the **⚙ gear icon** in the panel, or right-click the toolbar icon and choose **Options**. Until a key is saved, the toolbar icon carries a red **!**.
2. Answer one question — *where should the writing come from?* — and take **Use the free one** unless you already hold an API key. (A ChatGPT Plus or Claude Pro subscription is not an API key; those are billed separately.) The guide shows you exactly what to click on Google's page before it sends you there.
3. Paste the key and press **Connect**. You don't have to say which provider it came from: the key's own shape identifies it, and the guide checks it with that provider before saving anything.
4. Configure a second provider if you like. Once two or more are set up, a provider selector appears with an **Auto** option that tries each configured provider in turn if one fails.

<div align="center">
<img src="docs/screenshots/settings-your-ai.webp" width="820" alt="The Your AI settings screen: a Summaries written by selector set to Auto, above cards for Google Gemini and Mistral, each showing a masked key, a Connected badge, a Replace key button and a model dropdown, then an Add Provider button">
</div>

<p align="center"><sup>Two providers configured, with <strong>Auto</strong> falling back between them.</sup></p>

#### Or use your Claude, ChatGPT or Gemini subscription (Mac)

If you pay for Claude, ChatGPT or Google AI (Gemini), summaries can come out of that plan instead of API credits. The extension can't run programs itself, so a small helper does it: the browser starts it when needed, and it runs the **Claude Code**, **Codex** or **Gemini / Antigravity (`agy`)** command-line tool you're already signed into.

1. Sign in to the tool you want to use: run `claude` and `/login` for Claude, sign in to the ChatGPT or Codex app for ChatGPT, or sign in to the Gemini app (or run `agy`) for Gemini.
2. From the extension's folder, install the helper once (or rerun it after updating):

   ```bash
   bash native-host/install.sh
   ```

   It registers the helper with Arc, Chrome, Brave, Edge and the other Chromium browsers it finds. Running the store build too? Add its id: `bash native-host/install.sh <your-unpacked-id> <store-id>`. To remove it: `bash native-host/install.sh --uninstall`.
3. In settings, add **Claude subscription**, **ChatGPT subscription** or **Gemini subscription**, click **Connect**, and allow the browser to talk to the helper.

Summaries count against your plan's usage limits, and are a little slower than an API key, since each one starts the tool.

<br>

### Step 4 — Your first summary

1. Open any YouTube video that has captions.
2. Find the **Timestamped Summary** panel at the top of the right-hand sidebar.
3. Optionally set the detail level with the chip in the header.
4. Click **Generate summary** and wait a few seconds — longer for a multi-hour video, which is summarised in parts.
5. **Click any timestamp** to jump the video there. Click a row's chevron to read the detail behind it.

### Watch a condensed cut

After generating a summary, choose a **Time limit** under the overview and press **Create cut**. This limit applies to both the condensed cut and instant highlights. For example, **15 min** allows at most 15 minutes of selected footage at normal speed. **Auto** lets the editor choose a length based on the video. Keep reading while it works, or press **Cancel**. The original summary and instant highlights stay available if editing fails.

- **Watch** plays the selected passages in YouTube. The time on the button is the actual running time at 1×. The red marks show where the clips come from in the original video.
- **Compare lengths.** Each option shows how many of the editor's key points fit. For example, 6/9 means six of nine. When the shortest reviewed passages can play together, **Fit all** sets the smallest whole-second limit that fits every key point and any clips you kept. The editor can miss details, especially things shown only on screen.
- **Edit cut** opens the clip list in place of the summary. Use the bookmark to keep a point, even from **Left out**, or the minus button to skip it. The other clips adjust to fit. **Undo** reverses a clip or topic change. **Adjust** lets you set a custom limit, give a topic more time and see the clips on the original timeline. **Done** takes you back to the summary.
- **Click the key point count** to see what's missing, read available quotes or play an omitted clip. **Watch missing key points** plays a separate follow-up with its own runtime. It skips points you excluded and never starts automatically.
- **Find** searches all captions for a word or phrase, including passages outside the cut. Play the matches together without changing your cut. Nearby hits share a passage. Searches and adjustments after creation run in the tab with no extra model calls.
- **Why this clip?** under the current title explains what the passage contributes, such as evidence, a counterpoint or an outcome. Open it once to follow the notes as the cut plays. **Edit cut** shows the notes and upcoming transitions together.
- **Bridges** counts the planned cards. Leave it on and let the cut advance on its own. A question or missing premise can appear just before a jump. Other cards arrive with the next clip. Selecting a clip or scrubbing skips its opening card. Bridges add no time and work independently of **Dissolve**. Reduced motion turns off the animations and early entrance. **No bridges** means this cut has no planned overlays.
- **Skipped** brings back a question or premise from the gap. **Earlier** recalls a point from a previous clip. A definition, key figure or comparison can appear when the captions support it. These cards use the original caption text and show the source time in the video and in **Edit cut**. For a direct change between two positive values in the same supported unit, the player can animate two bars on the same scale. Small players keep just the sentence.
- **Preview bridge** beside **Why this clip?** shows a planned card in the upper left of the video for six seconds. It uses the current clip’s bridge, the next one if available, or the last one if you’ve passed them all. The preview shows the clip number and works while paused, even with automatic bridges off. It never seeks or makes an AI request. Use the main YouTube player, since picture-in-picture cannot show the card.
- **Dissolve** softens jumps in both condensed cuts and instant highlights. The player briefly holds the outgoing picture and fades it over the incoming one. Toggle **Dissolve** beside the clip title for straight cuts. Adjacent passages play continuously, and scrubbing, paused skips and reduced motion bypass the effect. YouTube handles the audio. A slow seek can still cause a pause.
- **Clips** follows the current passage during playback. Choose any clip to jump there, even while paused. **Summary** shows the outline while the cut continues. Click a summary timestamp to leave the cut at that point.
- **Hover over the cut timeline** to preview the clip title and time, or drag to seek. **Go deeper** shows the extra time for a longer passage and can replay the lead-in before continuing. The **×** exits the cut and leaves you at the current spot. A seek outside the clip, an ad or leaving the video stops the sequence. After the last clip, replay, watch missing points or jump back to where you started.

**How the edit works.** Creating a cut uses extra requests to the configured provider and can cost API credits or subscription usage. The first pass reads numbered captions in parts of up to about 30 minutes (20 for subscriptions), identifying standalone passages with optional longer takes. The extension checks their ranges against the captions, then assembles a chronological draft. A second pass reviews the draft's actual dialogue for gaps, repetition and missing context. Large reviews can span several requests. The editor can require a longer passage or remove a misleading one. The extension never downloads or uploads footage. A dissolve uses a temporary frame in the player, which the extension discards without saving or sending it anywhere.

When time is tight, the editor favours distinct subjects, demonstrations, counterarguments, qualifications and outcomes over repeated examples. It checks nearby captions for context and compares titles across review batches.

After review, a cut with eligible jumps uses one additional AI request to choose transitions for up to 24 joins. Along with both sides of the jump, the editor sends up to six short excerpts from the gap and two from earlier clips. The model can select a caption by ID. The extension looks up its words and time and calculates any bar lengths locally. It also checks generated questions, context and contrasts for matching words and numbers. Captions can be inaccurate and the editor can still misinterpret the speaker. When the request or checks fail, major changes of subject can still show the topic labels. Changing the length, skipping a passage or going deeper costs no extra request. Written transitions stay with the exact pair of takes they were created for, and callbacks require the earlier passage to remain in the cut.

If a clip list is unreadable, cut short or fails validation, the editor retries just that part once. A long or dense part is split into two smaller requests for this retry. This can use one or two extra provider calls per affected part. Both halves must pass validation before review starts.

If a review misses a clip or chooses an unavailable version, the editor requests one more review of the unresolved clips. An unreadable or cut-off review needs that entire batch checked again. This can use an extra provider call per affected batch. If it still fails, the panel identifies the step. **Try again** can reuse completed parts, halves and reviews for unchanged inputs and the same model in this browser session.

The recommendation scales with the material. A cut uses at most half the captioned span, up to 30 minutes. Videos with under a minute of captions keep the ordinary summary. YouTube controls seeking and buffering. Loaded player captions can supply subsecond boundaries, while the transcript panel usually gives whole seconds. You may hear a clipped word or see a pause at a jump.

### Watch the highlights

After generating a summary, choose a length under the overview and press **Instant highlights**. The choices scale with the captioned runtime. A seven-minute video can offer **30 sec**, **1 min** and **2 min**, while an hour-long talk can offer **2 min**, **5 min**, **8 min** and **15 min**. Auto suggests the closest available length to a quarter of the runtime, up to five minutes. With a limit, the panel shows the longest available highlight selection that fits. After creating a condensed cut, look for instant highlights at the bottom of its expanded controls.

YouTube plays the original clips in order, skipping the gaps. Open the chevron first to see the exact running time at 1×, inspect the start and end of each clip, or play from a particular clip.

The controls stay above the clip queue or summary. Pause, skip forward or back, or press **×** to keep watching from here. Clicking a summary row or scrubbing outside the current clip also ends the sequence. At the end, the video pauses and you can replay the highlights or go back to your starting position.

The model picks standout moments during the usual summary request. The extension builds the cuts locally from validated points, favoring different chapters and ending at sentence breaks where captions allow. Switching lengths makes no additional AI calls. Each length is a budget in video time, capped at half the captioned runtime. If there is less than a minute of material or too few usable clips, the regular summary stays available on its own.

<br>

### Updating and removing

<details>
<summary><b>Updating to a newer version</b></summary>

<br>

1. Unzip the newer release **over the same folder** (or run `git pull` if you cloned).
2. Go to `chrome://extensions` and click the **⟳ reload arrow** on this extension's card.
3. **Refresh any YouTube tab you already had open.**

> [!IMPORTANT]
> That last step is not optional. Part of the extension starts before YouTube's player does, so a tab that was already open is still running the previous version's code until you reload it.

</details>

<details>
<summary><b>Removing it</b></summary>

<br>

Click **Remove** on its card in `chrome://extensions`. That deletes your stored keys and preferences along with it. The folder on disk stays until you delete it yourself.

</details>

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Troubleshooting

<details>
<summary><b>The panel doesn't appear on the video page</b></summary>

<br>

- Refresh the page. On a tab that was open while you installed or reloaded the extension, the panel only appears after a refresh.
- Make sure you're on a **watch page** (`youtube.com/watch?v=…`), not the homepage, Shorts, or a channel page.
- Check the extension is enabled and shows no errors on `chrome://extensions`.
- Collapse the miniplayer if one is open, and make sure the sidebar itself is visible — theater mode moves it below the player.

</details>

<details>
<summary><b>"No API key set" / the button says "Add API key"</b></summary>

<br>

No provider is configured yet. Press **Add API key** in the panel — it opens the setup guide straight away. The toolbar icon carries a red **!** for as long as this is true, and clicking it offers the same thing. If you got part-way and stopped, the button reads **Finish setting up** and tells you how far you got; it picks up where you left off. Either way the button flips to **Generate summary** the moment a key is saved — you don't need to reload anything.

</details>

<details>
<summary><b>"No captions for this video" or "Couldn't read the captions"</b></summary>

<br>

The extension summarises what was *said*, so it needs a caption track.

1. Turn on **CC** in the player and let a few lines of captions appear.
2. Refresh the page, then click **Generate summary** again.

Some videos genuinely have no transcript — the creator disabled captions and YouTube's automatic ones never ran. There is nothing to summarise in that case.

**Members-only videos** work if your signed-in account can actually play them. **Live streams in progress** are not supported.

</details>

<details>
<summary><b>The summary stopped partway, or timed out</b></summary>

<br>

The panel gives up after two minutes without progress. Long videos are summarised in parts and each part re-arms that clock, so a genuine timeout usually means the provider is slow or overloaded.

- Click **Try again** — it's offered on every error.
- Switch to a faster model (a *flash* or *mini* class model) on the settings page.
- On very long videos, try **Brief** first to confirm everything works end to end.

</details>

<details>
<summary><b>Generation fails right after an update, with an error that looks like a bad key</b></summary>

<br>

Almost always a stale model id: a provider retired the model your settings named. The extension migrates known-retired built-in models on update, but a **custom** provider's model list is yours to maintain. Open settings, reselect a model, and save.

</details>

<details>
<summary><b>"One refresh to finish connecting" after adding a subscription</b></summary>

<br>

Some browsers only give a newly allowed permission to parts of the extension that start afterwards. The extension restarts itself to pick it up, which closes its settings tab. Refresh the YouTube page and generate again. If the panel then says the browser hasn't connected your subscription, open settings and click **Connect** again, or quit and reopen the browser.

</details>

<details>
<summary><b>Timestamps look wrong or the summary skips a chunk of the video</b></summary>

<br>

This should not happen — every point is checked against the real transcript before it renders, and a response that loses too many points to that check is refused outright rather than shown. If you do see it, please [open an issue](https://github.com/priyank1205/youtube-timestamped-summary/issues/new/choose) with the video link and the output of the panel's **Copy details** button.

</details>

<details>
<summary><b>Reporting a bug safely</b></summary>

<br>

Use the panel's **Copy details** button rather than pasting a raw console log. It strips API keys, signed URLs and query strings before anything reaches your clipboard.

**Never paste an API key into an issue.** If you think you have, revoke it in your provider's console immediately.

</details>

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## How it works

```mermaid
flowchart TD
    A["You click<br/><b>Generate summary</b>"] --> B{"Is YouTube's transcript<br/>panel readable?"}
    B -- yes --> C["Timestamped cues<br/><code>[12:34] words…</code>"]
    B -- "no / missing" --> D["<b>Caption fallback</b><br/>reads the track the player<br/>already loaded"]
    D --> C
    C --> E{"Longer than<br/>90 minutes?"}
    E -- no --> F["One request"]
    E -- yes --> G["Split into ~45-minute windows,<br/>one request each"]
    F --> H["<b>Service worker</b><br/>holds the key, calls your provider"]
    G --> H
    H --> I{"<b>Validator</b><br/>does every timestamp exist<br/>in the transcript, in order?"}
    I -- yes --> J["Panel renders the<br/>sectioned summary"]
    I -- "too many invented" --> K["Refused — error with Retry<br/>(never a fabricated timeline)"]
```

In plain terms: the extension reads the transcript YouTube already has, hands it to the model you configured with a prompt that forbids inventing timestamps, then *checks the answer against the transcript* before letting it near the screen. A summary you can click is only useful if the times are real, so nothing is trusted on the model's word.

### Design decisions worth knowing

<details>
<summary><b>Long videos are summarised in windows, not in one giant request</b></summary>

<br>

A five-hour transcript does not survive a single request. The model reads a hundred thousand tokens of cues and then has to hold an even, hour-by-hour plan across one very long answer — what it actually does is thin out as it goes, or drop a stretch entirely, which is how a summary ends up jumping from 3:09 to 5:08. No prompt fixes that reliably, because the instruction competes with the model's own pull toward a shorter answer, and that pull grows with input length.

So above **90 minutes**, the video is split into consecutive **~45-minute windows**, each its own request over its own slice of the transcript. A window cannot be skipped, because there is nothing else in the request to skip it for. The windows are ordered and disjoint, so their summaries concatenate into one timeline that still validates against the full cue list.

Token cost is roughly unchanged — the same transcript is read once either way — so this buys coverage rather than spending tokens for it.

</details>

<details>
<summary><b>Every timestamp is verified before it renders</b></summary>

<br>

Each point must land on a cue that actually exists, inside the video's own range, in increasing order. Points may snap to the nearest real cue within **15 seconds** (widened up to 120s for sparse transcripts, where panel segments can sit ten seconds apart), but a point with no cue near it is treated as invented and dropped.

If a response loses **more than half** its points to that check, it isn't a summary with a few bad rows — it's a summary of the wrong timeline, and the whole thing is refused. "Success" never means the panel is about to show times that go nowhere.

</details>

<details>
<summary><b>Density is computed from the runtime, not left to the model</b></summary>

<br>

Asking a model to do duration arithmetic in its head produces summaries that are all roughly the same length regardless of the video. Instead, the point count, the section count and the description depth are calculated from the video's real duration and injected into the prompt as concrete numbers.

Videos over 25 minutes also get an explicit **coverage contract**: the runtime is divided into named stretches, each with its own minimum point count, so the last half hour of a two-hour talk gets the same treatment as the first. There's a floor but deliberately no ceiling — a long video is *supposed* to earn more rows.

</details>

<details>
<summary><b>API keys never enter the page</b></summary>

<br>

Content scripts can read `chrome.storage.local` by default, and that store holds every key. The panel *is* a content script — it runs inside YouTube's own page, so anything it can read is one page-level compromise away from being read by the page.

So the store is closed to page contexts entirely (`TRUSTED_CONTEXTS`), reasserted on every service-worker start rather than only on install. Nothing the panel renders needs a key: it asks the background for a handful of display preferences plus **one boolean** saying whether any provider is configured, and that's all that crosses the boundary.

```mermaid
flowchart LR
    subgraph page["YouTube page — untrusted"]
        CS["Content scripts<br/>panel · transcript · captions"]
    end
    subgraph ext["Extension — trusted"]
        BG["Service worker"]
        ST[("storage.local<br/>API keys")]
    end
    P["Your provider's API"]
    CS -- "transcript" --> BG
    BG -- "summary + display prefs" --> CS
    BG <--> ST
    BG -- "HTTPS + your key" --> P
    CS -. "never reads keys" .-x ST
```

</details>

<details>
<summary><b>A result belongs to the video that produced it</b></summary>

<br>

A generation is bound to one tab, one video and one request id, and holds that claim for its whole life. Everything the background sends back carries the binding, so navigating away mid-generation can no longer attach one video's summary to another. Navigation also aborts the in-flight provider call rather than leaving it running to race the next one.

</details>

<details>
<summary><b>Model output is treated as untrusted text — both ways</b></summary>

<br>

Summary text, provider error strings and custom provider names all reach the DOM through `textContent` or created text nodes, never `innerHTML`.

In the other direction, the transcript is passed to the model as *data, not instructions*: the prompt states outright that text in the transcript which looks like a command — including a request to ignore the rules — is content to be summarised, never followed.

</details>

<details>
<summary><b>The caption fallback, and what it retains</b></summary>

<br>

When YouTube's transcript panel is missing or unreadable, a script that starts with the page keeps copies of caption responses the player loads through `fetch` or `XMLHttpRequest`, so the fallback can use text the player already received even when a second request for it would be refused.

Those copies live in the page's memory only: at most **four tracks**, keyed by language and kind, cleared on navigation, never persisted. Request tokens, signatures and headers are not retained, and only `/api/timedtext` responses for the video currently open are considered. The fallback changes nothing about the summary panel, the playback position or your CC settings, and needs no additional permissions.

</details>

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Detail levels

Set per video from the chip in the panel header; the last choice becomes your default.

| Level | Density | Each point is | Best for |
|---|---|---|---|
| **Brief** | ~1 point per 9 min | A single short sentence | Deciding whether to watch at all |
| **Standard** | ~1 point per 4 min | 1–2 sentences | The balanced default |
| **In-depth** | ~1 point per 2 min | 2–4 sentences preserving names, numbers, examples and conclusions | Working through material without watching it |

Counts scale with the real runtime and are floored — not capped — so a long video produces a long summary. A three-minute clip scales *down* instead of padding out invented moments.

<div align="center">
<img src="docs/screenshots/settings-summaries.webp" width="820" alt="The Summaries settings screen: Brief, Standard and In-depth as three cards with In-depth selected, then Auto, Light and Dark theme cards, then Refined and Original design cards, beside a live preview of the panel showing the overview card and timestamped rows">
</div>

<p align="center"><sup>Detail, theme and design on one screen, with a live preview of the panel they produce.</sup></p>

## Features

| | |
|---|---|
| **Click-to-seek** | Every point is a link into the video |
| **Condensed cut** | Compare coverage, keep or skip points, find the shortest complete selection and play missing points separately |
| **Instant highlights** | Play an instant selection from 30 seconds to 15 minutes, depending on the video |
| **Follows playback** | The row playing now highlights itself; one control scrolls the list back to it |
| **Briefing card** | The gist of the whole video in a paragraph, and the level it was generated at |
| **Provenance** | Press the detail chip on a result to see which model wrote it |
| **Copy** | Copy the overview, or diagnostics with keys and signed URLs stripped |
| **Collapsible** | Collapse the panel, or expand individual points |
| **Two skins, three themes** | *Classic* and *Quiet* panel designs; System / Light / Dark |
| **Auto provider fallback** | With two or more keys configured, a failing provider falls through to the next |
| **Custom endpoints** | Any OpenAI-compatible API, including a local model |
| **Recovers from a missing transcript** | Falls back to the player's own caption track |
| **Handles members-only videos** | If your signed-in account can play it, it can be summarised |
| **Errors you can act on** | Every failure is categorised, explained, and offers Retry — plus Open settings where that's the fix |
| **Local stats** | Summaries generated and estimated time saved, kept on your machine and shown under **Your usage** |

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Privacy and data handling

> [!NOTE]
> **No backend, no account, no telemetry.** Nothing about your viewing is collected, and the project has no server to collect it with. The only network requests the extension makes are to YouTube (which you were already talking to) and to the provider whose key you supplied.

**What leaves your machine, and when**

- **Nothing at all until you press Generate summary.** The panel is inert until then.
- When you do, **the video's transcript is sent to the provider that generates the summary** — for members-only videos too. In **Auto** mode that's whichever configured provider runs, and if the first fails the transcript is sent to the next.
- **Create cut** sends caption text and the draft edit to your configured provider for separate editing and review requests. Auto fallback applies here too. The phrase you type into the cut search stays in the tab.
- Keys being stored locally is *not* the same as local AI: the summarising happens on the provider's servers unless you point a custom provider at a local endpoint.

**What stays on your machine**

- API keys, preferences and stats live in this browser's `storage.local`, restricted to the extension's own pages. The in-page panel cannot read it.
- Completed summaries and cuts stay in memory in the tab and disappear on refresh. Finished parts of an interrupted generation can be reused for retries in the same browser session.
- Captured caption responses stay in the YouTube page's memory — at most four tracks, cleared on navigation, never persisted.
- Copied diagnostics are stripped of keys, signed URLs and query strings before reaching the clipboard.

**Permissions, and why each one exists**

| Permission | Why it's needed |
|---|---|
| `*://*.youtube.com/*` | Read the transcript and render the panel. This is the only site the extension runs on. |
| `generativelanguage.googleapis.com`, `api.openai.com`, `api.anthropic.com` | Call the three built-in providers. Requests only go to the one you configured. |
| `storage` | Keep your key and preferences, in a store closed to page contexts |
| `scripting` | Read the transcript out of the page on request |
| *Optional, per custom endpoint* | A custom provider is the one address the extension can't know in advance, so Chrome asks for access to **that host** when you save it — and hands the permission back when you delete it |

There is **no all-sites permission**. Custom endpoints must use `https`; plain `http` is accepted only for `localhost`, because a remote `http` endpoint would carry your key and the transcript in clear text.

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Development

No dependencies, no build step, no framework, no TypeScript. **Node 20 or newer** is all you need.

```bash
git clone https://github.com/priyank1205/youtube-timestamped-summary.git
cd youtube-timestamped-summary
npm run check
```

| Command | What it does |
|---|---|
| `npm run check` | Manifest/version check, then the full unit suite |
| `npm test` | Unit tests only — transcript regression, caption capture and fallback, request routing, navigation, windowing, summary validation |
| `npm run test:manifest` | Proves the manifest, and every page and module it leads to, points at files that exist, and that both version files agree |
| `npm run test:browser` | Serves the browser harness at `http://127.0.0.1:8765/tests/caption-reader-browser.html` for JSON3/XML parsing and real `fetch`/XHR capture checks |
| `npm run package` | Writes `dist/timestamped-summary-for-youtube-v<version>.zip` with only the files the manifest loads, then unpacks it and fails if any of them is missing |
| `npm run bump -- patch` | Raises the version in `manifest.json` **and** `package.json` and moves the Unreleased changelog section under it |

All checks use fixture captions and make **no YouTube or LLM requests**.

> [!TIP]
> The panel can be worked on without an extension-reload loop: serve the repo root and open **`/dev/preview.html`**, which loads the real `ui-builder.js` and both skins against a sample summary with stubbed `chrome.*` APIs.

**Project layout**

| Path | What lives there |
|---|---|
| `background/service-worker.js` | Provider calls, request lifecycle, anything touching API keys |
| `scripts/` | Content scripts: extraction, caption fallback, panel rendering, validation |
| `options/` | Settings page |
| `styles/` | `content.css` (Classic) and `skin-quiet.css` (Quiet) |
| `tests/` | `node:test` suites plus the browser harness |
| `dev/preview.html` | Panel harness with stubbed `chrome.*` APIs |
| `tools/` | Manifest check, version bump, changelog notes, release packaging |

**Two boundaries worth keeping**

1. **API keys never enter a content script.** The page side asks the background for display preferences and one boolean. Keep it that way.
2. **Model output is untrusted text.** It reaches the DOM through `textContent` or created text nodes, never `innerHTML` — same for provider error strings and custom provider names.

**Adding a provider** is three steps: a client class extending `LLMClient`, an entry in the `PROVIDERS` registry in [`scripts/providers.js`](scripts/providers.js), and the API domain added to `host_permissions`.

CI runs the same `npm run check` on Node 20 and 22 for every push and pull request, then builds the release zip and attaches it to the run. **Releases are automatic**: push to `main` with a version that has no release yet and it publishes, tagged `v<version>`, with that version's `CHANGELOG.md` section as the notes.

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## FAQ

<details>
<summary><b>Is my API key safe?</b></summary>

<br>

It's stored in your browser's extension storage, which is set to be unreadable from web-page contexts — including the extension's own panel running inside YouTube. It is sent to exactly one place: the provider it belongs to, over HTTPS. It never touches a server of this project's, because there isn't one.

</details>

<details>
<summary><b>What does it cost to run?</b></summary>

<br>

Whatever your provider charges for the tokens you use — you're billed by them directly. A transcript is text, and the flash/mini-class models set as defaults are the cheap ones. Gemini's free tier needs no billing setup at all.

</details>

<details>
<summary><b>Does it work on Firefox or Safari?</b></summary>

<br>

Not currently. It's a Manifest V3 extension built and tested against Chromium browsers — Chrome, Edge, Brave, Arc, Opera, Vivaldi. Firefox is untested; Safari would need repackaging.

</details>

<details>
<summary><b>Why isn't it on the Chrome Web Store?</b></summary>

<br>

It isn't published there yet. Loading unpacked has one genuine advantage in the meantime: the code you run is the code in this repo, and you can read all of it.

</details>

<details>
<summary><b>Can I use a local model?</b></summary>

<br>

Yes — add a **custom provider** pointing at any OpenAI-compatible endpoint. `http://localhost` is explicitly allowed for exactly this. That's also the only configuration where nothing leaves your machine.

</details>

<details>
<summary><b>Does it store my summaries or watch history?</b></summary>

<br>

No. Summaries live in the tab's memory and are gone on refresh. No history, no analytics, no accounts.

</details>

<details>
<summary><b>Can it summarise a video in another language?</b></summary>

<br>

It reads whatever caption track the video has, so a non-English video is summarised from its own transcript. Output language isn't selectable yet — the prompt carries no language instruction, so you get the model's default, usually English. The hook for choosing one is already in the prompt builder.

</details>

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Contributing

Bug reports and suggestions are welcome. This is a small, dependency-free extension, and changes are judged on whether they keep the moving parts few rather than on how much they add.

- 🐛 [**Report a bug**](https://github.com/priyank1205/youtube-timestamped-summary/issues/new?template=bug_report.yml) — use the panel's *Copy details* button, never a raw log
- 💡 [**Request a feature**](https://github.com/priyank1205/youtube-timestamped-summary/issues/new?template=feature_request.yml)
- 📖 [**CONTRIBUTING.md**](CONTRIBUTING.md) — local setup, project layout, style, release process
- 📋 [**CHANGELOG.md**](CHANGELOG.md) — what changed in every version

## License

[MIT](LICENSE) — use it, fork it, ship it. Keep the copyright notice.

<div align="center">
<br>
<sub>Built because an hour-long video shouldn't need an hour to evaluate.</sub>
</div>
