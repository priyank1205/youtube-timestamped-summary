// Shared between the MV3 worker (draft for review) and the isolated content
// script (instant re-edits). No DOM, provider access or persistence.
globalThis.YTCutPlanner = (() => {
    const seconds = ms => Math.round(ms) / 1000;
    const length = clip => clip.end - clip.start;
    const milliseconds = clip => Math.round(clip.end * 1000) - Math.round(clip.start * 1000);
    const overlaps = (a, b) => a.start < b.end && a.end > b.start;
    const capFor = duration => Math.min(1800, Math.floor(duration / 2));

    function presets(duration) {
        const options = [30, 60, 120, 300, 480, 900].filter(n => n <= capFor(duration));
        return options.slice(options.at(-1) === 900 ? -4 : -3);
    }

    function instant(plans, cap) {
        if (!cap) return plans.find(p => p.recommended) || plans[0];
        return plans.findLast(p => p.total <= cap);
    }
    const closes = text => /[.!?。！？।…]["'”’)]*$/u.test(text);
    const speaker = text => /^(?:>>|[\p{Lu}][\p{L} .'-]{0,23}:\s)/u.test(text);

    // Each numbered row owns the words up to the next row. Never estimate the
    // last caption's duration if the player's end is unknown.
    function source({ data, timings, duration }) {
        const rows = [];
        function add(start, text, end) {
            if (!Number.isFinite(start) || start < 0 || typeof text !== 'string') return;
            const clean = text.replace(/\s+/g, ' ').trim();
            if (!clean) return;
            const row = { start: seconds(start), text: clean };
            if (Number.isFinite(end) && end - start >= 1 && end - start <= 18000) row.end = seconds(end);
            rows.push(row);
        }
        if (Array.isArray(timings)) {
            for (const pair of timings) if (Array.isArray(pair)) add(pair[0], pair[1], pair[2]);
        }
        if (!rows.length) {
            for (const line of String(data || '').split('\n')) {
                const match = /^\s*\[(?:(\d{1,3}):)?(\d{1,2}):([0-5]\d)\]\s*(.+)$/.exec(line);
                if (match) add(((+match[1] || 0) * 3600 + +match[2] * 60 + +match[3]) * 1000, match[4]);
            }
        }
        const cues = [];
        for (const row of rows.sort((a, b) => a.start - b.start)) {
            if (Number.isFinite(duration) && duration > 0 && row.start >= duration) continue;
            const prev = cues.at(-1);
            if (prev?.start === row.start) {
                if (prev.text !== row.text) prev.text += ' ' + row.text;
                continue;
            }
            if (prev) prev.end = Math.min(prev.end ?? Infinity, row.start);
            row.boundary = !prev || row.start - prev.end > 0.8 || closes(prev.text) || speaker(row.text);
            cues.push(row);
        }
        const last = cues.at(-1);
        if (last && Number.isFinite(duration) && duration > last.start) {
            if (last.end) last.end = Math.min(last.end, duration);
            else if (duration - last.start <= 15) last.end = duration;
        }
        if (!last?.end) cues.pop();
        return cues;
    }

    // Expand by a few seconds if that buys a whole sentence. Never cross a
    // silent gap or another speaker in search of punctuation.
    function passage(cues, first, last, pad = 5) {
        if (!Number.isInteger(first) || !Number.isInteger(last) ||
            first < 0 || first > last || last >= cues.length) return null;
        const a = cues[first].start, b = cues[last].end;
        if (b - a > 180) return null;
        for (let i = first; i >= 0 && a - cues[i].start <= pad; i--) {
            if (cues[i].boundary) { first = i; break; }
        }
        for (let i = last; i < cues.length && cues[i].end - b <= pad; i++) {
            if (closes(cues[i].text) || cues[i + 1]?.boundary) { last = i; break; }
        }
        const start = cues[first].start, end = cues[last].end;
        if (end - start < 1.5 || end - start > 180) return null;
        for (let i = first; i <= last; i++) {
            if (length(cues[i]) > 18 || (i > first && cues[i].start - cues[i - 1].end > 8)) return null;
        }
        return { start, end, first, last };
    }

    // Each reviewed take contains its shortest version. Their sum is a
    // lower bound, attainable only if all the required takes can coexist.
    function essentials({ ideas, duration }, { keep = new Set(), skip = new Set() } = {}) {
        const required = ideas.filter(i => i.priority >= 4 || keep.has(i.id));
        const blocked = ideas.filter(i => skip.has(i.id));
        const ranges = required.map(i => i.versions[0]).sort((a, b) => a.start - b.start);
        let total = 0;
        for (const [i, range] of ranges.entries()) {
            if (i && range.start < ranges[i - 1].end) return null;
            if (blocked.some(j => overlaps(range, j.versions[0]))) return null;
            total += milliseconds(range);
        }
        const limit = Math.ceil(total / 1000);
        return limit && limit <= capFor(duration) ? limit : null;
    }

    // Equal scores otherwise always favour the earliest clips. Estimate how
    // many complete ideas will fit, and give that many evenly spaced ideas
    // a small advantage, including the opening and closing takeaways.
    function representatives(items, spare) {
        const cores = items.filter(i => !i.level && i.costMs);
        const keys = cores.filter(i => i.idea.priority >= 4);
        const pool = keys.length ? keys : cores;
        const cost = pool.reduce((sum, i) => sum + i.costMs, 0);
        const ids = new Set();
        if (!cost || cost <= spare) return ids;
        const count = Math.floor(pool.length * spare / cost);
        if (count < 2) return ids;
        for (let i = 0; i < count; i++) {
            const index = Math.round(i * (pool.length - 1) / (count - 1));
            ids.add(pool[index].idea.id);
        }
        return ids;
    }

    // Reward one strong introduction per subject and one of each distinct
    // contribution to its story. Repeated examples still compete on merit.
    function editorialWeights(items) {
        const subjects = new Map(), roles = new Map(), weights = new Map();
        const emphasis = { setup: 0, claim: 15, reveal: 30, evidence: 24, demo: 32,
            qualification: 42, counterpoint: 42, result: 44 };
        function nominate(group, key, idea, score) {
            if (!group.has(key) || score > group.get(key).score) group.set(key, { idea, score });
        }
        for (const { idea, level, costMs } of items) {
            if (level || !Object.hasOwn(emphasis, idea.role)) continue;
            const topic = idea.topic?.toLowerCase();
            const score = (!costMs ? 1000 : 0) + idea.priority * 100 + emphasis[idea.role];
            if (topic && topic !== 'other') nominate(subjects, topic, idea, score);
            nominate(roles, topic + '/' + idea.role, idea, score);
        }
        for (const { idea } of roles.values()) weights.set(idea.id, 26 + emphasis[idea.role]);
        for (const { idea } of subjects.values()) weights.set(idea.id, 65 + (weights.get(idea.id) || 0));
        return weights;
    }

    // Bind copy to both exact takes. Recutting either end invalidates it.
    function bridgeCandidates(clips) {
        const joins = [];
        for (let i = 1; i < clips.length; i++) {
            const prev = clips[i - 1], clip = clips[i];
            const gap = clip.start - prev.end;
            if (gap < 12 || length(clip) < 4) continue;
            const from = prev.topic === 'Other' ? '' : prev.topic;
            const to = clip.topic === 'Other' ? '' : clip.topic;
            const change = from && to && from.toLowerCase() !== to.toLowerCase();
            if (!change && (gap < 30 || !['counterpoint', 'qualification', 'result', 'demo', 'reveal', 'evidence'].includes(clip.role))) continue;
            const key = [prev.id, prev.start, prev.end, clip.id, clip.start, clip.end].join('/');
            joins.push({ index: i, key, from: change ? from : '', to, minGap: change ? 12 : 30 });
        }
        return joins;
    }

    function placeBridges(clips, transitions) {
        const joins = new Map(bridgeCandidates(clips).map(j => [j.index, j]));
        const seen = new Set();
        let since = Infinity;
        for (let i = 1; i < clips.length; i++) {
            since += length(clips[i - 1]);
            const join = joins.get(i);
            if (!join || since < 18) continue;
            const { key, from, to, minGap } = join;
            const copy = transitions?.[key];
            if (copy?.style === 'none') continue;
            // A recut can remove a callback's source without changing this join.
            const recalled = copy?.style !== 'callback' || clips.slice(0, i - 1)
                .some(c => c.id === copy.recall?.id && c.start <= copy.recall.start && c.end >= copy.recall.end);
            if (copy?.text && recalled && !seen.has(copy.text.toLowerCase())) {
                clips[i].bridge = { from, to, minGap, ...copy };
                seen.add(copy.text.toLowerCase());
            } else if (from && to) {
                clips[i].bridge = { from, to, minGap, style: 'topic', text: to };
            } else continue;
            since = 0;
        }
    }

    const contributions = {
        setup: ['Setup', 'Introduces the question or background needed for the discussion.'],
        claim: ['Claim', 'States the position the speaker is arguing for.'],
        reveal: ['Reveal', 'Introduces a new finding or announcement.'],
        demo: ['Demo', 'Shows how the idea works in practice.'],
        evidence: ['Evidence', 'Gives supporting evidence for the argument.'],
        counterpoint: ['Counterpoint', 'Brings in an opposing view or objection.'],
        qualification: ['Caveat', 'Explains a limit or exception that changes the takeaway.'],
        result: ['Outcome', 'Shows what changed or how the story ends.']
    };

    function editorialNote(idea, pinned, focused) {
        const [label, description] = contributions[idea.role] || (idea.priority >= 4
            ? ['Key point', 'The editor marked this passage as essential.']
            : ['Detail', 'Adds supporting detail within the time limit.']);
        const why = [pinned ? 'You kept this clip.' : focused ? 'Matches your topic focus.' : '',
            idea.reason || description,
            idea.needsContext ? 'The review kept a longer take for context.' : ''].filter(Boolean).join(' ');
        return { label, why };
    }

    // Weighted interval scheduling with a time budget. All versions of one
    // idea contain the same core, so disjoint ranges also mean unique ideas.
    // Record the predecessor at each decision to recover the actual edit.
    function fit(library, budget, focus = '', { keep = new Set(), skip = new Set() } = {}) {
        const { ideas, duration } = library;
        const pinned = keep;
        const cap = Math.min(budget, capFor(duration));
        if (!(cap > 0)) return null;
        // If exact coverage fits, protect it from per-clip rounding in the
        // scheduling table. The remaining time can still buy context.
        const shortest = essentials(library, { keep, skip });
        if (shortest && shortest <= cap) {
            keep = new Set(keep);
            for (const idea of ideas) if (idea.priority >= 4) keep.add(idea.id);
        }
        // Reserve the exact shortest reviewed take of every required idea.
        // Its cost in the table is then zero, and no other choice can
        // displace it. A longer take pays only the difference.
        const locked = ideas.filter(i => keep.has(i.id) || skip.has(i.id));
        const required = locked.filter(i => keep.has(i.id) && !skip.has(i.id));
        if (required.length !== keep.size) return null;
        const reserved = required.reduce((sum, i) => sum + milliseconds(i.versions[0]), 0);
        const spare = Math.floor(cap * 1000) - reserved;
        if (spare < 0) return null;
        const items = [];
        for (const idea of ideas) {
            if (skip.has(idea.id)) continue;
            const base = keep.has(idea.id) ? milliseconds(idea.versions[0]) : 0;
            for (const [level, clip] of idea.versions.entries()) {
                if (locked.some(i => i !== idea && overlaps(clip, i.versions[0]))) break;
                const costMs = milliseconds(clip) - base;
                if (costMs <= spare) items.push({ idea, level, clip, costMs });
            }
        }
        if (!items.length) return null;
        items.sort((a, b) => a.clip.end - b.clip.end || a.clip.start - b.clip.start);
        const spread = representatives(items, spare);
        const editorial = editorialWeights(items);
        // Round costs up. At most ~2400 columns, even on a multi-hour talk.
        const unit = [50, 100, 125, 200, 250, 500, 1000].find(ms => ms * 2400 >= spare);
        const slots = Math.floor(spare / unit);
        const scores = [new Int32Array(slots + 1)];
        for (const [i, item] of items.entries()) {
            const { idea, level, clip } = item;
            let lo = 0, hi = i;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (items[mid].clip.end <= clip.start) lo = mid + 1;
                else hi = mid;
            }
            item.prev = lo;
            item.cost = Math.ceil(item.costMs / unit);
            // A key idea beats optional detail. Within a topic, spend spare
            // time on the demonstration or explanation the reviewer kept.
            const chosen = focus && idea.topic === focus;
            const value = (idea.priority >= 4 ? 1000000 : 0) + idea.priority * 100 +
                level * 58 + (chosen ? 5000 + level * 700 : 0) + (spread.has(idea.id) ? 40 : 0) +
                (editorial.get(idea.id) || 0) + Math.round(length(clip) / 5);
            const row = scores[i].slice();
            const prev = scores[lo];
            for (let t = item.cost; t <= slots; t++) row[t] = Math.max(row[t], prev[t - item.cost] + value);
            scores.push(row);
        }
        const clips = [];
        let t = slots;
        for (let n = items.length; n > 0;) {
            if (scores[n][t] === scores[n - 1][t]) { n--; continue; }
            const { idea, clip, cost, prev } = items[n - 1];
            clips.push({ ...clip, id: idea.id, title: idea.title, topic: idea.topic,
                role: idea.role, note: editorialNote(idea, pinned.has(idea.id), focus && idea.topic === focus),
                quote: idea.quote, key: idea.priority >= 4 });
            t -= cost;
            n = prev;
        }
        if (!clips.length || clips.filter(c => keep.has(c.id)).length !== keep.size) return null;
        clips.reverse();
        // Prefer the longest reviewed expansion that can return to the next
        // clip cleanly. A skipped idea must stay out of expansions too.
        const byId = new Map(ideas.map(i => [i.id, i]));
        placeBridges(clips, library.transitions);
        clips.forEach((clip, i) => {
            clip.full = byId.get(clip.id).versions.findLast(v =>
                v.start >= (clips[i - 1]?.end ?? 0) && v.end <= (clips[i + 1]?.start ?? Infinity) &&
                !locked.some(j => skip.has(j.id) && overlaps(v, j.versions[0])));
        });
        return { clips, total: seconds(clips.reduce((sum, c) => sum + milliseconds(c), 0)),
            keys: ideas.filter(i => i.priority >= 4).length, covered: clips.filter(c => c.key).length };
    }

    // A separate, opt-in follow-up. Play only the reviewed minimum for
    // omitted key points. Merge intersecting source ranges to avoid repeats.
    function catchUp(library, plan, skip = new Set()) {
        const included = new Set(plan.clips.map(c => c.id));
        const excluded = library.ideas.filter(i => skip.has(i.id));
        const missing = library.ideas.filter(i => i.priority >= 4 && !included.has(i.id) &&
            !excluded.some(other => overlaps(i.versions[0], other.versions[0])) &&
            !plan.clips.some(c => c.start <= i.versions[0].start && c.end >= i.versions[0].end));
        if (!missing.length) return null;
        missing.sort((a, b) => a.versions[0].start - b.versions[0].start);
        const clips = [];
        for (const idea of missing) {
            const range = idea.versions[0], prior = clips.at(-1);
            if (prior && range.start < prior.end) {
                prior.end = Math.max(prior.end, range.end);
                prior.title += ' · ' + idea.title;
            } else {
                clips.push({ ...range, title: idea.title, quote: idea.quote });
            }
        }
        return { clips, keyCount: missing.length, total: seconds(clips.reduce((s, c) => s + milliseconds(c), 0)) };
    }

    function limits({ ideas, duration }) {
        const minimal = ideas.map(i => length(i.versions[0]));
        const essential = minimal.reduce((sum, t, i) => sum + (ideas[i].priority >= 4 ? t : 0), 0);
        const available = ideas.reduce((sum, i) => sum + length(i.versions.at(-1)), 0);
        const max = Math.min(capFor(duration), Math.ceil(available * 1.03));
        const min = Math.min(max, Math.max(Math.ceil(Math.min(...minimal)), Math.min(90, Math.round(duration / 10))));
        // A dense keynote earns more time than a talk with a single thesis.
        // Scale gently for long videos, leaving room for all essentials.
        const target = Math.min(duration / 4, Math.sqrt(duration) * 5.5);
        const recommended = Math.min(max, Math.max(min, Math.ceil(Math.max(target, essential * 1.04))));
        return { min, max, recommended };
    }

    // Literal phrase playback across the original captions, including words
    // straddling cue boundaries. Nearby matches share their surrounding audio.
    function mentions(cues, query) {
        const norm = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
        const term = norm(query);
        if (!term) return null;
        const starts = [];
        let text = ' ';
        for (const cue of cues) {
            starts.push(text.length);
            text += norm(cue.text) + ' ';
        }
        const clips = [];
        let cursor = 0, count = 0;
        const compact = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(term);
        const needle = compact ? term : ' ' + term + ' ';
        for (let p = text.indexOf(needle); p >= 0; p = text.indexOf(needle, p + 1)) {
            const start = compact ? p : p + 1;
            while (starts[cursor + 1] <= start) cursor++;
            let first = cursor, last = cursor;
            while (starts[last + 1] < start + term.length) last++;
            const end = cues[last].end;
            while (first && cues[cursor].start - cues[first - 1].start <= 6 && !cues[first].boundary) first--;
            while (last + 1 < cues.length && cues[last + 1].end - end <= 8 && !cues[last + 1].boundary) last++;
            // Word-timed captions can put an entire answer in one second.
            // Give it a little surrounding speech rather than losing a hit.
            while (cues[last].end - cues[first].start < 3) {
                if (first && length(cues[first - 1]) <= 8) first--;
                else if (last + 1 < cues.length && length(cues[last + 1]) <= 8) last++;
                else break;
            }
            const range = passage(cues, first, last, 3);
            if (!range) continue;
            count++;
            const prev = clips.at(-1);
            if (prev && range.start <= prev.end) prev.end = Math.max(prev.end, range.end);
            else clips.push({ start: range.start, end: range.end, title: cues[cursor].text.slice(0, 120) });
        }
        return count ? { clips, count, total: clips.reduce((s, c) => s + length(c), 0) } : null;
    }
    return { source, passage, fit, limits, mentions, presets, instant, catchUp, capFor, essentials, bridgeCandidates };
})();
