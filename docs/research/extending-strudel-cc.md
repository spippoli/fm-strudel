# How external code can extend strudel.cc

Research for [issue #2](https://github.com/spippoli/fm-strudel/issues/2). Checked on 2026-12-19.

## Summary

Yes: an unmodified strudel.cc can load the Bridge as a plain ES module.

```js
// in the pattern, or in Settings > prebake. Single quotes are mandatory.
await import('https://cdn.jsdelivr.net/npm/<package>@<version>/<file>.js')
```

- The site sends no CSP. The module host only needs CORS and a JavaScript MIME type.
- Strudel copies its API onto `globalThis`, including `Pattern`, `register`, `registerControl`, `getClockBridge` and the page's own `WebMidi`. The Bridge should use those and **bundle no Strudel package and no `webmidi`**.
- A custom output is a `Pattern` method that calls `onSchedule((hap, time, cps) => ...)`. The callback ran 110-320 ms before the event in a Node test, and `getClockBridge().getPerformanceTime(time)` gives the Web MIDI timestamp.
- SysEx input is reachable: Strudel enables WebMidi with `sysex: true`, and `WebMidi.inputs` is on the same global object.
- There is no teardown hook. Module state survives re-evaluation and stop, and messages already queued are still sent.
- The deployed site matches `main` as of 2026-12-15/16. Later commits do not touch what the Bridge needs, except the share link format.

Three traps to design around:

1. `import("...")` with **double quotes or backticks fails**, because the transpiler turns the string into mini-notation.
2. A prebake script that rejects (for example, CDN unreachable) **blocks every pattern** until the page is reloaded.
3. Stock `.midi()` sends a **MIDI Start** (`0xFA`) for each event at cycle 0, which could start Felucca's own sequencer.

## Evidence and labels

- **[run]**: executed in Node 24 against Strudel's sources at `507c85a`, with a fake MIDI device. No hardware and no browser were used.
- **[live]**: observed on <https://strudel.cc> through HTTP headers or its served bundles.
- **[read]**: read in source or a specification, not executed.
- **[browser]**: still to be tested in a real browser.

Strudel references are to commit [`226316f`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e) (`main` on 2026-12-19), written as `path:line`.

## 1. Does `await import(...)` work?

**Evaluation.** Code is transpiled, wrapped as `(async ()=>{...})()` and run through `Function()` (`packages/core/evaluate.mjs:29-39`, `:41-54`). Top-level `await` and dynamic `import()` therefore work. Static `import x from` does not: the parser runs in script mode (`packages/transpiler/transpiler.mjs:44-49`). [run]

**Quotes.** Double-quoted strings and backtick templates become `m(...)` calls (`packages/transpiler/plugin-mini.mjs`, plugins `doublequotes` and `backtick`). [run]

| Source | Result |
| --- | --- |
| `await import('https://x.test/a.js')` | unchanged, works |
| `await import("https://x.test/a.js")` | mini-notation parse error |
| ``await import(`https://x.test/a.js`)`` | mini-notation parse error |
| `import x from 'https://x.test/a.js'` | syntax error |
| `f({"a": 1})` | output is invalid JavaScript, so object keys need single or no quotes |

**Prebake script.** It is a user setting kept in the browser (`website/src/settings.mjs:63`, `:133`). It uses the same transpiler, with `addReturn: false` (`website/src/repl/useReplContext.jsx:91-96`), and runs at page load, after Strudel's modules are loaded. Every evaluation awaits it (`packages/codemirror/codemirror.mjs:187`, `:210-212`), so an awaited import finishes before any pattern runs. [read]

- If the prebake promise rejects, each evaluation fails with that error; the promise is created once per page. Use `try { await import('...') } catch (e) { logger(e.message) }`. The failed evaluation was reproduced at `repl()` level [run]; the full page was not.
- A `const` in the prebake script is local to it. Only `register`/`registerControl` methods and explicit globals reach patterns. [run]
- Saving the prebake editor runs the script at once (`website/src/repl/prebakeCodeMirror.mjs:67-72`). [read]
- Prebake runs without a user gesture, so the Bridge should not request MIDI access at import time.

**Headers.** `https://strudel.cc/` returns `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless` and `Access-Control-Allow-Origin: *`. It has no `Content-Security-Policy` or `Permissions-Policy` header, and no CSP `<meta>` tag. [live]

**Module hosts**, checked with `curl` on public lodash files:

| Host | Content type | CORS | Usable |
| --- | --- | --- | --- |
| cdn.jsdelivr.net (`/npm/` and `/gh/`) | `application/javascript` | `*` | yes |
| unpkg.com | `text/javascript` | `*` | yes |
| esm.sh | `application/javascript` | `*` | yes |
| raw.githubusercontent.com | `text/plain` + `nosniff` | `*` | no, wrong MIME type |

Exact-version jsDelivr URLs are cached for a year as `immutable`; a range such as `@4` is cached for 7 days in the browser. Strudel's service worker also serves `raw.githubusercontent.com` cache-first for 30 days (`website/astro.config.mjs:74-96`, confirmed in the live `sw.js`), so that host is a poor choice for data files too.

## 2. Registering controls and methods, sharing instances

`evalScope` copies every export of the loaded packages to `globalThis` (`packages/core/evaluate.mjs:9-27`). The site passes it core, webaudio, midi and others (`website/src/repl/util.mjs:83-116`). The live bundle exports `WebMidi` and `enableWebMidi` from its midi chunk and passes that chunk to `evalScope`. [live]

```js
// bridge.js: no imports from Strudel
const { Pattern, register, registerControl } = globalThis;
const { fmcut } = registerControl('fmcut');        // adds Pattern.prototype.fmcut
const felucca = register('felucca', (pat) => pat.onSchedule(send));
Object.assign(globalThis, { fmcut, felucca });     // needed for standalone fmcut("1 2")
```

This shape was run through Strudel's evaluator: `note("c e").zzcut("<10 20>").zzmul("1:2").zzplay()` produced `{note:"c", zzcut:10, zzmul:1, zzmulb:2}`. [run]

- `registerControl(name, ...aliases)` adds a method that sets `hap.value[name]`; an array of names splits `"a:b"` values across them (`packages/core/controls.mjs:17`, `:101-112`).
- `register(name, fn)` adds a method whose arguments are patternified; the pattern is the last argument (`packages/pattern/register.mjs`).
- Neither function creates a global. The page-level `evalScope(bag)` does, and also makes the names visible to mondo notation.
- **Names already taken**: `fm`, `fmi`, `fm1`, `cutoff`, `sysex`. **Free**: `engine`, `preset`, `algo`, `param`, `patch`, `cc`, `felucca`, `bridge`. [run, core package only; check the final names against `globalThis` on the live page]
- **Why not bundle core**: a second copy has its own `Pattern` class and alias registry, so its methods would not appear on the page's patterns. Strudel only logs a warning (`packages/pattern/index.mjs`, `_strudelLoaded`).
- **WebMidi** is exported for this purpose: "if you use WebMidi from outside of this package, make sure to import that instance" (`packages/midi/midi.mjs:29-30`).

These globals are a side effect, not a versioned API. `onSchedule` itself only replaced `onTrigger` in October 2026 ([PR #2138](https://codeberg.org/uzu/strudel/pulls/2138)). The Bridge should check for what it needs at load and report a clear error.

## 3. Scheduling and timestamps

`Pattern.prototype.onSchedule(fn, dominant = true)` stores the callback in the hap context. `dominant` turns off the default audio output (`packages/pattern/pattern.mjs:809-824`, `packages/core/repl.mjs:339-352`).

- `time` is the target time in **seconds on the scheduler's clock**, with 0.1 s of latency already added (`packages/core/cyclist.mjs:98-107`).
- **Lead time**: over 4 s of `note("c*16")`, the callback ran 110 to 320 ms before the target time. The first event had the minimum, 110 ms. [run, idle Node process; a busy page will have less]
- **Conversion**: `getClockBridge().getPerformanceTime(time)` returns milliseconds on the `performance.now()` clock, which is what `MIDIOutput.send` expects. Stock `.midi()` does the same (`packages/midi/midi.mjs:355-364`, `packages/superdough/clockbridge.mjs:41-44`).
- The result can be `NaN` just after audio starts, so skip or fall back. Call `ensureMinimalOutput()` as `.midi()` does: it keeps the audio clock running when a pattern makes no sound (`packages/superdough/helpers.mjs:14-28`).
- **OSC audio engine setting**: the scheduler clock becomes `performance.now()/1000` (`website/src/repl/useReplContext.jsx:71-73`), so the ClockBridge conversion would be wrong. `performance.now() + (time - getClockTime()) * 1000` works with both clocks but is not smoothed. [read]
- **Firefox**: stock code avoids timestamps there because of [bug 2062997](https://bugzilla.mozilla.org/show_bug.cgi?id=2062997) and sends from an audio-clock callback instead, which its comment calls "still jittery" (`packages/midi/midi.mjs:175-192`).
- **Errors**: the stored wrapper does not return the callback's promise, so a rejected `async` callback becomes an unhandled rejection and never reaches the Strudel console. [run] The Bridge must catch its own errors and call `logger()`.

**MIDI Start.** For every hap whose whole begins at cycle 0, stock `.midi()` also sends `0xFA` (`packages/midi/midi.mjs:457-461`). The fake device received it. [run] The repository contains a listener for a `strudel-stop` message that would send MIDI Stop (`:74-84`), but no code that posts it. Since Felucca's own steps must stay stopped, the Bridge should send notes itself instead of reusing `.midi()`.

## 4. SysEx input

`enableWebMidi()` calls `WebMidi.enable(callback, { sysex: true })` (`packages/midi/midi.mjs:58-69`). webmidi 3.3.1 treats the second argument as its legacy SysEx flag, so `requestMIDIAccess` received `{ sysex: true }`. [run] The same code is in the live midi chunk. [live]

```js
await enableWebMidi();            // resolves undefined if already enabled
const input = WebMidi.inputs.find((i) => i.name.includes('FM'));
input.addListener('sysex', (e) => handle(e.message.data)); // full frame, F0..F7
```

A request/reply round trip worked against the fake device, with the whole frame in `e.message.data`. [run]

- `midin()` is not usable for replies. Its listener reads every message as a CC, and it sends saved CC values back to the device after connecting (`packages/midi/input.mjs:49-80`, `:118-130`). Using it on the FM-1 would also write unexpected CCs.
- Web MIDI needs a secure context, and its Permissions Policy default is `'self'` ([spec](https://www.w3.org/TR/webmidi/)). Top-level strudel.cc qualifies; a cross-origin iframe needs `allow="midi"`.
- If `.midi()` and the Bridge both enable WebMidi before either finishes, access is requested twice. The Bridge should keep one shared promise. [read]

## 5. Lifecycle

**Re-evaluation**

- The module body runs once per URL and page; a second `import()` returned the same instance. [run] A different URL, such as another version, is a second instance, so guard with one global singleton.
- A failed fetch is removed from the module map, so a later `import()` can retry ([HTML spec](https://html.spec.whatwg.org/multipage/webappapis.html#fetch-a-single-module-script)). [browser]
- The scheduler keeps running and the pattern is swapped (`packages/core/cyclist.mjs:189-194`). Callbacks from the old pattern stop, but messages it already queued are still sent.
- Registered methods and Bridge state remain until reload, even if the import line is deleted.

**Stop**

- No callback reaches pattern code. `scheduler.stop()` only stops the clock (`packages/core/cyclist.mjs:183-188`). Queued note-offs are still delivered, so notes end normally.
- To detect stop, the options are polling `getIsStarted()`, listening for the `strudel.log` document event with message `[cyclist] stop`, or wrapping `strudelMirror.repl.scheduler.onToggle`. The wrap worked on a `repl()` instance. [run] All three are internals.
- "Parameters stay where the pattern left them" needs no work for parameters already sent. A Bridge-side queue of pending requests does need a rule for stop.

**Shared links**

- The link holds the code itself after `#`. Opening it loads the code but does not run it; the import happens when the visitor presses play (`website/src/repl/useReplContext.jsx:146-163`).
- The **share button** prepends the author's prebake script by default (`:257-263`, `website/src/settings.mjs:69`). Both then share one scope, so a `const` declared in both is a syntax error.
- The **address bar** holds the pattern only (`:114-119`). Copying that URL loses a Bridge loaded from prebake.
- An inline `await import('...')` in the pattern is therefore the most reliable form for sharing. Pin the version, because the link never changes.

## 6. Deployed site compared with `main`

- The live files are dated 2026-12-16 12:57 UTC. The last merge into `main` before that is `507c85a` (2026-12-15). That this is the deployed commit is inferred from the dates; the site does not state it.
- Between `507c85a` and `226316f`, `core`, `midi`, `transpiler`, `codemirror`, `superdough` and `webaudio` have no changes. `pattern` only loses its URL hash helpers, and `mini` gets parser changes.
- The evaluator path, prebake handling, `enableWebMidi`, `.midi()` and `onSchedule` read in the live bundles match the source.
- The visible difference is share links: `main` now writes compressed `#~...` hashes (`website/src/hashing.mjs`), while the live site still uses plain base64.
- Maintainers redeploy strudel.cc from `main` about once a week (`CONTRIBUTING.md:139-146`). [hot.strudel.cc](https://hot.strudel.cc/) is built on every merge, so it is the place to catch breakage early. A service worker asks users before updating (`website/src/pwa.ts`), so some will run older builds.

## To be tested in a real browser

1. Import from the chosen CDN in both pattern and prebake, in Chrome, Edge and Firefox, and recovery after a failed import.
2. The MIDI and SysEx permission prompt: when it appears, and whether calling `enableWebMidi()` from an evaluation counts as a user gesture where one is needed.
3. SysEx round-trip time and frame integrity with the FM-1.
4. Real lead time and jitter with a busy page or a background tab.
5. Whether `MIDIOutput.clear()` can cancel queued messages on stop.
6. Behaviour with the sync setting on, which uses another scheduler (`packages/core/neocyclist.mjs`), and with the OSC engine.
