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

<img src="docs/screenshots/panel-on-video-page.webp" alt="The Timestamped Summary panel in the YouTube sidebar beside a playing video, showing the main point in bold, two timed claims, and a list of clickable timestamped points">

</div>

---

## Why this exists

YouTube is one of the best libraries on the internet — tutorials, lectures, conference talks, three-hour podcasts. It is also the one library with no index. Watching an hour to find one answer, or to decide whether an hour is worth spending at all, is a bad trade.

This extension builds the index. It reads the video's own transcript, sends it to an LLM you choose, and renders the result as a **sectioned outline where every line is a link into the video**. No new tab, no copy-paste, no chatbot to prompt.

> [!NOTE]
> **You bring the API key.** There is no server, no account and no subscription in between — the extension talks to your provider directly, and you pay them for what you generate. The Gemini API has a free tier that covers casual use.

<div align="center">
<img src="docs/screenshots/settings-your-stats.webp" width="820" alt="The Your stats settings page: 118 summaries and 2d 19h saved, 15h 30m of reading against 83h of video, beside the dark side of the Moon with a small town light for every summary">
</div>

<p align="center"><sup>The trade, counted: 83 hours of video read back in 15. Kept on your machine, shown under <strong>Your stats</strong>, where every summary is a light on the Moon.</sup></p>

<br>

## A guided tour

<div align="center">
<img src="docs/screenshots/summary-generated.webp" width="340" alt="The full panel after generating: the main point in one bold sentence, two claims with their times, a Watch the 5 min version link, then sectioned rows such as 02:04 China's Strategic Preparations and 02:29 India-US Relations">
</div>

<p align="center"><sup>The whole panel. Below, what each part of it does.</sup></p>

<table>
<tr>
<td width="45%"><img src="docs/screenshots/panel-empty-state.webp" alt="The panel before generating: a Timestamped Summary header with a Standard detail pill and a settings gear, two placeholder rows, the line 'An overview, then chapters linked to the video', and a round Generate summary button"></td>
<td valign="top">

### Already in the sidebar

Open any video and the panel is sitting at the top of the sidebar, above the recommendations.

One button, and nothing is sent anywhere until you press it.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/writing-live.webp" alt="A summary being written: a strip of bars drawn from the captions with the finished points lit in red, the line Writing, 3 points beside a Stop button, and the points that have arrived so far"></td>
<td valign="top">

### Watch it being written

The button becomes a small picture of the whole video, drawn from its captions. As your AI writes a point, its place in the video lights up and the point joins the list, ready to click.

Each time is checked against the captions before you see it. **Stop** cancels at any moment.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/detail-selector.webp" alt="The detail selector open on In-depth: a field of marks across the video's runtime reading about 36 points, a 0:00 to 1:12:42 scale beneath it, and Brief, Standard and In-depth as three stops"></td>
<td valign="top">

### Three levels of detail

**Brief** marks the major sections. **Standard** is the default. **In-depth** keeps the names, numbers and conclusions.

The selector draws what you are picking: a field of marks across the video's runtime, one lit for every point that level returns, with the count read out above it. The panel behind dims and blurs while you choose.

Counts come from the video's real runtime, so a two-hour talk earns more rows than a ten-minute clip — [see the density model](#detail-levels).

</td>
</tr>
<tr>
<td><img src="docs/screenshots/overview.webp" alt="The overview: 'The next boom will come from defence, not consumer technology.' in bold, then two supporting claims with the times 3:57 and 6:28"></td>
<td valign="top">

### An overview before the outline

The main point in one sentence, then a claim or two behind it. Each claim carries the time it is said, so you can check it with a click.

Enough to decide in five seconds whether to keep going.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/click-timestamp.webp" alt="A list of points, with the one playing now, 04:29 Purchase commitments as a moat, marked by a red pill with a play triangle"></td>
<td valign="top">

### Every row jumps the video

This is the whole point: click a row and the video seeks to that moment. The entire row is the target, not just the timestamp.

The point playing now stays marked as the video moves, so the list always shows you where you are.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/timestamp-row-expanded.webp" alt="An open point with its explanation, and beneath it a short note on the underlined word CoWoS, labelled An aside from AI, not said in the video"></td>
<td valign="top">

### Open a point for the detail

Headings stay scannable. Expand one for the explanation behind it.

Often that answers the question, and the video never has to play at all. Words you may not know are underlined: tap one for a short explanation, labelled as the AI's own background rather than something the video said.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/live-aside.webp" alt="A live aside over the top right corner of a playing video: the word Enlightenment, a line and a half saying what it was, the label An aside from AI, not said in the video, and a Settings button"></td>
<td valign="top">

### Know the word as it's said

As the video plays, a short aside comes up when someone says a name or word they don't explain. It opens inside the point that is playing, or on the video when you can't see the panel, as in full screen.

On the video it starts as just the word. Point at it to read the rest, ignore it and it leaves. Where it appears, and whether it appears at all, is up to you.

</td>
</tr>
<tr>
<td><img src="docs/screenshots/panel-collapsed.webp" alt="The panel collapsed to a single header row with its detail pill, a copy button and an arrow to open it again"></td>
<td valign="top">

### Collapse it when you're watching

The panel folds to a single bar and stays out of the way until you want it back.

To get a different level of detail, open the detail pill, pick one and press **Rewrite**. If that fails, the summary you had is still there.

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
| 🔑 **An API key** | Free to obtain from [Google, for the Gemini API](https://aistudio.google.com/apikey) |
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

**That's it — the extension is installed.** A YouTube video opens by itself: a walkthrough of a few minutes that shows how it works and connects your AI. Finish it and you can skip Step 3.

<br>

### Step 3 — Connect an AI

The extension does not include an AI model. You point it at a provider you have an account with, and your key stays on your machine.

**Pay for ChatGPT?** You don't need a key. Choose **ChatGPT** in the walkthrough, or press **Continue with ChatGPT** in settings, under **Your AI**. You sign in on OpenAI's own page, once, and summaries use your plan. Works with Go, Plus, Pro and Business, on any computer.

| Provider | Free tier? | Where to get a key | Default model |
|---|:---:|---|---|
| **Gemini API** ⭐ | ✅ Yes — no billing setup needed | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | `gemini-flash-lite-latest` |
| **OpenAI** | ❌ Paid | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | `gpt-4o-mini` |
| **Anthropic** | ❌ Paid | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) | `claude-haiku-4-5-20251001` |
| **Any OpenAI-compatible endpoint** | — | Your own URL — Mistral, Groq, DeepSeek, OpenRouter, Together, a local model, anything that speaks the OpenAI chat API | Yours to list |

⭐ **New here? Start with Gemini.** It is free, needs no card, and takes about a minute. Any provider that is not in the table is reached by its address: paste it where a key goes, and settings asks the server which models it has.

1. If you skipped the walkthrough, every route leads to the same page, **Your AI** in settings: press **Claude**, **Gemini** or **I have an API key** in the panel or in the popup behind the toolbar icon, open the **⚙ gear icon** in the panel, or right-click the toolbar icon and choose **Options**. **Continue with ChatGPT** needs no page at all: it opens OpenAI's sign-in window. Until an AI is connected, the toolbar icon carries a red **!**.
2. Choose who should write. For the free one, press **Connect** beside Gemini, then **A free key**, and it takes you to Google's page for it. If you already hold a key, choose **Paste a key**. (A ChatGPT Plus or Claude Pro subscription is not an API key. To use one of those, see above for ChatGPT and below for Claude and Gemini.)
3. Paste the key. There is nothing else to press, and you don't have to say which provider it came from: the key's own shape identifies it, and it is checked with that provider before anything is saved.
4. Connect a second one if you like. The first in the list writes, and if it can't, the next steps in, in the order you drag them into. One that says its plan is used up until six is left alone until six.

<div align="center">
<img src="docs/screenshots/settings-your-ai.webp" width="820" alt="The Your AI settings page: Claude writes your summaries, and if it can't, Gemini steps in, then ChatGPT. Each has a model to choose and a handle to drag it by, beside an eclipse with Claude's mark in the middle">
</div>

<p align="center"><sup>Claude writes. If it can't, Gemini steps in, then ChatGPT.</sup></p>

#### Or use your Claude or Gemini subscription (Mac)

If you pay for Claude, ChatGPT or Google AI (Gemini), summaries can come out of that plan instead of API credits. The extension can't run programs itself, so a small helper does it: the browser starts it when needed, and it runs the **Claude Code**, **Codex** or **Gemini / Antigravity (`agy`)** command-line tool you're already signed into.

1. Sign in to the tool you want to use: run `claude` and `/login` for Claude, sign in to the ChatGPT or Codex app for ChatGPT, or sign in to the Gemini app (or run `agy`) for Gemini.
2. The walkthrough gives you one line to paste in Terminal, and moves on by itself when it is done. You can also install the helper from the extension's folder (rerun it after updating):

   ```bash
   bash native-host/install.sh
   ```

   It registers the helper with Arc, Dia, Chrome, Brave, Edge and the other Chromium browsers it finds. Running the store build too? Add its id: `bash native-host/install.sh <your-unpacked-id> <store-id>`. To remove it: `bash native-host/install.sh --uninstall`.
3. In settings, under **Your AI**, press **Connect** beside Claude, ChatGPT or Gemini. It says **Ready, on this Mac** when the helper has found it. ChatGPT uses the helper when it is there, and OpenAI's sign-in when it isn't.

Summaries count against your plan's usage limits, and are a little slower than an API key, since each one starts the tool. When a plan runs out, the panel says when it resets.

<br>

### Step 4 — Your first summary

1. Open any YouTube video that has captions.
2. Find the **Timestamped Summary** panel at the top of the right-hand sidebar.
3. Optionally set the detail level with the chip in the header.
4. Click **Generate summary**. With Claude and Gemini, points appear as they are written, and you can click them straight away. ChatGPT does too when you signed in, and sends it whole at the end through the helper. A multi-hour video takes longer, because it is summarised in parts. Press **Stop** to cancel.
5. **Click any timestamp** to jump the video there. Click a row's chevron to read the detail behind it.

### Watch the short version

Under the overview, press **Watch the 5 min version**. YouTube plays the moments that matter in order and skips the rest. The suggested length depends on the video.

- **The list is the playlist.** Points that aren't included step back. Click one that is to jump to it, or one that isn't to return to the full video from there.
- **The small player at the bottom** pauses, skips to the next part and changes the length, from 30 seconds to 15 minutes depending on the video. **×** closes it and the video plays on from where you are.
- **An ad, another video or moving the playhead somewhere else** ends it. It never fights you for the player. After an ad, the line under the overview offers to continue.

The model marks standout moments in the same request that writes the summary, so the short version costs nothing extra and changing the length is instant. The extension builds it from validated points, spread across the video and ending at sentence breaks where the captions allow. It never runs longer than half the video. If there is less than a minute of material, or too few usable moments, the line doesn't appear. YouTube controls seeking and buffering, so you may see a brief pause at a jump.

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
<summary><b>The panel asks "Who should write your summaries?"</b></summary>

<br>

No AI is connected yet, so nothing can be written. Pick one. **Continue with ChatGPT** opens OpenAI's sign-in window, **Claude** and **Gemini** open settings at their first step, and **I have an API key** takes a key from any provider. The toolbar icon carries a red **!** for as long as this is true, and clicking it asks the same question. **Generate summary** appears the moment one is connected, with nothing to reload.

</details>

<details>
<summary><b>"No captions for this video" or "Couldn't read the captions"</b></summary>

<br>

The extension summarises what was *said*, so it needs a caption track.

You don't need to turn on **CC**: when there is no transcript, the extension loads the captions itself. If it says **Play the video first**, press play, since YouTube only loads captions once a video has started. For anything else, refresh the page and try again.

Some videos genuinely have no transcript — the creator disabled captions and YouTube's automatic ones never ran. There is nothing to summarise in that case.

**Members-only videos** work if your signed-in account can actually play them. **Live streams in progress** are not supported.

</details>

<details>
<summary><b>The summary stopped partway, or timed out</b></summary>

<br>

The panel gives up after two minutes without progress. Long videos are summarised in parts and each part re-arms that clock, so a genuine timeout usually means the provider is slow or overloaded.

- Click **Try again**, which is offered on every error, or **Switch** to another AI you have set up.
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

You were on a version that asked for the helper permission later on, and some browsers only pass a new permission to parts of the extension that start afterwards. The extension restarts itself to pick it up, which closes its settings tab. Refresh the YouTube page and generate again. If the panel then says the browser hasn't connected your subscription, open settings and press the button beside it, or quit and reopen the browser.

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
    B -- "no / missing" --> D["<b>Caption fallback</b><br/>has the player load its track"]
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

In plain terms: the extension reads the transcript YouTube already has, hands it to the model you configured along with the video's title and description and a prompt that forbids inventing timestamps, then *checks the answer against the transcript* before letting it near the screen. A summary you can click is only useful if the times are real, so nothing is trusted on the model's word.

### Design decisions worth knowing

<details>
<summary><b>Long videos are summarised in windows, not in one giant request</b></summary>

<br>

A five-hour transcript does not survive a single request. The model reads a hundred thousand tokens of cues and then has to hold an even, hour-by-hour plan across one very long answer — what it actually does is thin out as it goes, or drop a stretch entirely, which is how a summary ends up jumping from 3:09 to 5:08. No prompt fixes that reliably, because the instruction competes with the model's own pull toward a shorter answer, and that pull grows with input length.

So above **90 minutes**, the video is split into consecutive **~45-minute windows**, each its own request over its own slice of the transcript. A window cannot be skipped, because there is nothing else in the request to skip it for. The windows are ordered and disjoint, so their summaries concatenate into one timeline that still validates against the full cue list.

Token cost is roughly unchanged — the same transcript is read once either way — so this buys coverage rather than spending tokens for it.

</details>

<details>
<summary><b>Takeaways are compressed, then checked for what got lost</b></summary>

<br>

Asked for "the key takeaways" in one request, a model forgets most of a long video: on a two and a half hour conversation it noticed 22 ideas. So the work is split. First every idea is listed, from about 20 minutes of transcript at a time, which found over 120 in the same video. Then those are written down to a short list, and you can start reading. Behind that, a second pass goes through the ideas one by one and asks whether you could learn each from the list. What is missing is put back, and anything nobody said is taken out.

The model never writes a time. Each idea is matched to a real caption when it is found, and a takeaway only points to ideas by number.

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

So the store is closed to page contexts entirely (`TRUSTED_CONTEXTS`), reasserted on every service-worker start rather than only on install. Nothing the panel renders needs a key: it asks the background for a handful of display preferences plus **one boolean** saying whether any provider is configured. The one thing more it can learn is the names of the AIs you have set up, and only when one of them fails, so it can offer the others.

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

In the other direction, the transcript is passed to the model as *data, not instructions*: the prompt states outright that text in the transcript which looks like a command — including a request to ignore the rules — is content to be summarised, never followed. The title and description get the same treatment, and one more rule: they can correct the spelling of a name the captions misheard, but a point has to come from the transcript.

</details>

<details>
<summary><b>The caption fallback, and what it retains</b></summary>

<br>

When YouTube's transcript panel is missing or unreadable, a script that starts with the page keeps copies of caption responses the player loads through `fetch` or `XMLHttpRequest`, so the fallback can use text the player already received even when a second request for it would be refused.

Those copies live in the page's memory only: at most **four tracks**, keyed by language and kind, cleared on navigation, never persisted. Request tokens, signatures and headers are not retained, and only `/api/timedtext` responses for the video currently open are considered. When the player has not loaded any captions yet, the fallback switches CC on for the fraction of a second that takes, with the text hidden, then puts CC back as you had it. It never plays, pauses or seeks, and needs no additional permissions.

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
<img src="docs/screenshots/settings-summaries.webp" width="820" alt="The Summary settings page: the Glow look chosen from six small moons, detail as 7, 15 or 30 points an hour, and light or dark, beside a large Moon lit in Glow's colors and the real panel wearing it">
</div>

<p align="center"><sup>The look, detail, and light or dark, on the real panel as you choose them. Live asides have a page of their own.</sup></p>

<div align="center">
<img src="docs/screenshots/themes.webp" width="820" alt="The same summary in the six themes: Refined, Glow in the pink and red of the video, Ink in black and white with big type, Studio with an orange light, Cards with outlined sections, and Marker with a pink highlighter through the main point">
</div>

<p align="center"><sup>The six themes: Refined, Glow and Ink, then Studio, Cards and Marker. Each has a light version too.</sup></p>

## Features

| | |
|---|---|
| **Click-to-seek** | Every point is a link into the video |
| **Live writing** | Watch each point land and light up its place in the video, checked against the captions first |
| **Short version** | Play only the moments that matter, from 30 seconds to 15 minutes depending on the video |
| **Takeaways** | A tab beside the summary with what the whole video adds up to, gathered by idea instead of by time. Say how long you have and it unfolds to fit, from one line to every specific, each with its moment. Checked against every idea found in the video, so little is lost and nothing is added. Made only when you open the tab |
| **Asides** | Tap an underlined name or term, in the overview or a point, for a line or two of background, labelled as the AI's own. Checked against what was being said; with a subscription, unknown names are looked up on the web. Words a point's text doesn't mention are listed under it as **More on** |
| **Live asides** | The same asides come up by themselves as their words are said: inside the point that is playing, or on the video when the panel is out of sight, as in full screen. Just the word, or the whole aside. It folds away once there was time to read it, and pausing the video brings the last one back. Yours to choose, or turn off, in settings |
| **Pictures** | A picture from Wikipedia in the asides about people, places and things, when the AI judges that seeing it explains more than the words do. Never a logo. Can be turned off in settings |
| **Follows playback** | The row playing now highlights itself; one control scrolls the list back to it |
| **Overview** | The main point in one sentence, and the claims behind it with the time each is said |
| **Provenance** | Open the detail pill on a summary to see which model wrote it, or to rewrite it at another level |
| **Copy** | Copy the whole summary with its times, the takeaways at the length you are reading, or diagnostics with keys and signed URLs stripped |
| **Collapsible** | Collapse the panel, or expand individual points |
| **Six themes** | Refined, Glow (takes its color from the video), Ink, Studio, Cards and Marker (its pen matches the video, or stays the one you choose), each in light and dark |
| **Another AI steps in** | With two or more connected, the next in line writes when the first can't. You set the order |
| **Custom endpoints** | Any OpenAI-compatible API, including a local model |
| **Recovers from a missing transcript** | Falls back to the player's own caption track |
| **Handles members-only videos** | If your signed-in account can play it, it can be summarised |
| **Errors you can act on** | Every failure is categorised, explained, and offers Retry — plus Open settings where that's the fix |
| **Local stats** | Summaries generated and estimated time saved, kept on your machine and shown under **Your stats** |

<div align="right"><a href="#timestamped-summary-for-youtube">↑ back to top</a></div>

<br>

## Privacy and data handling

> [!NOTE]
> **No backend, no account, no telemetry.** Nothing about your viewing is collected, and the project has no server to collect it with. The only network requests the extension makes are to YouTube (which you were already talking to), to the provider whose key you supplied (or OpenAI, if you signed in with ChatGPT), and to Wikipedia for pictures, which you can turn off.

**What leaves your machine, and when**

- **Nothing at all until you press Generate summary.** The panel is inert until then.
- When you do, **the video's transcript, title and description are sent to the provider that generates the summary** — for members-only videos too. That is the first AI in your list. If it fails and you have connected others, they are sent to the next one.
- Once a summary is on screen, **its asides go back to that same provider once**, with the few words spoken around each, to check they mean what was meant. With a Claude, ChatGPT or Gemini subscription, that service may also search the web for a name it doesn't know. With an API key nothing is searched.
- At the same time, **the names in the asides are looked up on Wikipedia** to find pictures. It gets the names ("Bastille", "Alan Turing"), and your browser loads the few pictures that are used from it. The request says nothing else about the video, but as with any site you visit, Wikipedia sees your IP address. Turn off **Pictures in asides** in settings and Wikipedia is never contacted.
- **When you open the Takeaways tab**, the transcript, title and description are sent to your provider again, in a few requests. If you never open the tab, that never happens.
- Keys being stored locally is *not* the same as local AI: the summarising happens on the provider's servers unless you point a custom provider at a local endpoint.

**What stays on your machine**

- API keys, preferences and stats live in this browser's `storage.local`, restricted to the extension's own pages. The in-page panel cannot read it. If you signed in with ChatGPT, the token OpenAI gave this browser is kept there too. **Disconnect** cancels it at OpenAI and removes it.
- The ticket from the walkthrough, with the name you typed and the title of the first video you summarized, is kept there and goes nowhere. It is the only video that is remembered.
- Completed summaries stay in memory in the tab and disappear on refresh. Finished parts of an interrupted generation can be reused for retries in the same browser session. So the Takeaways tab doesn't have to read the captions again, the transcript of the last video summarized in a tab is kept in that session's memory, which is never written to disk.
- Captured caption responses stay in the YouTube page's memory — at most four tracks, cleared on navigation, never persisted.
- Copied diagnostics are stripped of keys, signed URLs and query strings before reaching the clipboard.

**Permissions, and why each one exists**

| Permission | Why it's needed |
|---|---|
| `*://*.youtube.com/*` | Read the transcript and render the panel. This is the only site the extension runs on. |
| `generativelanguage.googleapis.com`, `api.openai.com`, `api.anthropic.com` | Call the three built-in providers. Requests only go to the one you configured. |
| `127.0.0.1` | Your own computer. OpenAI's sign-in hands its answer to an address there, and the extension reads it from the window's address bar. Nothing is listening on it and nothing is sent to it. |
| `nativeMessaging` | Talk to the helper on your Mac, if you installed it |
| `storage` | Keep your key and preferences, in a store closed to page contexts |
| `scripting` | Read the transcript, title and description out of the page on request |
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
> The panel can be worked on without an extension-reload loop: serve the repo root and open **`/dev/preview.html`**, which loads the real `ui-builder.js` and every theme against a sample summary with stubbed `chrome.*` APIs.

**Project layout**

| Path | What lives there |
|---|---|
| `background/service-worker.js` | Provider calls, request lifecycle, anything touching API keys |
| `scripts/` | Content scripts: extraction, caption fallback, panel rendering, validation |
| `scripts/walkthrough/` | The first run on YouTube, loaded into its own tab only. `dev/walkthrough/` plays it without the extension |
| `options/` | Settings page. `dev/options.html` opens it without the extension |
| `styles/` | `content.css` (structure), `skin-quiet.css` (the panel's look, Refined), `themes.css` (the other five themes), `live-asides.css` and `takeaways.css` |
| `tests/` | `node:test` suites plus the browser harness |
| `dev/preview.html` | Panel harness with stubbed `chrome.*` APIs |
| `tools/` | Manifest check, version bump, changelog notes, release packaging |

**Two boundaries worth keeping**

1. **API keys never enter a content script.** The page side asks the background for display preferences and one boolean, with the ways to connect an AI when there is none, and is told the names of your AIs when one fails. Keep it that way.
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
