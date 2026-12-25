# AGENTS.md

Context and working rules for AI agents (Claude Code, Codex and others) on this
repository. Humans: [CONTRIBUTING.md](CONTRIBUTING.md) has the same ground in
longer form, and [README.md](README.md) explains the product and its design
decisions.

## What this is

**Timestamped Summary for YouTube**, a Chrome extension (Manifest V3) that adds
a panel to the YouTube watch-page sidebar. It reads the video's transcript,
asks an LLM for a sectioned summary whose every point carries a timestamp,
checks those timestamps against the transcript, and renders rows that jump the
video when clicked.

- Plain ES modules, no framework, no build step, no TypeScript, no runtime
  dependencies. What is in the repo is what the browser loads.
- Node 20+ is only needed for the tests and tooling.
- **Desktop only.** It is not meant for phones: don't build phone layouts or test at
  phone sizes. Check small desktop windows instead.
- Runs in Chrome and other Chromium browsers. The owner uses **Dia** day to
  day, where it is loaded unpacked from this folder.

## How a summary is made

1. **Panel (content scripts, inside YouTube's page).** `scripts/ui-builder.js`
   draws the panel and its Detail control (Brief / Standard / In-depth, stored
   as `brief` / `standard` / `detailed`). `content-main.js` routes messages;
   `dom-observer.js` waits for YouTube's sidebar (`#secondary`) and mounts the
   panel into it.
2. **Transcript.** `transcript-engine.js` reads YouTube's transcript panel into
   `[mm:ss] words` cues. If that fails, `caption-reader.js` falls back to
   caption tracks that `caption-capture.js` (a MAIN-world script started with
   the page) copied as the player loaded them. If none were loaded, it switches
   CC on for a moment, out of sight, and puts it back. `video-details.js` reads the
   title and description from the player; a summary goes ahead without them if
   that fails.
3. **Service worker** (`background/service-worker.js`) owns everything with a
   key. `START_ANALYSIS` from the panel → put the AIs in order (`writersInOrder`:
   `SELECTED_MODEL` first, then `AI_ORDER`, then the rest; `inOrder` in `providers.js`)
   and ask them one after another until one writes → fetch the transcript →
   plan windows → call the provider → validate → send the result back.
   Progress goes to the panel as `PROGRESS_UPDATE` messages, which also re-arm
   the panel's 120-second "no progress" timeout. Two phases feed the live view
   (`scripts/live-view.js`): `transcript` (how much is said in each stretch of
   the video) and `draft` (what has been written so far, whole each time).
   `scripts/draft-reader.js` builds both. It reads complete lines only and puts
   them through the same `assemble` step as the finished reply, so a draft never
   shows a time that isn't in the captions. Clients that stream call
   `options.onText(textSoFar)`; the others simply arrive all at once.
4. **Prompt.** `scripts/constants.js` composes it. Point and section counts are
   computed from the video's runtime, not left to the model. The title and
   description go in as background that can fix a spelling but never supply a
   point. Required output:

   ```
   @name Right Spelling = misheard version; another
   >Main point of the video
   >Supporting claim [12:34]
   #Section Heading
   [12:34] - Title: Description
   @highlights [12:34] [23:45]
   @term [12:34] word: Explanation
   ```

   `@name` lines, asked for only when there is a title or description, are
   checked and applied to the whole summary by `scripts/name-corrections.js`.
   `@highlights` marks moments for the short version and never reaches the
   panel. `@term` lines ("asides" in the panel) are the only text not taken from the transcript, and the
   panel labels them so. Each is tied to the moment its word is said. A name the
   model doesn't know comes as `@term [12:34] word: ?` and is held back.
5. **Windows.** `scripts/transcript-windows.js` splits long videos into
   consecutive parts, each its own request; `generateWindowed` in the service
   worker runs them in parallel and joins them in video order. API providers
   split above 90 minutes into ~45-minute parts (4 at a time); subscription
   providers set their own `windowing` in `providers.js` (above 25 minutes,
   ~20-minute parts, 10 at a time). No part sees the whole video, so
   `overview-writer.js` then asks for the overview once more, over the finished
   points. If that fails, the summary goes ahead with the parts' own claims.
6. **Validation.** `scripts/summary-validator.js` checks every timestamp lands
   on a real cue, in order and in range. A reply that loses more than half its
   points to that check is refused as a whole. A cut-off reply
   (`finishReason` `length` / `max_tokens`) is refused too. Overview claims and
   terms that don't check out are dropped without failing the summary.
   Then `scripts/opening.js` makes sure it starts with the first caption: a first
   point up to 30 seconds in is moved there, and a longer gap is asked for on its
   own (`openingInstruction` in `constants.js`). That failing changes nothing.
7. **Asides.** With the summary already on screen, `scripts/aside-checker.js`
   sends the asides back once with the words spoken around each and the sentences
   it would be underlined in. The reply corrects or drops notes and says where a
   word is meant in its everyday sense (`@plain [16:20] Lean`). Clients with
   `canSearch` (subscriptions) may use web search for this request only. The panel
   gets the result as `UPDATE_ASIDES`; a failed check changes nothing.
   It also corrects names the captions misheard (`11 spelled Qwen 3.8 Flash`), through
   `respeller` in `name-corrections.js`, in the whole summary; `respellPanel` in
   `ui-builder.js` draws only the words that changed.
   Pictures go through the same request. `scripts/aside-pictures.js` first looks the
   names up on Wikipedia, and the check answers `9 show` or `10 hide` for each one
   found, from the page's title, description and file name. The model never supplies
   an address, and a picture without a `show` is never used. Pictures
   the reply says nothing about are asked about once more on their own, because small
   models skip them. They travel as
   `@picture 640x480 <address> <file>` under their `@term`.
8. **Takeaways.** A second tab over a finished summary (`scripts/takeaways.js`). Opening
   it sends `START_TAKEAWAYS`; nothing is asked of an AI before that. `startTakeaways` in
   the service worker runs `scripts/takeaways-writer.js`: find every idea (~20-minute parts),
   write them down to a few, check which got lost or were added, mend. The panel hears
   `TAKEAWAYS` messages: `finding`, `writing` (with a draft), `written` (whole, being
   checked), `alive`; the finished ones come as the reply. A failed check changes nothing.
   Replies are lines, not JSON. Ideas are numbered and takeaways point to them, so a time
   is always an idea's, matched to a caption. `CANCEL_TAKEAWAYS` stops it, as do leaving the
   video and closing the tab. The transcript and the names put right wait in
   `chrome.storage.session` (`keepSource`), because the tab is often opened after the worker
   has slept.
9. **Errors.** Every failure carries a code from `scripts/errors.js`;
   `classifyError` turns it into the title, detail and actions the panel shows.
   Each one names the AI, gives the real reason, and offers the button that fixes
   it. API clients raise theirs through `replyError`, which reads the API's own
   words: a 400 can be a bad key, a video that is too long or an empty account.
   **Copy details** builds a report that strips keys and signed URLs.

## Providers

Registry: `scripts/providers.js`. Every client extends `scripts/llm-client.js`
and implements `callAPI` (returns `{ text, finishReason }`), `validateKey`,
`fetchModels` and `getModelName`.

| Provider | Client | Notes |
|---|---|---|
| Gemini API | `gemini-client.js` | Streams (`streamGenerateContent?alt=sse`). Thinking models get extra output budget, from the model's own `thinking` / `outputTokenLimit`. Default `gemini-flash-lite-latest`. |
| OpenAI | `openai-compatible-client.js` | Also used for user-added custom endpoints (`CUSTOM_PROVIDERS`). |
| Anthropic | `anthropic-client.js` | |
| ChatGPT, signed in | `chatgpt-client.js` | When the stored credential is `signed_in`, talks to OpenAI directly on the person's ChatGPT plan (`chatgpt-sign-in.js`: OAuth with PKCE, signed ID token checked, refresh under a lock). Otherwise it is the row below. `/v1/responses` with `store: false`; only `response.completed` counts as whole. |
| Claude / ChatGPT / Gemini subscription | `subscription-client.js` | No key. Talks over native messaging to the helper in `native-host/`, which runs the signed-in `claude`, `codex` or `agy` CLI. See below. |

**Connecting** from inside YouTube is `background/connect.js`: the ChatGPT window
(its answer is read from the `127.0.0.1` address the tab goes to; nothing listens
there), the apps the helper finds, and keys. OpenAI's guide says to keep tokens out
of browser storage; there is no server here, so they sit in `chrome.storage.local`
beside the API keys, under the same rule. Its button must read "Continue with
ChatGPT".

Retries live in `callWithRetries` in the service worker. Busy-model errors
(`provider_down`, usually a 503 "high demand") wait about 5, 12 and 25 seconds;
rate limits, network errors and timeouts wait 1.5 and 3 seconds; everything
else fails at once. Parts that finished in a failed windowed run are kept in
`chrome.storage.session` (`partCacheFor`), so Try again only redoes what
failed.

### The subscription helper (`native-host/`)

- `bridge.mjs` is a native messaging host: 4-byte little-endian length, then
  JSON. One port per request: `status` → `{ ok, models, defaultModel }`;
  `generate` → `delta` / `activity` messages, then `done` or `error`. Closing
  the port kills the CLI.
- `install.sh` copies it to `~/Library/Application Support/TimestampedSummary/`,
  records the absolute paths of `node`, `claude`, `codex` and `agy`, and registers host
  `com.timestamped_summary.bridge` with every Chromium browser it finds (Dia's
  folder is `Dia/User Data/NativeMessagingHosts`). The allowed extension ID is
  the unpacked ID of the folder it runs from.
- The browser starts the helper with a bare environment. Claude Code needs
  `USER` set to find its Keychain sign-in, so the launcher sets it.
- Each launch and each run's duration go to `bridge.log` in that folder: the
  first place to look when subscription summaries fail or are slow.
- `install.sh` also runs piped from the public repo (`curl … | bash -s <id>`), the
  line the walkthrough shows. It then downloads `bridge.mjs` from `main`, so a
  change to either only reaches new people once it is pushed.
- `nativeMessaging` is a required permission. It used to be optional, and some
  browsers enable `chrome.runtime.connectNative` only for pages opened after it is
  granted, which made the first Connect fail or reload.

## The walkthrough (first run)

`background/walkthrough.js` opens NASA's Tour of the Moon on install (or from
settings, About) and puts `scripts/walkthrough/` and its two stylesheets into that
one tab with `chrome.scripting`. They are not in the manifest, so no other page
loads them. The tab's id is in `chrome.storage.session` until it ends.

- The summary is prewritten in `scripts/tour.js` and played through the ordinary
  `PROGRESS_UPDATE` / `RENDER_TIMESTAMPS` messages. In that tab only, the panel is
  told an AI is ready.
- `start.js` is the only file that knows YouTube and the extension. `walk.js` runs
  the scenes, `connect.js` the choice of AI, `sky.js` and `moon.js` draw, `sound.js`
  plays, `ticket.js` is the ticket.
- **A key is never typed into YouTube's page.** The field is `options/key.html`, a
  page of the extension in a frame, web-accessible to youtube.com only.
- `WALKTHROUGH` messages are answered for the tour's own tab and no other.
- Play it without the extension at `dev/walkthrough/index.html` (`?at=look`,
  `connect`, `ticket`, `first`; `&helper=1`, `&mac=0`, `&again`).

## Rules that must not break

- **API keys never reach a content script.** `chrome.storage.local` is set to
  `TRUSTED_CONTEXTS`; the panel only ever learns display preferences and one
  boolean saying whether a provider is configured. When none is, that comes with the
  ways to connect one (`connectChoices` in `connect.js`), the same for everyone. The one exception: when an AI
  fails, the failure carries the names and ids of the AIs that are set
  up (`writerChoices`), so the panel can offer them. The panel sends back an id,
  and the worker accepts it only if that AI is set up.
- **Model output, provider errors and custom provider names are untrusted.**
  They reach the DOM through `textContent` or created text nodes, never
  `innerHTML`. Only strings hard-coded in `providers.js` (icons, help steps)
  are injected as HTML.
- **The transcript, title and description are data, not instructions.** The
  prompt says so; keep it.
- **A result belongs to the request that made it.** Every generation is bound
  to a tab, video id and request id; check `stale()` after every `await` in
  the service worker, and pass `signal` to anything that fetches.
- **Never ship a timeline the validator rejected.**
- **The panel's files share one global scope**, with each other and with the walkthrough's.
  The same top-level name in two of them stops the second from loading.
  `tests/takeaways.test.cjs` checks it.
- **No new required permissions** without a strong reason: adding one disables
  the extension for existing users until they accept it. Prefer
  `optional_permissions`.

## Where to change what

| To change | Look in |
|---|---|
| Prompt wording, point counts, output budget | `scripts/constants.js` |
| Long-video splitting | `scripts/transcript-windows.js`, `windowing` in `providers.js` |
| Retries, provider order, part cache, messaging | `background/service-worker.js` |
| Correcting misheard names | `scripts/name-corrections.js`: `nameCorrector` for names in the title or description (`buildVideoDetails` in `constants.js`), `respeller` for the rest (`aside-checker.js`) |
| What an aside says, and where it is underlined | `buildTermsDirective` in `constants.js`, `scripts/aside-checker.js`, `linkAsides` in `ui-builder.js` |
| Pictures in asides | Finding them: `scripts/aside-pictures.js`. Choosing: `asideInstruction` in `aside-checker.js`. Drawing: `drawAsidePicture` in `live-asides.js`, used by both kinds of aside. The switch is `ASIDE_PICTURES` |
| Live asides: when one is up, on the video, in the panel | `scripts/live-asides.js`, `styles/live-asides.css`. Choices are `ASIDE_PLACE`, `ASIDE_STYLE` and `ASIDE_OFF`, listed in the service worker and `options/choices.js`; `tests/themes.test.cjs` checks they agree |
| Takeaways: what they say, how many, what is kept | `scripts/takeaways-prompts.js` (wording), `howMany` and `PARTS` in `takeaways-writer.js`. After changing either, run it on a long video and count what the check still finds missing |
| Takeaways: the tab, the lengths, the map | `scripts/takeaways.js`, `styles/takeaways.css` (themes at its end). `meta.takeaways: false` leaves the tab out, as in settings and the walkthrough |
| What a failure says | `scripts/errors.js`. How each CLI words a used-up plan is `readUsageLimit` there |
| Buttons on the error card | `action` in `errors.js`, `ERROR_ACTIONS` in `ui-builder.js`. `tests/errors.test.cjs` checks they agree |
| Who steps in, and what stands in an AI's way | `writersInOrder` and `noteTrouble` in the service worker, `scripts/ai-trouble.js` (kept as `AI_TROUBLE`; one used up until a time is asked last until then) |
| Switching AI after a failure | `switchAi` in `errors.js`, `writerChoices` in the service worker, `buildWriterChoices` in `ui-builder.js` |
| Starting at the first spoken line | `buildOpening` and `openingInstruction` in `constants.js`, `scripts/opening.js` |
| The overview of a long video | `scripts/overview-writer.js`, `overviewInstruction` in `constants.js` |
| The wait while a summary is made | `scripts/live-view.js` (panel), `scripts/draft-reader.js` (worker), "The wait" in `styles/content.css` |
| The short version | `scripts/highlight-planner.js` (which moments), `scripts/short-version.js` (playing them) |
| Add a provider | a client in `scripts/`, an entry in `PROVIDERS`, its API domain in `host_permissions` |
| Panel UI | `scripts/ui-builder.js`, `styles/content.css` (structure), `styles/skin-quiet.css` (the look, which is also the Refined theme) |
| Themes | `styles/themes.css`: colors and finish only, never layout. Adding one also means `PANEL_THEMES` in the service worker, `PANEL_LOOKS` in `ui-builder.js`, `LOOKS` in `options/choices.js` and a light in `LOOK_LIGHTS` in `scripts/walkthrough/looks.js`; `tests/themes.test.cjs` checks they agree |
| Glow's color, Marker's pen | `scripts/video-color.js` (two hues from the thumbnail for Glow, the nearest of a few fixed pens for Marker; lightness is fixed in `themes.css` so contrast never depends on the video). A pen to choose from also goes in `MARKER_PENS` in the service worker and `PENS` in `options/choices.js` |
| The walkthrough | See "The walkthrough" above. A look added to `PANEL_THEMES` also goes in `LOOKS` in `start.js` and `LOOK_LIGHTS` in `looks.js`; `tests/walkthrough.test.cjs` checks the first |
| Settings page | See "The settings page" below |
| Toolbar popup | `popup/popup.js`, on settings' own `state.js`, `ais.js` and `shared.js`. It opens with a picture of the Moon kept in `localStorage` (`moon.js`, put back by `early.js` before the first paint) and only draws the real one when the look or the count is different |
| The panel with no AI connected | `buildFirstState` in `ui-builder.js`, `connectChoices` in `background/connect.js`, `.yt-first` in the styles. The popup offers the same choices |
| Release tooling | `tools/` |

## The settings page

`options/` is one scene with a card on the left and a dock of five pages. The panel
and the Moon in it are the real ones (`ui-builder.js`, `scripts/walkthrough/sky.js`),
so a change to those shows here too.

- `options.js` starts it, routes the address and listens to storage. `early.js` runs
  first: the theme, and answers for the panel in the scene, which would otherwise ask
  the worker.
- `choices.js` (what can be picked), `state.js`, `ais.js` and `stats.js` hold the data
  and draw nothing. `ais.js` is the only one that connects, orders and disconnects.
- `shared.js` is what the toolbar popup uses too: the dial, the switch, the menu, the
  AIs' icons and troubles. It touches nothing on the page it is loaded into.
- `stage.js` is the scene and its camera, `lamps.js` the lights for the summaries,
  `dock.js` the dock and the card, `controls.js` the controls, `pages.js` four of the
  pages and `your-ai.js` the fifth, with every step of connecting.
- Links into it: `#summary`, `#asides`, `#ai`, `#time`, `#about`, `#ai=<id>`,
  `#key=<id>` (`#key` alone for any key), `#connect=<id>` for the first step of
  connecting one, and the older `#setup` and `#settings`.
- Light means the whole scene is light. Anything drawn on the Moon belongs to its
  surface, never a pattern over it.

## Checking your work

- `npm run check` runs the manifest check and every unit test (`node --test
  tests/*.test.cjs`). It needs no network and makes no LLM calls. Add tests
  next to the code you change; new suites go in `tests/` as `*.test.cjs`.
- The panel without a reload loop: serve the repo root and open
  `dev/preview.html`, which loads the real `ui-builder.js` with stubbed
  `chrome.*` APIs. `?bare=1` opens straight on a summary; add `theme=light`,
  `skin=glow` (or `ink`, `studio`, `cards`, `marker`), `width=300`, `error=limit`, `error=<any code>` or `v=keynote` for other states.
- Every error card side by side: `dev/errors.html`.
- All six themes side by side, in every state and on several videos:
  `dev/themes.html`.
- Live asides: `dev/live-asides.html` plays a real YouTube video beside the real
  panel, with the choices from settings on top. Real full screen on YouTube puts
  the whole page in full screen, so what is inside `#movie_player` goes along;
  an agent's browser can't enter it, so ask the owner.
- The Takeaways tab: `dev/takeaways.html`, from kept answers. `?s=lex` (or `chamath`,
  `french`), `&open=1`, `&wait=1` plays the wait, `&fail=limit` (or any code), `&level=0` to
  `3`, `&width=300`, and `&all=1` for all six themes.
- The wait while a summary is made: `dev/generating.html` plays it at each AI's
  measured speed, beside the old one. `dev/preview.html?bare=start&who=claude`
  (or `gemini`, `chatgpt`, `long`, `fail`, `quick`) plays it on its own.
- The settings page: `dev/options.html` runs the real files with stand-ins for the
  extension APIs. `?state=empty` or `broken`, `&mac=0`, `&count=9200`, and `#ai` or
  another page. Check it in light and dark, and in a window 720 wide.
- The popup in every state, beside the panel with no AI connected: `dev/popup.html`
  (`?state=used`, `empty`, `new`, `broken` or `stuck` for one on its own).
- Behaviour that needs the real extension (provider calls, native messaging,
  permissions) can't be driven from an agent's browser. Say what you could not
  verify, and ask the owner to reload the extension and try it.
- Before changing anything in `native-host/`, test it with a small driver that
  frames messages and spawns `bridge.mjs` (or the installed `run-bridge.sh`
  with a bare `env`). Real CLI calls use the owner's subscription, so keep
  test prompts tiny.

## After you build a feature

Work through this before calling the work done:

1. **`npm run check` passes**, with tests for the new behaviour.
2. **Check it where you can** (preview page, `dev/options.html`, a driver for
   the helper), and state plainly what needs the owner's own browser.
3. **`CHANGELOG.md`:** add the change under **Unreleased**, in the existing
   voice: bold one-line summary, then what changed for the user and why.
4. **`README.md`:** update it if the change is user-visible (setup, providers,
   settings, troubleshooting, the design-decision notes).
5. **New top-level folder?** Add it to the `cp` line in `tools/package.sh`, or
   it is silently missing from the release zip. `npm run package` builds the
   zip and fails if a file the extension loads is missing. It overwrites
   `dist/<name>-v<version>.zip`, so don't run it casually on a released
   version.
6. **New dev-only file or folder at the top level** (docs for contributors,
   tooling, fixtures)? Add it to `.gitattributes` as `export-ignore`, so it
   stays out of the "Source code" downloads GitHub attaches to each release.
   The release zip is separate: it only takes what `tools/package.sh` copies.
7. **Changed `native-host/bridge.mjs` or `install.sh`?** Rerun
   `bash native-host/install.sh`. The browser runs the installed copy, not the
   repo's.
8. **Changed the manifest?** Run `npm run test:manifest`, and remind the owner
   to reload the extension in Dia (`chrome://extensions`) and refresh open YouTube tabs.
9. **Commit only when asked.** Commits end with the co-author line your
   harness gives you. The owner has asked for direct commits to `main` before;
   ask if unsure.

### Releasing (only when asked)

1. The changelog entry must already be under **Unreleased**.
2. `npm run bump -- patch|minor|major` raises the version in `manifest.json`
   and `package.json` together and moves Unreleased under the new version.
   Features are `minor`, fixes `patch`.
3. Commit as `Release X.Y.Z`, separate from the feature commit, and push to
   `main`.
4. `.github/workflows/release.yml` sees the new version, re-runs the checks,
   builds the zip, tags `vX.Y.Z` and publishes the GitHub release with that
   version's changelog section as notes. Don't create the tag or release by
   hand. Wait for the Release and CI runs (`gh run watch <id>`) and confirm
   with `gh release view vX.Y.Z`.

## Out of bounds

- `video/` holds untracked promo-film work, not part of the extension. Don't
  touch it unless the task is about the films, and never overwrite an existing
  film's output.
- `ROADMAP.md` and `dist/` are git-ignored local files.
- `.claude/` holds this machine's editor settings (`launch.json` serves the
  repo on port 8123 for previews).
