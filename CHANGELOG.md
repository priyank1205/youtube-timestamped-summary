# Changelog

Notable changes to the extension. Version numbers match `manifest.json`, and
every released version has an entry here and on the
[Releases page](https://github.com/priyank1205/youtube-timestamped-summary/releases).

Write new entries under **Unreleased** as you go; `npm run bump` moves that
section under the new version number when you release.

## Unreleased

## 1.17.0 — 2026-12-26

### Added

- **Takeaways: what the whole video adds up to.** A second tab beside the summary.
  The summary follows the clock; this follows the ideas, each gathered from
  wherever in the video it comes up, with the moments it came from. You say how
  long you have, from ten seconds to a few minutes, and the page unfolds to fit:
  the main line, then every takeaway, then why, then the specifics. A map of the
  video shows where each one comes from.
  - Nothing is sent until you open the tab. You can read as it is written, and
    go back to the summary while it works.
  - A long video is read in parts, so ideas said once, late, are found too. The
    takeaways are then checked against every idea that was found: what went missing
    is put back, and what the AI added of its own is taken out. In a test on a two
    and a half hour conversation, 114 of its 121 weightier ideas could be learned
    from 16 takeaways.
  - Copy gives you what is on screen, at the length you are reading.

## 1.16.0 — 2026-12-25

### Added

- **A first run you play, on YouTube itself.** Installing used to open a settings
  page that asked for a key before showing what the key was for. Now it opens
  NASA's Tour of the Moon with the summary already written. You press Generate,
  land on a place, pick a look, choose who writes, and leave with a ticket: a
  crater with your name on it. The first video you summarize yourself prints on
  its stub. It has its own music, made as you go, with a button to turn it off.
  Skip is always there, and **Replay the walkthrough** is in settings, under About.
- **Sign in with ChatGPT.** A ChatGPT plan now connects with OpenAI's own sign-in
  window: nothing to install, no key, on any computer. Summaries appear as they
  are written. If the Mac helper and the Codex app are there, those are still used
  first. **Disconnect** signs out at OpenAI too, and a used-up plan offers
  **Manage usage**.
- **Connecting Claude or Gemini takes one line.** The walkthrough gives you a line
  for Terminal, listens, and moves on by itself when the apps answer. If one is
  signed out or missing, it says which. The helper now also works in Dia, and no
  longer needs Node.js if the ChatGPT app is installed.

- **Your AIs step in for each other.** Connect more than one and they stand in line.
  The first writes your summaries. If it can't, the next one does, in the order you
  drag them into, and the panel says who is stepping in. One that says it is used up
  until six is left alone until six. This replaces **Auto**, and it now also holds if
  you had picked one AI: before, a used-up plan simply stopped you.

### Changed

- **Settings, made again from the ground up.** Everything is on five pages in a dock:
  Summary, Asides, Your AI, Your stats and About. On the right is the real thing, not
  a picture of it: point at a look and the panel wears it, turn asides on and one
  comes up on the video. Light mode is a real day, sky and all.
  - **Your AI** says in one sentence who writes and who is next, and what is wrong
    when something is, with the button that puts it right beside it. One field takes a
    key from any AI, or your own server's address. Disconnecting can be undone.
  - **Your stats** turns on a light on the dark side of the Moon for every summary.
  - **About** shows what leaves your browser, and where it goes.
- **The toolbar popup matches.** It opens on your Moon, with a light for every summary
  and the time you have saved, in your look's own light. Below are the things you
  change while watching: who writes, how much detail, and live asides. If an AI is
  used up it says when it is back, and if one needs fixing the button is right there.
- **The panel asks who should write, not for a key.** With no AI connected it offered
  one button, **Add API key**, even to people who already pay for ChatGPT. Now it
  offers ChatGPT, Claude and Gemini by name. **Continue with ChatGPT** opens OpenAI's
  window straight from the panel, and Generate is there when it closes. The others
  open settings at their own first step. The popup offers the same.
- **The ticket remembers its video.** The title of the first video you summarized is
  kept with your ticket, so it reads the same in settings. It stays in your browser.
- **The extension asks for two more permissions when it is installed**: to talk to
  the helper on your Mac, and to read `127.0.0.1`, the address on your own computer
  where OpenAI hands back its sign-in. Asking for the first one later is what made
  connecting a subscription fail or need a reload.

### Fixed

- **Summaries start where the video does.** One could begin at 2:47 because the AI
  found the opening too thin to mention, and nothing said what was missing. The
  first point now covers the opening, however it goes: "Fans greet him outside" is
  a fine first line. If the AI still skips it, that part is asked for once more on
  its own. When nobody speaks at first, the summary starts with the first words.
- **An aside on the video stays where it is.** In full screen, one you had
  pointed at could slide to the middle of the picture as the pointer left it.
  YouTube keeps the thumbnails of its end screen over the video from the first
  second, unseen, and the aside was making room for them. Now they only count
  once they show, and an aside you have touched never moves.
- **Misheard names are put right everywhere.** Captions write names the way they
  sound, so a video about Qwen came out as "Quen", even above a note that had it
  right. Until now only names in the title or description were corrected. The
  second look at the asides now corrects the spelling too, in the aside, the
  points, the overview and what you copy. It only ever changes a spelling, never a
  number, and leaves ordinary words alone.
- **Pictures in asides no longer depend on how careful the AI is.** A small model
  could answer "ok" to the whole list and leave every picture out, without a word
  about it. Every picture now needs an answer, and any that were skipped are asked
  about once more on their own. The check is also tried again when the AI is busy
  or over its limit, as the summary itself already was.

## 1.15.0 — 2026-12-24

### Added

- **Pictures in asides.** A person, a place or a machine now comes with a
  picture from Wikipedia: a face when a name is said, or what an Enigma machine
  looks like. In the panel it sits with the note, and on the video it stays small.
  Most words are ideas and get none. Your AI checks each picture first, so
  a video about Rust, the programming language, never shows rusty iron. Only the
  names are sent to Wikipedia, and a switch in settings turns this off. It needs
  no new permission.

### Changed

- **Asides no longer pile up in the list.** One that has been shown used to leave
  its word behind under the point, and after a while the list was half words. Now
  it folds away and the list stays as it was. To find one again, open its point:
  the word is underlined, or listed under the text as **More on**, which is new
  and covers words the summary never mentions. Pausing the video now brings back
  the last one in the panel too, not only on the video.

## 1.14.0 — 2026-12-24

### Added

- **Switch to another AI when one can't write the summary.** Whether it hit its
  limit, is busy, was signed out or didn't answer, the panel lists the other AIs
  you have set up, under **Summaries written by**. Pick one and it starts
  writing straight away. It is the same choice as in settings, so it stays until
  you change it. If a limit was reached and no other AI is set up, **Add another
  AI** opens settings.
- **Every error comes with the button that fixes it.** **Play and try again** when
  the video has to start first, **Refresh page** when that is what helps, **Try
  Standard** or **Try Brief** when a summary was cut off, and **Check the key** or
  **Pick a model**, which open that AI's own card in settings.

### Changed

- **Google Gemini is now called Gemini API**, so it can't be mistaken for the
  Gemini subscription.

### Fixed

- **A used-up plan now says so.** When your Claude, ChatGPT or Gemini plan ran out,
  the panel could say only "Something went wrong". It now names the plan and says
  when the allowance comes back, if the AI said. It also stops at once instead of
  trying a used-up plan again.
- **Errors give the real reason, and name the AI.** A signed-out subscription was
  told its API key was wrong. An empty API account and Gemini's daily free
  allowance both read as a short rate limit. A video too long for the model, or a
  model that was retired, could read as a bad key or a wrong address. Each now
  says what it is, and a reason the panel doesn't know is quoted as it came.
- **ChatGPT's own error messages reach the panel.** The helper was reading them
  from the wrong place. Rerun `bash native-host/install.sh` to get this one.

## 1.13.0 — 2026-12-24

### Added

- **Live asides.** While the video plays, a short aside comes up as a name or
  word is said that the video doesn't explain. Choose where in settings.
  **Adaptive**, the default, opens it inside the point that is playing, and
  moves to the video whenever you can't see the panel: in full screen, in
  theater view, with the panel folded or scrolled away. **On the video** and
  **In the panel** keep it in one place, and a switch turns live asides off.
- **On the video, just the word or the full aside.** The word sits in the top
  right corner. Point at it to read the rest, or click to pause the video while
  you read. It leaves by itself, never while you are reading, and pausing the
  video brings the last one back. The first one you ever see opens on its own,
  so you know what the word is. If you keep opening them, the aside offers to
  always show in full. It keeps clear of YouTube's own pop-ups and never shows
  over an ad.
- **Six themes.** Settings now has a choice of looks for the panel, each in light
  and dark, and the preview beside it shows the real thing. **Refined** is the
  look you already have. **Glow** takes its color from the video you are
  watching. **Ink** is black, white and big type. **Studio** looks like a piece
  of equipment, with raised keys and one orange light. **Cards** draws a fine
  outline around every section, and brightens the one that is playing. **Marker** draws a highlighter through the main point,
  then along the title that is playing.
- **Marker picks its pen from the video.** It uses whichever highlighter is
  closest to the video's own color: yellow, green, pink, orange, aqua, lilac or
  sky blue. If you would rather always have the same one, choose it under
  Marker in settings. Glow and Marker read the video's thumbnail inside your
  browser. That needs no new permission and sends nothing anywhere.

### Changed

- **Asides: far more words you can tap.** A name or word with a dotted line
  under it opens a line or two of background. There used to be one or two in a
  whole summary, because the AI only explained words from its own summary and
  most of those were then thrown away. Now it reads the video for names and
  terms, and the video decides how many there are: none for a simple one, dozens
  for a long expert talk. They cover people, organizations, places, events,
  books, technical terms and foreign words. They also appear in the overview,
  and a word is underlined in every point that uses it, not only the first.
  Each one still says it comes from AI and not from the video.
- **Asides know what is meant.** A few seconds after a summary appears, its
  asides are checked against what was being said at that moment. "Duet", said by
  someone at Anthropic, is Claude Duet. A word is underlined only where it means
  the thing explained, so "lean teams" says nothing about Lean the programming
  language. With a Claude, ChatGPT or Gemini subscription, names newer than the
  AI are looked up on the web. With an API key, where a web search is billed on
  its own, they are left out instead of guessed at. The check is one more short
  request for each summary, two or three for a very long one. For subscriptions,
  run `bash native-host/install.sh` once to turn on the lookups.
- **Theme and light or dark are now two separate choices.** What used to be
  called Theme (Auto, Light, Dark) is now **Light or dark**.

### Removed

- **The Original design.** If you were using it, the panel now shows Refined.

### Fixed

- **Videos with captions but no transcript just work.** You had to turn on
  captions yourself and press Try again. The extension now asks YouTube's
  player for them, which takes about a third of a second, and leaves captions
  on or off exactly as you had them. During an ad it waits for the ad to end.
  If the video has never been played, it asks you to press play first.
- **A long section name no longer peeks out from under the next one.** Each name
  now stays at the top only while its own points scroll by.
- **The copy button no longer sits on the detail pill** when the sidebar is a
  little narrow. The pill now drops its word sooner.
- **The time that is playing stays lit when you open its point.** In Refined it
  used to fade to a tint.

## 1.12.1 — 2026-12-24

### Fixed

- **Section names sit properly at the top of the list.** While you scrolled, the
  name that stays in view kept the wide gap meant for between sections, and the
  points were cut off right against it. It is now a compact, evenly spaced bar
  with a thin line for the points to pass under.

## 1.12.0 — 2026-12-24

### Added

- **Watch the summary being written.** The wait used to be a spinner. Now the
  button becomes a small picture of the whole video, drawn from its captions,
  and the overview and points appear as your AI writes them. Each time lights
  up its place in the video, and you can click it before the rest is done.
  Every point is checked against the captions before it is shown. When the
  last one is in, the picture folds away and the list is your summary. Claude,
  Gemini and Gemini API keys write live. ChatGPT, and Claude, OpenAI and custom
  API keys send everything at the end, so their points arrive in one quick run.
- **Stop.** You can now stop a summary while it is being made. If you were
  rewriting one, you get the one you had back.
- **Watch the short version.** Press **Watch the 5 min version** under the
  overview to play only the moments that matter, in YouTube's own player. The
  list becomes the playlist: the points being skipped step back, and a small
  player at the bottom of the panel lets you pause, skip ahead or pick another
  length. Choices run from 30 seconds to 15 minutes and always save at least
  half the video. It uses the same request as the summary, so it costs nothing
  extra. Click a skipped point, or move the video elsewhere, to go back to the
  full video.
- **Tap a word to have it explained.** Terms you may not know get a dotted
  underline when you open a point. Tap one for a line or two of background. It
  is labelled as coming from the AI rather than the video, because it is the
  one thing in the panel that can't be checked against the captions.
- **Copy the whole summary.** The copy button is now in the panel's header and
  copies the overview and every point with its time. It used to copy the
  overview alone.
- **Use the panel from the keyboard.** The settings gear, the collapse arrow,
  each point's time and its arrow can now be reached with Tab and pressed with
  Enter.

### Changed

- **The overview gives you the point.** It used to describe the video, then
  got cut off after three lines. It now opens with the main point in one bold
  sentence, followed by one or two claims behind it. Each claim has a time you
  can click to hear it said. A video long enough to be summarised in parts uses
  one more small request to write it.
- **A calmer panel.** The summary starts higher and shows more points at once.
  Section names stay in view as you scroll, the point playing now is marked
  with one red pill, and anything you press is round. The detail level looks
  the same before and after you generate. The Original design keeps its look
  and gets the new features.
- **Change your mind without losing the summary.** The detail pill on a
  finished summary now lets you pick another level and rewrite it, or write it
  again at the same one. It replaces **Start over**. If the rewrite fails,
  **Back to summary** returns the one you had.
- **Summaries know what the video is about.** The video's title and
  description now go to your AI with the transcript. Captions often mishear
  names, products and technical terms, and the uploader has usually spelled
  them out. Your AI first lists each misheard name with its right spelling. The
  extension checks that list against the page and the captions, then corrects
  the name everywhere in the summary. The details are background only: every
  point still has to come from what was said, and links and chapter times are
  left out. If YouTube doesn't provide them, the summary is made from the
  transcript as before.

### Fixed

- **Subscriptions work right after you connect them.** Some browsers, Dia
  among them, don't hand a newly allowed permission to the part of the
  extension that is already running, so the first summary failed with a
  message about a "custom endpoint". The extension now restarts itself and
  asks for one page refresh. If access was never allowed, the panel says so.
- **Connecting a subscription takes one click.** After you allowed access,
  settings could ask you to reload the page and click **Connect** again. It
  now reloads itself and finishes connecting.
- **A failed connection looks like one.** Settings marked connection problems
  with a green dot and a checkmark, and a subscription's badge said "No key
  yet". Problems now show in red, and the badge says **Not connected**.

## 1.11.0 — 2026-11-26

### Added

- **Summaries through your Gemini subscription.** *Gemini subscription* runs the
  signed-in Gemini app / Antigravity CLI (`agy`) on your Mac through the native
  helper (`native-host/`), so summaries come out of your Google AI plan instead
  of API credits — offering **Gemini 4 Hydrogen** (default) and **Gemini 3.8
  Flash**, both run at low reasoning effort for speed. Run `bash
  native-host/install.sh` once (or rerun it if you already installed the
  helper), then connect **Gemini subscription** in settings.

### Changed

- **Long videos on subscriptions now run up to 10 parts in parallel.** Raised
  window concurrency from 6 to 10 across Claude, ChatGPT and Gemini
  subscriptions, keeping videos over three hours to a single parallel wave.

## 1.10.0 — 2026-11-25

### Added

- **Summaries through your Claude or ChatGPT subscription.** Two new providers,
  *Claude subscription* and *ChatGPT subscription*, use the plan you already pay
  for instead of API credits. A small helper on your Mac (`native-host/`) runs
  the Claude Code or Codex command-line tool you're signed into; the browser
  starts it when needed, so there is nothing to keep running. Install it once
  with `bash native-host/install.sh`, then click **Connect** in settings. The
  extension asks for access to the helper only then, as an optional permission.
- **Long videos are written in parallel on subscriptions.** These models write
  more slowly than an API's fast tier, so any video over 25 minutes is split into
  parts of about 20 minutes and up to six are written at once, instead of one
  long answer.

### Fixed

- **Gemini thinking models no longer cut summaries off.** Models such as
  Gemini 4 Hydrogen spend their reasoning out of the same output budget as the
  summary; they now get room to think on top of it, within the model's own
  limit.
- **Gemini replies stream.** A long In-depth summary no longer waits on one
  silent request, and the panel's progress timer stays alive while text
  arrives.
- **Busy models are waited out.** When a provider answers "high demand" (503),
  the extension now retries after about 5, 12 and 25 seconds, says so in the
  panel, and does the same for videos short enough to go in one request.
- **Try again only redoes the parts that failed.** Parts of a long video that
  finished before another part failed are kept for the session, so a retry
  sends only what is missing, which matters on free tiers with a daily limit.
- **Errors carry the provider's own reason.** Copy details now includes what
  Google said ("This model is currently experiencing high demand…"), so a busy
  model can be told from a bad request.
- **The settings sidebar no longer wraps.** A long provider name is shortened
  with an ellipsis instead of pushing "Your AI" onto two lines.

## 1.9.1 — 2026-10-07

### Fixed

- **The toolbar popup is in the release zip.** The manifest has declared a
  popup since 1.4.0, but the packaging script never copied the `popup/` folder,
  so every zip from 1.4.0 through 1.9.0 shipped without it and the popup had no
  page to open. Installs from a clone of the repo were never affected: they
  load the folder itself, popup included.
- **A release can no longer leave out a file the extension loads.**
  `npm run package` now unpacks the zip it just built and checks it: everything
  the manifest names, the scripts, stylesheets and images those pages load, and
  every module those scripts import, all the way down. Anything missing deletes
  the zip and fails the build, and CI and the release workflow both package, so
  a forgotten folder stops a release instead of shipping in one.
  `npm run test:manifest` walks the same chain through the repo, so the popup
  and the options page have their imports checked now, not just the service
  worker.

## 1.9.0 — 2026-09-16

### Changed

- **The Detail control shows you what you are choosing.** The slider is now a
  field of forty-two slots laid across the video's runtime, with one lit for
  every point that level returns: Brief lights a scattering, In-depth lights all
  of them. The reading sits top right the way a meter's does — *36 POINTS* — and
  the video's own clock runs under the field, so the picture is legible as a
  sampling rate rather than a volume slider. Drag across it, click a level, or
  use the arrow keys, as before.
- **Opening it no longer buries the panel.** The module hangs off the header's
  bottom edge and spans the panel, and the panel behind it dims and blurs. The
  old popover was a plate three percent lighter than the panel with a shadow the
  dark ground swallowed, landing on top of full-contrast content that went on
  competing with it. Elevation is focus now, not altitude.
- The counts are the density model from `constants.js`, reached through a new
  `GET_DETAIL_ESTIMATE` message rather than re-derived in the panel, so the
  field can't drift from what the request will actually ask the model for. The
  bars are drawn to scale against the densest level and the reading carries the
  absolute figure, so no single bar claims to be a particular point. When the
  runtime can't be read, the field falls back to the proportions the static
  prompt implies and reads out the level instead of inventing a number.
- The estimate counts windows. A video over 90 minutes isn't summarised in one
  call — `planWindows` cuts it up and prices each window on its own length — so
  pricing the whole runtime once gave a different answer from the one the run
  would ask for (27 against 25 for a four-hour Brief, five roundings of 48
  minutes not being one rounding of 240). `detailEstimate` now makes the same
  split before adding the windows up.
- The reading is marked `≈`. The directive asks for a count and then explicitly
  invites going past it — there is no upper limit on points — and the real
  windows are measured from the transcript rather than the player. A bare
  number claimed a precision neither of those allows.
- The module follows the panel's theme — a graphite housing with an inset well
  on a dark panel, a near-white one on a light panel, each over its own veil.
- **The overview card is just the overview.** The gist of the whole video, in a
  paragraph, on one raised slab with room to breathe — and nothing else on it.
  Gone: the runtime, which is on the player an inch away; the reading time,
  which measured a document read end to end rather than a summary scanned until
  something looks worth watching; the point count, which restated the list
  directly underneath; and the age of the summary, which could only ever say
  "just now" because the cache lives for one page session. The model that wrote
  it stays, behind the detail chip, where it is a diagnosis rather than a
  greeting.
- The slab drops its border for a soft shadow — at a 14px radius a stroke reads
  as a box drawn around the text instead of a surface under it — takes 18px of
  padding, and sets the overview at 13.5px, the largest body size in the panel,
  since it is the only prose there. Its controls sit under a hairline so they
  read as a footer rather than a second paragraph. Both skins drop the figures;
  the slab treatment is *Quiet* only.
- A summary that arrives without an overview line no longer draws an empty card
  around a lone chip: the level stands on its own line and the slab is skipped.
- Settings' live preview follows, in both skins and both themes — it is meant to
  be a faithful miniature of the panel, so it loses the same figures and takes
  the same slab.
- The **Statistics** screen is now **Your usage**. "Statistics" promises analysis;
  the screen keeps a tally — summaries generated, watching time saved, video in
  against reading out — and "usage" is what that honestly is. It also keeps the
  possessive the settings nav uses to mark the screens that are about you rather
  than about the extension.
- **Fixed:** the Custom provider sheet's Cancel label sat high in its button. It
  carried the class `sec`, which is also this page's section layout class, and
  `.sec:first-of-type { padding-top: 0 }` won the specificity tie against the
  button's own padding. The button modifier is now `su-sec`, so the two cannot
  collide again.
- **Fixed:** with more than one provider configured, the first provider card sat
  flush against the "Summaries written by" selector, which had no bottom margin.
  It now keeps the same 10px the cards keep between themselves.
- **Fixed:** a provider with no icon of its own — which in practice means every
  custom one — was drawn with a dollar sign. It gets the plug the Custom provider
  sheet leads with instead, in the cards, the unconfigured list and the Auto
  selector alike.
- Deleting a custom provider moves out of the card header, where a lone red trash
  icon sat beside Replace key, and into the form that Replace key opens, beside
  the other destructive action. The key button reads "Remove key" on a custom
  provider now, since "Remove" alone said nothing next to "Delete provider".
  Deleting still releases the host permission that provider was granted; removing
  its key never did, which is why the two are separate buttons rather than one.
- **Fixed:** YouTube's chip-cloud scroll arrows painted over the open popover.
  The panel container is `position: relative` with `z-index: auto`, so it never
  established a stacking context and the popover's own `z-index` had nothing to
  be raised inside of. The container now takes a z-index while the popover is
  open and gives it back on close — below YouTube's dialog layer, so a real
  dialog still comes first. Both skins.
- *Quiet* skin only, apart from that fix. *Classic* keeps its lozenge slider and
  its chip-anchored popover, now built by its own function rather than sharing
  one with a pile of `if (quiet)` branches.

## 1.8.0 — 2026-09-16

### Added

- **Statistics is a bloom.** One seed per summary, placed on a sunflower
  spiral — seed *n* at angle *n*×137.5° and radius *c*√*n*, which is how a
  sunflower packs without gaps. It replaces the dot grid, which stopped at 120
  dots and then wrote `+N` for everything after. There is no cap now and no
  arithmetic to trust: ten thousand summaries is ten thousand seeds, on one
  canvas element, and the most recent dozen are lit.
- **What you put in, and what you read** — the total runtime you handed the
  extension against the time it takes to read what came back, and the ratio
  between them. This is the figure that says what the extension is for. Both
  sides are counted from the same first summary, so the pair always describes
  the same videos — including on a profile that had a long history before
  either counter existed.
- Three more figures from counters the extension already had in hand and threw
  away at the end of every summary: the **longest video** you have summarised,
  the **timestamps written** for you, and the **next round number** with how
  far into it you are. Plus **counting since**, from the date of the first
  summary — the only date kept, written once.

### Changed

- The headline total now rolls past hours into days and weeks. A heavy year
  used to read `12636h 6m`.

### Fixed

- **A key whose default model has been retired now lands on a current one.**
  The retired-model list knew about old Gemini and old Claude; it now also
  covers Claude 4.0 and 4.1, the GPT-3.5 and dated GPT-4 snapshots, the GPT-5.0
  snapshots and rolling chat aliases, and the dated reasoning models — with a
  model that has an announced shutdown counted as retired, because waiting for
  the date means migrating the release *after* summaries start failing.
- When a provider's default is not in a key's own listing, the model chosen to
  replace it is now the first one worth using — the provider's declared
  preference, then a cheap-tier match — rather than whichever id the listing
  happened to return first, which could be expensive or already retired.
  Saving a key that hits this case no longer writes back the very model that
  just failed and asks you to go and fix it yourself.
- Anthropic's model listing is fetched with `limit=1000`. It is ordered newest
  first and pages at 20, so the default was on course to fall off page one and
  a working key would have been told its own default was unavailable.
- Validating a key treats only a 401 as "this credential is bad". A restricted
  key that simply cannot list models answers 403 and generates perfectly well,
  and Gemini answers a bad key with 400 — a status a malformed request shares —
  so both now fall through to the probe that asks the question that matters.

### Removed

- *Ring width* never made it off the drawing board and into the product, and
  is not in the bloom either: it is √n, a fact about how the spiral packs
  rather than about the person reading it.

A counter added today knows nothing about the summaries you made before it, so
the new figures show a dash and say what they are waiting for rather than a
confident zero. They fill in over the next few summaries, once each — and
nothing on the screen mixes a new counter with an old one, which is the only
way a figure here could come out confidently wrong.

## 1.7.0 — 2026-09-16

### Changed

- **Summaries** and **Panel** are one screen. They were showing the same
  picture: both rendered the same preview from the same function, so the
  settings page drew the panel twice and neither copy demonstrated the other
  screen's controls — Detail could not show what it did to the look, and Theme
  and Design could not show what Detail did to the density. Detail, Theme and
  Design now sit together under **Summaries**, and all three drive one preview.
  The sidebar has four destinations instead of five.
- The preview stays with you as that screen scrolls, rather than sliding out of
  view at the moment you reach Design.

## 1.6.0 — 2026-09-16

### Removed

- **Open with a gist**, the switch for the overview line above the timestamps.
  The line is two or three sentences, it is written either way — the prompt and
  the validator both require it, and it travels inside the saved summary — and
  a screen with one Detail choice on it did not need a second decision guarding
  something that short. The overview now always shows.

### Fixed

- The panel preview on the **Summaries** and **Panel** screens is a faithful
  miniature again. It had drifted far enough to be misleading: Refined's header
  was invented (*Summary* with a detail chip, where the panel says *Timestamped
  Summary* with **Start over** and a collapse chevron, and keeps the chip in the
  overview card); the stats rail printed two figures instead of the panel's
  three; Original in light drew a white header where the panel draws a solid red
  bar on a grey shell; and a red-bordered row was labelled *open* when in the
  panel it means *playing now*, which also fills the time pill. Every value is
  now measured off the rendered panel, and the first row reads as the point
  playing now, which is where the panel sits for most of a video.
- Updating clears `SHOW_GIST` from local storage rather than leaving a setting
  behind that nothing reads.

## 1.5.0 — 2026-09-16

### Added

- A **Summaries** screen holding the Detail level every new summary starts at.
  It writes the same preference the panel's own Detail chip keeps, so changing
  it here updates an open panel without a reload.
- **Open with a gist**, a switch for the overview line above the timestamps.
  The line is always written and travels inside the saved summary, so hiding it
  costs nothing and turning it back on never needs another request.
- A **Statistics** screen: one dot per summary generated, the estimated time
  saved, the average per summary, and what that adds up to in feature films.
  The estimate is labelled as arithmetic on your own counter, not a measurement.
- A **live preview** on the Summaries and Panel screens showing the panel those
  settings produce — the real point count and timestamp spacing for the chosen
  Detail level, in the chosen theme and design.
- A **model selector** on the provider card, visible while connected instead of
  only inside the key form.

### Changed

- The settings page is rebuilt around five destinations — Summaries, Panel,
  Your AI, Statistics, About — each one screen, with no modals between them.
  It fills the window rather than sitting in a fixed-width card.
- The panel design choice is no longer *Classic* and *Quiet (new)*. It is
  **Original** and **Refined**, named for what the two designs do, and each has
  a thumbnail and a preview instead of a word you have to have already seen.
- A connected provider reads as a settled tile — mark, masked key, connection
  state and model — with the key form as a drawer opened by **Replace key**.
- About restates the privacy copy as a ledger of what leaves this computer,
  alongside the exact host permissions the manifest requests.
- The version is read from the manifest wherever the page prints it, so it can
  no longer drift out of date the way it had (the page read v1.2 at 1.4.0).

## 1.4.0 — 2026-09-10

### Added

- A guided first-run setup, opened automatically on install. It asks one
  question — where the writing should come from — and takes a single pasted
  key. You no longer have to say which provider the key belongs to: its shape
  identifies it, and setup checks it with that provider before saving anything.
  A key whose shape matches nothing known is offered the provider list instead
  of being guessed at.
- A toolbar popup. Before a key exists it is one **Add API key** button; after,
  a small status card naming the provider and model a summary would actually
  use. It never displays a key.
- A badge on the toolbar icon while no provider is configured — one honest
  signal that the extension cannot do anything yet, rather than a count.

### Changed

- Keys are validated by asking the provider for its model listing instead of by
  sending a real completion. Validation is now free, returns promptly, and no
  longer reports a good key as rejected merely because its tier cannot reach
  the provider's default model — in that case setup saves a model the key *can*
  reach and says which.
- The panel's primary button reads **Add API key** and opens the setup flow.
  The first-run tooltip that used to point at the settings gear is gone: the
  button now says outright what the gear had to explain.

### Removed

- Mistral is no longer a built-in provider. The built-ins are Gemini, OpenAI and
  Anthropic; every other service — Mistral included — is reached the same way,
  through **Add a custom provider** with the endpoint URL and your own key. For
  Mistral that is `https://api.mistral.ai/v1/chat/completions`.
- The standing host permission for `api.mistral.ai`. A custom provider asks
  Chrome for access to its own host when you save it, and hands it back when you
  delete it, so nothing needs a permanent grant.

### Fixed

- Updating cleans up after the removed provider instead of leaving it in your
  settings: a saved Mistral key and its model are dropped from local storage —
  nothing could read them any more, and no settings card was left to delete
  them — and a provider selection still naming Mistral falls back to **Auto**.
  Without that last part every summary would have failed with *Unknown
  provider* until you happened to reopen settings.

If Mistral was your only configured provider you will be asked for a key again;
re-adding it as a custom provider is the way back.

## 1.3.0 — 2026-09-09

### Added

- A current playback indicator: the summary point playing now is marked as the
  video moves, with a progress hairline across the row so a long chapter does
  not look the same at its start and its end. When that row scrolls out of
  view, a marker docks under the header carrying its timestamp and title — one
  control seeks the video there, the other scrolls the list back to it. The
  list never scrolls on its own.

### Changed

- Rewritten README: a screenshot tour of the panel, an install walkthrough for
  people who have never loaded an unpacked extension, a troubleshooting
  section, diagrams of the summary pipeline and the key-isolation boundary, and
  reference tables for detail levels, providers, permissions and the
  development commands.

### Fixed

- The panel is drawn in the user's own skin and detail level on first paint,
  instead of mounting with the module defaults and correcting itself once the
  background answered — which showed as Classic swapping to Quiet, and the
  Detail chip sliding off Standard, on every page load.

## 1.2 — 2026-09-08

First published release. The extension worked before this, but could only be
installed by cloning the repository.

### Added

- Timestamped, sectioned summaries in the YouTube sidebar, with click-to-seek on every point
- A briefing card above the chapter list: a short overview, the runtime, the number of points, the reading time and the detail level used
- Brief, Standard and In-depth detail levels
- A player-caption fallback for videos whose transcript panel is missing or unreadable, including members-only videos the signed-in account can play
- Windowed summarisation, so long videos are covered end to end rather than truncated
- Gemini, OpenAI, Anthropic, Mistral and custom endpoints, with an Auto mode that falls back across configured providers
- MIT license, contribution guide, issue templates, automated checks and a packaged release zip

### Changed

- Renamed from "YouTube Transcript Extractor" to "Timestamped Summary for YouTube"
- Site access narrowed from all sites to `youtube.com` plus the configured provider APIs
- API keys are no longer readable from content scripts; the panel asks the background only for display preferences and whether a provider is configured
- Errors are shown as a persistent message with a separate Retry, instead of replacing the Generate button's label

### Fixed

- A result is bound to the video and request that produced it, so navigating away mid-generation can no longer attach one video's summary to another
- Model output, provider errors and custom provider names are rendered as text, never as HTML
- Summaries are checked for structure and timestamp bounds before they replace the panel
- Retired default models replaced, and a model chosen as a fallback is now actually saved
