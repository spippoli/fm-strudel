# FM-1 SysEx and CC limits, measured

Measurements for [issue #5](https://github.com/spippoli/fm-strudel/issues/5), on one FM-1 with official Felucca 1.8.5 over USB, screen on, clock on INT. Sent from Chrome 159 on Linux, on the live strudel.cc page, with raw Web MIDI.

## Summary

- **A Parameter write over SysEx costs about 87 ms of the Device's time, so the limit is about 11 writes per second for the whole Device.** This holds however the writes are sent. Every write forces a full screen redraw, and the main loop then handles one write per redraw.
- **The first write after a pause is fast**: its reply comes in about 2 ms. Only writes that follow within about 90 ms wait.
- **CC is hundreds of times faster.** 4000 CC/s for 2 s left every final value correct. 500 CC/s did not disturb notes; 2000 CC/s delayed them by about 3 ms.
- **SysEx does not disturb notes until its queue is full.** With up to 80 writes sent at once, a note was at most 15 ms late. With 100 it was over 3 s late.
- **Engine and preset changes over SysEx are as quick as a write** (2 ms reply), and cost the same redraw.
- **A note needs at least 5 ms after a Program Change**, and about 100 ms if a write or another preset change came just before.

## SysEx

Round trip from `send()` to the reply in the page, in ms. No reply was lost in any row.

| Case | n | Median | p95 | Worst |
|---|---|---|---|---|
| `PING` | 300 | 1.6 | 3.3 | 4.8 |
| `TRACK_PARAM` read | 300 | 1.6 | 2.8 | 4.1 |
| `TRACK_PARAM` read, four busy Tracks | 200 | 2.0 | 3.6 | 52.8 |
| `TRACK_PARAM` write, each after the previous reply | 200 | 89.9 | 90.5 | 92.1 |
| Same, four busy Tracks | 200 | 92.6 | 93.4 | 94.3 |
| Write of an unchanged value | 100 | 89.9 | 90.5 | 92.3 |
| Write to a Track that is not selected | 100 | 89.9 | 90.4 | 91.8 |
| Write, 50 ms pause after each reply | 60 | 39.7 | 40.4 | 87.4 |
| Write, 100-118 ms pause after each reply | 50 | 1.8 | 3.6 | 37.8 |
| Write, 150-168 ms pause after each reply | 50 | 2.0 | 3.0 | 4.1 |

An earlier run of 1000 idle writes gave a median of 87.0 and a worst case of 90.3.

Sending ahead does not help throughput:

| Writes in flight | Writes | Lost | Per second |
|---|---|---|---|
| 1, 4, 16, 48 | 150 each | 0 | 11-12 |
| 300 at once | 300 | 0 | 11 (the last value was correct) |
| 1, four busy Tracks | 150 | 0 | 11 |
| 16, four busy Tracks | 150 | 0 | 13 |

**Cause, from source**: a write sets `ui.force = 1` (`editor.c:855`); the main loop draws the screen once per pass and answers further frames only in what is left of a 15 ms frame (`main.c:230-275`). Reads do not redraw, which is why they are 50 times faster. An unchanged value costs as much as a new one, so the Bridge must drop those itself.

## CC

| Stream | n | Result |
|---|---|---|
| 500, 1000, 2000, 4000 CC/s for 2 s, 6 CCs on 4 channels | 1000-8000 | All 24 final values correct at each rate |
| Burst of 100 to 2000, no pacing | 6 bursts | Final value correct; drained in 11-133 ms |
| Burst of 4000, no pacing | 2 | **Messages lost**, including the SysEx sent after it |

Only final values were checked, so a lost intermediate value would go unnoticed. Where the 4000 burst was lost (Chrome, ALSA or the Device) was not determined.

## Note timing

A DRUM rim hit every 150 ms, recorded through the Device's USB audio. Offsets are against a grid fitted to the idle segments.

| Load | Notes | Median offset | p5 to p95 | Missing |
|---|---|---|---|---|
| Idle (6 segments) | 233 | -0.3 to +0.1 ms | about ±1.4 ms | 2, at the very start |
| 500 CC/s | 58 | -0.1 ms | -1.4 to +1.4 ms | 0 |
| 2000 CC/s | 58 | **+3.4 ms** | +1.3 to +6.4 ms | 0 |
| SysEx writes, 1 in flight | 58 | -0.1 ms | -1.4 to +1.1 ms | 0 |
| SysEx writes, 16 in flight | 58 | 0.0 ms | -1.4 to +1.3 ms | 0 |
| SysEx writes, 80 in flight | 78 expected | Grid lost | beyond the 150 ms spacing | not measurable |

The idle spread matches the Device's 2.9 ms audio block.

Delay of one note sent right behind a burst of writes, two runs:

| Writes in the burst | 0 | 10 | 40 | 55 | 60 | 65 | 70 | 80 | 100 |
|---|---|---|---|---|---|---|---|---|---|
| Note late by (ms) | 1, 1 | 7, 4 | 7, 7 | 13, 10 | 10, 13 | 9, 12 | 12, 15 | 13, 15 | **3147, 3794** |

## Engine and preset changes

All on Track 1.

| Change | n | Median | p95 | Worst |
|---|---|---|---|---|
| `TRACK`, already selected | 30 | 1.0 | 1.5 | 1.6 |
| `PRESET`, same engine, 250 ms apart | 30 | 2.2 | 2.6 | 2.7 |
| `PRESET`, other engine (ANALOG, LOFI), 250 ms apart | 30 | 2.1 | 2.8 | 3.1 |
| `PRESET`, back to back | 20 | 86.9 | 87.5 | 87.5 |
| Program Change until the Device reports the preset | 30 | 4.8 | 80.8 | 81.0 |

Gap between the change and the next note, judged by how much of the note was heard, 6 repetitions per gap:

| Change | Notes cut | Not cut |
|---|---|---|
| Program Change, Device otherwise idle | 0 ms: 6 of 6. 2 ms: 4 of 6 | 5 ms and more |
| Program Change 8 ms after a write | 20 and 60 ms: nearly all | 100 ms and more |
| `PRESET` to another engine, Device otherwise idle | None, from 0 ms up | All gaps, apart from the first repetition, whose level was off at every gap |

These cuts were clear on ANALOG preset 0. Preset 1 gave no usable contrast. In the second row the recording level drifted during the run, so read it as a threshold between 60 and 100 ms, which agrees with the 87 ms redraw. A `PRESET` sent while the Device is redrawing was not tested and should behave like the second row.

## Browser

| Check | Result |
|---|---|
| `await import('https://...')` on strudel.cc | Works in the page (a public module from jsDelivr), called from the page, not from pattern code |
| Reading SysEx replies | Works |
| `MIDIOutput.clear()` | **Does not exist in Chrome 159.** A message queued with a timestamp cannot be cancelled: 10 of 10 arrived |
| Permission prompt | Not seen: the permission was granted through DevTools |

How far ahead of the event `onSchedule` fires, in ms:

| Page | n | Min | p5 | Median | Max |
|---|---|---|---|---|---|
| Idle | 200 | 236 | 248 | 301 | 368 |
| Main thread blocked 80 of every 100 ms | 200 | 194 | 220 | 311 | 372 |
| Main thread blocked 300 of every 600 ms | 138 | 142 | 192 | 308 | 367 |
| Hidden tab, 40 s | 321 | 237 | 251 | 306 | 374 |

No event was late. In the third row fewer events arrived than the pattern has (138 instead of about 200), so long blocks may lose events. The cause was not examined.

What stock `.midi('Felucca')` sends on play:

- **First play after loading the page: the first note and Start (`FA`) are never sent.** Web MIDI is still being enabled when cycle 0 is scheduled (inferred from `midi.mjs`).
- **Second play: Start is sent**, right after the first note.
- No Stop (`FC`) was seen when stopping through `strudelMirror.stop()`. The page's own stop button was not tested.

## Consequences for the Bridge

1. About 11 SysEx writes per second are shared by all Tracks. Anything modulated by a pattern needs a CC; SysEx suits occasional changes.
2. Skip unchanged values, keep only the latest value per Parameter, and keep few writes in flight: more gains nothing and, past about 80, blocks notes for seconds.
3. `onSchedule`'s lead of about 240 ms or more leaves room for two or three writes before a note.
4. Queued messages cannot be cancelled, so do not hand messages to Web MIDI far ahead of time.

## Differences from the earlier research

- The source reading expected 1.8.5's queue to allow sending ahead. It does avoid loss, but gives no extra speed.
- The estimated 60-write queue is not contradicted: notes were still on time behind 80 writes and blocked behind 100. The exact limit was not searched for.

## Not covered

- **Screen off, and pages other than the one shown**: the redraw may cost less. Changing either needs someone at the Device.
- Edge, Firefox, other operating systems, other FM-1 units
- Audible stepping of fast CC changes
- Hidden tabs beyond 40 s, where Chrome may throttle timers harder

## Method

Scripts are in [`fm1-midi-limits/`](fm1-midi-limits/). They start a separate Chrome with a temporary profile and drive it over the DevTools protocol.

- `state.py save|diff|restore FILE`: the Device's live state (needs `mido` and `python-rtmidi`). Run `save` first and `restore` last.
- `bench1.mjs` to `bench4.mjs PROFILE_DIR`: the measurements, run from this folder. `bench2` and `bench4` also record the Device with `arecord`.
- `analyze.py`, `analyze_burst.py`: note onsets and levels from the recordings (need `numpy`).

No flash-writing command was sent. All Parameters, engines, presets, the selected Track and the globals were read back equal to the saved state afterwards. The Device's single undo copy was replaced by the preset changes.
