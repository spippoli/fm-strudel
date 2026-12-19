# Prototype: a faster Parameter path in Felucca

For [issue #13](https://github.com/spippoli/fm-strudel/issues/13). Two small changes to official Felucca 1.8.5, built as `v1.8.5-fast` and measured on one FM-1 on 2026-12-19.

`felucca-1.8.5-fast.patch` is a derivative of [Felucca](https://github.com/hugelton/Felucca) and is licensed **GPL-3.0-only**, like the original. It applies to tag `v1.8.5` (`f5b8b5d`).

## The changes

- **A. No forced redraw.** A `TRACK_PARAM` write no longer sets `ui.force`, so the page follows the value the way it follows a CC. `SET` (command 3) and `PRESET` still force a redraw.
- **B. NRPN for every Parameter.** On the Track's channel, send CC 99 = 0, CC 98 = Parameter id, then CC 6 = value minus the Parameter's minimum. The value is exact, not scaled. CC 6 can be repeated for the same Parameter. It runs in the audio interrupt, in order with notes.
- **Detection.** The `INFO` reply ends with the tag `5A 01 caps`: bit 0 is A, bit 1 is B.

## Results

Sent from Chrome 159 on Linux, clock on INT, screen on. The official column comes from [issue #5](https://github.com/spippoli/fm-strudel/issues/5).

| | Official 1.8.5 | `v1.8.5-fast` |
|---|---|---|
| SysEx write, median reply (n = 200) | 89.9 ms | **1.2 ms** (worst 2.9) |
| Same, four busy Tracks | 92.6 ms | **2.9 ms**, p95 49, worst 59 |
| Writes per second, one at a time | 11 | **611** |
| Same, four busy Tracks | 11 | **100** |
| Writes per second, 16 in flight, four busy Tracks | 13 | **722** |
| 300 writes at once | 11/s, none lost | about 6500/s, none lost |
| Note behind 100 writes sent at once | 3.1 to 3.8 s late | **16 to 18 ms late** |

NRPN: 24 of 24 final values correct at each of 200, 500, 1000 and 1300 Parameter changes per second, for 2 s. Only final values were checked. 1300 was the highest rate tried, not a limit found.

Note timing, a DRUM hit every 150 ms (idle spread about ±1.4 ms, no note missing under load):

| Load | Median delay | p95 |
|---|---|---|
| NRPN, 200 changes/s | +0.2 ms | +1.5 ms |
| NRPN, 600 changes/s | +3.8 ms | +5.9 ms |
| SysEx, 1 in flight | +0.1 ms | +1.6 ms |
| SysEx, 16 in flight | +4.3 ms | +6.1 ms |
| SysEx, 80 in flight | +5.2 ms | +7.1 ms |

The user watched the screen during the measurements and saw nothing wrong.

Unchanged limits:
- An unpaced burst of 4000 CCs still loses messages.
- `PRESET` back to back still takes about 76 ms each.
- A note sent together with a Program Change is cut. From 2 ms on it was not (6 repetitions per gap). A note sent together with an engine change was cut in 2 of 12 tries, and never from 5 ms on.

## Build and tests

- The unmodified source, built with the same toolchain, matched the official 1.8.5 app except for one byte, the build date.
- Felucca's host test suite gives the same result with and without the patch. It ends in "failed" in both cases, because some of its tests no longer compile on 1.8.5. The editor test is one of them, so **change A has no automated test**.
- Nine new checks for NRPN pass.
- Installed with Felucca's own `tools/fm1_install.py`. Parameters, presets and settings were unchanged afterwards. Going back to the official package uses the same installer and was not tried.

## Not covered

- Other screen pages than those shown during the runs, checked systematically
- NRPN while Felucca's own song or sequencer plays
- Other FM-1 units, Edge, Firefox

`bench5.mjs` is the NRPN measurement. It needs `cdp.mjs` and `page.js` from the branch `research/fm1-midi-limits`, which also has the other scripts.
