# What Felucca exposes over USB MIDI

Research for [issue #3](https://github.com/spippoli/fm-strudel/issues/3).

## Summary

- **Every sound Parameter of every Track can be set live, without changing the selected Track**, with SysEx `TRACK_PARAM` (command 31). Out of the box only 11 CCs reach a Parameter: 9 fixed ones, plus CC74 and CC71, whose target depends on the engine.
- **Timing differs.** Notes, CCs, bend and aftertouch are handled in order, inside the audio interrupt, once per 2.9 ms half buffer. A CC sent before a note is in force for that note. A SysEx write is applied by the main loop: it is neither block-accurate nor ordered with notes.
- **SysEx pacing depends on the version.** Firmware 1.8.5 queues incoming frames and holds the host back when the queue is full. Firmware 1.8.0 to 1.8.4 holds one frame and silently drops any that arrives early. The protocol document still describes the old behaviour. Waiting for each reply is safe on every version.
- **A preset can be changed on any Track with Program Change; an engine can only be changed on the selected Track** (`TRACK`, then `PRESET`). Both reset most of the sound and release the notes sounding on that Track.
- **Not sending flash commands is not enough to keep flash untouched.** With RESTORE LAST ON, the default, the Device autosaves by itself once the music has changed and then been silent for 10 s (section 6.2).
- With Felucca's own transport stopped, nothing the Bridge sends is recorded as automation. Parameter writes take no undo copy; sound loads replace the only one.

Nothing here was measured. No MIDI was sent to the Device. Section 8 lists what needs the real one.

## 0. Sources and version

| What | Revision |
|---|---|
| [Felucca](https://github.com/hugelton/Felucca) tag `v1.8.5` (2026-12-11, latest stable) | `f5b8b5d84fa322ec662f8918d78701a7366345d9` |
| Clone first read, `main` | `63ab98e36e3b55c01864adb13a68d2f4107d34bd` |
| Submodule `firmware/bsp` (felucca-bsp) at v1.8.5 | `34a15b91507691be3cec026fb39f41b902e8379a` |
| Submodule `firmware/engines` (Felucca-Engines) at v1.8.5 | `9a304aac5b2c29b14f38b8c7777f2dea5531bb92` |

The two Felucca revisions differ only in `README.md`, so the line numbers hold for both. **Citations are to v1.8.5. A bare file name means `firmware/src/`; `usb.c` means `firmware/bsp/chip/usb.c`.** The firmware code is the authority; `web/EDITOR_PROTOCOL.md` ("the protocol document") is cited where it disagrees.

Between 1.8.0 and 1.8.5 the Parameters, the CC map and the routing did not change. SysEx reception (section 4.2) and tempo following (section 7) did.

### First-read claims, checked

| Claim | Verdict |
|---|---|
| One SysEx request at a time, early frames dropped | True for 1.8.0 to 1.8.4, **false for 1.8.5** |
| `TRACK_PARAM` is command 31 | True (`editor.c:14-21`) |
| CCs are handled in the audio interrupt | True (`audio.c:112-136`, `seq.c:1453-1468`) |

## 1. Two paths into the Device

| | Channel messages | SysEx |
|---|---|---|
| Carries | Notes, CC, bend, aftertouch, Program Change | Everything else |
| Runs in | Audio interrupt (Program Change: noted there, loaded by the main loop) | Main loop |
| Takes effect | Start of the next half buffer rendered (128 frames, 2.9 ms; `core.h:15`) | When the main loop reaches the frame, then the next block rendered |
| Order | Strict among channel messages | Strict among SysEx frames |
| Reply | None | One reply per valid request |

There is no ordering guarantee between the two paths. A note sent right after a `TRACK_PARAM` can sound before the Parameter changes. Several Parameters cannot be set atomically.

## 2. Incoming channel messages

### 2.1 Routing: which Track a channel reaches

Global `G_ROUTE` (id 14), shown as MENU > MIDI > MIDI IN. Source: `seq.c:63-70`, `seq.c:1269-1296`, `params.c:53`.

| Value | Name | Channels |
|---|---|---|
| 0 (default) | CH1-4 | 1..4 play Tracks 1..4 |
| 1 | SEL | Every channel plays the selected Track |
| 2 | CH5-8 | 5..8 play Tracks 1..4 |
| 3 | CH9-12 | 9..12 play Tracks 1..4 |
| 4 | CH13-16 | 13..16 play Tracks 1..4 |
| 5 | TRACK | Each Track has its own channel, OMNI or OFF. First Track with the channel wins, then the first OMNI Track |

- A channel outside the mode is ignored for everything, panic CCs included (`midi_control.c:394-401`).
- Changing the mode releases notes held on channels no longer heard (`midi_control.c:367-387`).
- Set it with `SET` scope 1 id 14, or `MENU_SET` id 21. The Track channels are `MENU_SET` ids 26..29 (0..15 for channels 1..16, 16 OMNI, 17 OFF). These live in RAM with the project and do not save settings (`editor_menu.c:14-17`, `108`), but they count as a change for the autosave (section 6.2).

### 2.2 Messages

| Message | Effect | Source |
|---|---|---|
| Note on, note off | Plays the Track. Velocity 0 is note off | `midi_control.c:402-403` |
| Pitch bend | 14 bit, ±2 semitones by default; RPN 0 sets 0..24 semitones plus cents. Ignored by DRUM | `midi_control.c:24-44`, `352-360` |
| Channel aftertouch | Matrix source AT, and `P_ATDST` by `P_ATAMT` | `mod.c:358-361` |
| Polyphonic aftertouch | Ignored | `midi_control.c:398-414` |
| Program Change | Preset inside the Track's current engine (section 5) | `midi_control.c:389-414` |
| CC | See 2.3 | `midi_control.c:308-365` |
| Clock, Start, Continue, Stop | Only with the clock source set to USB (section 7) | `seq.c:1459-1465` |
| Other system messages | Dropped | `usb.c:2204-2240` |

Notes in detail:

- MIDI notes are not changed by the Track's scale, quantise or transpose (`seq.c:42-44`). They do go through the arpeggiator when it is on (`seq.c:672-683`) and through `P_CHRD`, so one note can play a chord.
- `P_MUTE` drops note-ons (`voice.c:398`).
- Polyphony is 8 voices for the **whole Device**, not per Track (`voice.c:125`, `191`, `230`). VOICE is further limited to 4 per Track, FM6 to 6, PHYS and GRAIN to 3.
- DRUM maps General MIDI notes 35..81 to eight lanes. The notes that play each lane at its designed pitch are KICK 36, SNARE 38, CLAP 39, HATCL 42, HATOP 46, TOM 45, RIM 37 and BELL 56; the rest play a lane at another pitch or a related sound. Notes outside 35..81 fold to 36..47. Note-off does not end a hit (`eng_drum.c:76-131`).
- SLICE plays a slice per note, from note 60 up (`eng_slice.c`, header).
- A note for an unselected Track can show "MIDI IN -> Tn" on the screen (`ui_input.c:1536-1544`). With AUTO SELECT on, notes also **change the selected Track** (`ui_input.c:1499-1521`).

### 2.3 Control Change

Standard map, always on, for the Track the channel plays (`midi_control.c:216-231`):

| CC | Parameter | CC | Parameter |
|---|---|---|---|
| 5 | 38 GLD | 74 | Engine brightness (below) |
| 7 | 0 LVL | 75 | 2 DEC |
| 10 | 39 PAN | 91 | 36 REV |
| 71 | Engine resonance (below) | 93 | 34 CHO |
| 72 | 4 REL | 94 | 35 DLY |
| 73 | 1 ATK | | |

| Engine | CC74 | CC71 | Engine | CC74 | CC71 |
|---|---|---|---|---|---|
| ANALOG | CUT | RES | GRAIN | TONE | none |
| PHASE | DCW | none | PHYS | BRIT | none |
| LOFI | TONE | none | DRUM | TONE | none |
| SAMPLE | CUT | none | NOISE | FREQ | RES |
| VOICE | none | Q | FM6 | MLVL | none |
| TRIO | CUT | RES | SLICE | TONE | none |
| WHEEL | none | none | | | |

The value is scaled over the Parameter's range: `min + (value * (max - min) + 63) / 127` (`midi_control.c:233-241`). 64 is the middle of a bipolar Parameter. A range of 0..127 is reached in full.

CCs with a fixed meaning (`midi_control.c:308-365`, `mod.c:358-370`):

| CC | Effect |
|---|---|
| 1 | Matrix source MODW |
| 11 | Matrix source EXPR (full by default) |
| 64 | Sustain, on from 64 |
| 120 | All sound off, immediate |
| 123 | All notes off, normal release, honours sustain |
| 121 | Resets bend, wheel, aftertouch, expression and sustain. Not the Parameters |
| 6, 38, 100, 101 | RPN 0, bend range |
| 98, 99 | Cancel the RPN selection. NRPN is not supported |

CC 0 and 32 (bank select) do nothing.

**MIDI LEARN** (`midi_control.c:242-287`): up to 16 CCs, each tied to one Parameter of one Track, from any channel heard. A learned CC leaves the standard map on every channel. Any Parameter can be learned; CC 0, 1, 6, 11, 32, 38, 64, 96..101 and 120..127 cannot. The table is a Device setting, so `LEARN_SET` **writes flash**.

CC cannot reach globals (delay, reverb, chorus, tempo).

## 3. Parameters

How each can be set:

- **SysEx `TRACK_PARAM`: every id 0..113, on any Track.**
- `SET` scope 0: the same ids, selected Track only.
- CC: only where the CC column has a number, or through MIDI LEARN.
- Globals: `SET` scope 1 only.

Values are the stored integers. They are clamped to the range of the Track's current engine. Ranges and labels can be read from the Device with `DESC`.

Ids 106..113 have moved between releases (`P_E0` was 96 in 1.2 to 1.4, 103 in 1.5 to 1.7, 106 in 1.8; protocol document, lines 44-75). Read `P_E0` and `P_COUNT` from `INFO` instead of hard-coding them.

### 3.1 Common Parameters, every engine

Source: ids `core.h:51-84`, descriptors `params.c:90-180`.

| Id | Name | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 0 | `P_LEVEL` | LVL | 0..127 | 104 | Track level; dB curve | 7 |
| 1 | `P_ATK` | ATK | 0..127 | 10 | Envelope attack; time curve | 73 |
| 2 | `P_DEC` | DEC | 0..127 | 70 | Envelope decay; time curve | 75 |
| 3 | `P_SUS` | SUS | 0..127 | 90 | Envelope sustain; % |  |
| 4 | `P_REL` | REL | 0..127 | 60 | Envelope release; time curve | 72 |
| 5 | `P_ED_FLT` | FLT | -64..63 | 0 | Envelope to filter; bipolar % |  |
| 6 | `P_ED_PIT` | PIT | -64..63 | 0 | Envelope to pitch; bipolar % |  |
| 7 | `P_ED_SHP` | SHP | -64..63 | 0 | Envelope to shape; bipolar % |  |
| 8 | `P_ED_FX` | FX | -64..63 | 0 | Inert, nothing reads it; bipolar % |  |
| 9 | `P_LRATE` | RATE | 0..127 | 60 | LFO rate; LFO Hz curve |  |
| 10 | `P_LWAVE` | WAVE | 0..4 | 0 | LFO wave; 0=SIN 1=TRI 2=SAW 3=SQR 4=S&H |  |
| 11 | `P_LPHASE` | PHS | 0..127 | 0 | LFO start phase |  |
| 12 | `P_LFADE` | FADE | 0..127 | 0 | LFO fade-in; time curve |  |
| 13 | `P_LD_PIT` | PIT | -64..63 | 0 | LFO to pitch; bipolar % |  |
| 14 | `P_LD_FLT` | FLT | -64..63 | 0 | LFO to filter; bipolar % |  |
| 15 | `P_LD_SHP` | SHP | -64..63 | 0 | LFO to shape; bipolar % |  |
| 16 | `P_LD_AMP` | AMP | 0..127 | 0 | LFO to amplitude; % |  |
| 17 | `P_AMODE` | MODE | 0..14 | 0 | Arpeggiator mode; 0=OFF 1=UP 2=DN 3=UPDN 4=RND 5=ORD 6=REPEAT 7=DNUP 8=UP+8 9=CONV 10=DIVG 11=PINKY 12=THUMB 13=WALK 14=CHORD |  |
| 18 | `P_ARATE` | RATE | 0..9 | 2 | Arpeggiator rate; note value list below |  |
| 19 | `P_AOCT` | OCT | 1..4 | 1 | Arpeggiator octaves |  |
| 20 | `P_AGATE` | GATE | 1..127 | 64 | Arpeggiator gate; % |  |
| 21 | `P_ASWING` | SWG | 0..100 | 0 | Arpeggiator swing; % |  |
| 22 | `P_APROB` | PROB | 0..127 | 127 | Arpeggiator note probability; % |  |
| 23 | `P_AHOLD` | HOLD | 0..1 | 0 | Arpeggiator hold; 0=OFF 1=ON |  |
| 24 | `P_AORDER` | ORD | 0..1 | 0 | Arpeggiator note order; 0=NOTE 1=PLAY |  |
| 25 | `P_ROOT` | ROOT | 0..11 | 0 | Scale root; note C..B |  |
| 26 | `P_SCALE` | SCL | 0..15 | 0 | Scale; scale list below |  |
| 27 | `P_QUANT` | QNT | 0..4 | 0 | Key and step quantise; not applied to MIDI IN notes; 0=OFF 1=SNAP 2=WHITE 3=SEQ 4=SEQ+T |  |
| 28 | `P_TRANS` | TRN | -24..24 | 0 | Transpose of the Device's keys; not applied to MIDI IN notes; semitones |  |
| 29 | `P_SLEN` | LEN | 1..64 | 16 | Felucca pattern length; steps |  |
| 30 | `P_SDIV` | DIV | 0..9 | 2 | Felucca step length; note value list below |  |
| 31 | `P_SSWING` | SWG | 0..100 | 0 | Felucca pattern swing; % |  |
| 32 | `P_SGATE` | GATE | 1..127 | 64 | Felucca step gate; % |  |
| 33 | `P_DIST` | DST | 0..127 | 0 | Distortion; % |  |
| 34 | `P_CHOR` | CHO | 0..127 | 0 | Chorus send; % | 93 |
| 35 | `P_DLY` | DLY | 0..127 | 0 | Delay send; % | 94 |
| 36 | `P_REV` | REV | 0..127 | 0 | Reverb send; % | 91 |
| 37 | `P_VOICE` | VCE | 0..3 | 0 | Voice mode; 0=POLY 1=MONO 2=LEG 3=UNI |  |
| 38 | `P_GLIDE` | GLD | 0..127 | 0 | Glide time; time curve | 5 |
| 39 | `P_PAN` | PAN | -64..63 | 0 | Pan; bipolar % | 10 |
| 40 | `P_MUTE` | MUTE | 0..1 | 0 | Mute; note-ons are dropped while on; 0=OFF 1=ON |  |
| 41 | `P_GLMODE` | GLMOD | 0..1 | 0 | Glide by rate or by time; 0=RATE 1=TIME |  |
| 42 | `P_PRIO` | PRIO | 0..2 | 0 | Note priority; 0=LAST 1=LOW 2=HIGH |  |
| 43 | `P_ALLOC` | ALLOC | 0..1 | 0 | Voice allocation; 0=ROT 1=REUSE |  |
| 44 | `P_DETUNE` | DTUNE | 0..127 | 40 | Unison detune |  |
| 45 | `P_SLCR` | SLCR | 0..2 | 0 | Slicer insert mode; 0=OFF 1=GATE 2=STUT |  |
| 46 | `P_SLPAT` | PAT | 1..16 | 1 | Slicer pattern |  |
| 47 | `P_SLRATE` | RATE | 0..5 | 1 | Slicer rate; 0=1/8 1=1/16 2=1/32 3=8T 4=16T 5=32T |  |
| 48 | `P_SLDEPTH` | DEPTH | 0..127 | 127 | Slicer depth; % |  |
| 49 | `P_M1SRC` | SRC1 | 0..10 | 0 | Matrix slot 1 source; modulation source list below |  |
| 50 | `P_M1DST` | DST1 | 0..22 | 0 | Matrix slot 1 destination; modulation destination list below |  |
| 51 | `P_M1AMT` | AMT1 | -64..63 | 0 | Matrix slot 1 amount; bipolar % |  |
| 52 | `P_M2SRC` | SRC2 | 0..10 | 0 | Matrix slot 2 source; modulation source list below |  |
| 53 | `P_M2DST` | DST2 | 0..22 | 0 | Matrix slot 2 destination; modulation destination list below |  |
| 54 | `P_M2AMT` | AMT2 | -64..63 | 0 | Matrix slot 2 amount; bipolar % |  |
| 55 | `P_M3SRC` | SRC3 | 0..10 | 0 | Matrix slot 3 source; modulation source list below |  |
| 56 | `P_M3DST` | DST3 | 0..22 | 0 | Matrix slot 3 destination; modulation destination list below |  |
| 57 | `P_M3AMT` | AMT3 | -64..63 | 0 | Matrix slot 3 amount; bipolar % |  |
| 58 | `P_M4SRC` | SRC4 | 0..10 | 0 | Matrix slot 4 source; modulation source list below |  |
| 59 | `P_M4DST` | DST4 | 0..22 | 0 | Matrix slot 4 destination; modulation destination list below |  |
| 60 | `P_M4AMT` | AMT4 | -64..63 | 0 | Matrix slot 4 amount; bipolar % |  |
| 61..80 | `P_FM1_ATK`..`P_FM4_LEVEL` | ATK DEC SUS REL LVL, four times | 0..127 | 0 0 127 0 127 | Inert: operator envelopes of the retired DIGITAL engine | |
| 81 | `P_CHRD` | CHRD | 0..9 | 0 | One note plays a chord (also from MIDI IN); 0=OFF 1=DIA3 2=DIA7 3=MAJ 4=MIN 5=DOM7 6=MAJ7 7=MIN7 8=SUS4 9=POW |  |
| 82 | `P_VOIC` | VOIC | 0..4 | 0 | Chord voicing; 0=CLOSE 1=OPEN 2=INV1 3=INV2 4=+OCT |  |
| 83 | `P_LN0` | KICK | 0..127 | 127 | DRUM only: lane level; % |  |
| 84 | `P_LN1` | SNARE | 0..127 | 127 | DRUM only: lane level; % |  |
| 85 | `P_LN2` | CLAP | 0..127 | 127 | DRUM only: lane level; % |  |
| 86 | `P_LN3` | HATCL | 0..127 | 127 | DRUM only: lane level; % |  |
| 87 | `P_LN4` | HATOP | 0..127 | 127 | DRUM only: lane level; % |  |
| 88 | `P_LN5` | TOM | 0..127 | 127 | DRUM only: lane level; % |  |
| 89 | `P_LN6` | RIM | 0..127 | 127 | DRUM only: lane level; % |  |
| 90 | `P_LN7` | BELL | 0..127 | 127 | DRUM only: lane level; % |  |
| 91 | `P_LSYNC` | SYNC | 0..10 | 0 | LFO tempo sync; 0=OFF 1=4BAR 2=2BAR 3=1/1 4=1/2 5=1/4 6=1/8 7=8T 8=1/16 9=16T 10=1/32 |  |
| 92 | `P_LTRIG` | TRIG | 0..1 | 0 | LFO restarts per note, or runs free; 0=NOTE 1=FREE |  |
| 93 | `P_LPOL` | POL | 0..1 | 0 | LFO polarity; 0=BI 1=UNI |  |
| 94 | `P_SQNT` | QNTZ | 0..1 | 1 | Felucca step timing quantise; 0=OFF 1=ON |  |
| 95 | `P_SPRD` | SPRD | 0..127 | 0 | Stereo spread of POLY and UNI voices; % |  |
| 96 | `P_ITYPE` | INSRT | 0..8 | 0 | Insert effect type; 0=OFF 1=SOFT 2=HARD 3=FOLD 4=FUZZ 5=CRUSH 6=PHASR 7=FLANG 8=CHOR |  |
| 97 | `P_IA` | INS A | 0..127 | 64 | Insert value A (see below); % |  |
| 98 | `P_IB` | INS B | 0..127 | 96 | Insert value B (see below); % |  |
| 99 | `P_IC` | INS C | 0..127 | 96 | Insert value C (see below); % |  |
| 100 | `P_IMIX` | MIX | 0..127 | 127 | Insert dry/wet; % |  |
| 101 | `P_FTYPE` | TYPE | 0..2 | 0 | ANALOG only: filter type; 0=LP 1=BP 2=HP |  |
| 102 | `P_ESYNC` | ESYNC | 0..1 | 0 | ATK, DEC and REL become note values; 0=OFF 1=ON |  |
| 103 | `P_ATSNS` | AT | 0..10 | 0 | Pressure sensitivity of the Device's own keys; 0=OFF 1=1 2=2 3=3 4=4 5=5 6=6 7=7 8=8 9=9 10=10 |  |
| 104 | `P_ATDST` | ATDST | 0..22 | 0 | Aftertouch destination (MIDI aftertouch too); modulation destination list below |  |
| 105 | `P_ATAMT` | ATAMT | -64..63 | 0 | Aftertouch amount; bipolar % |  |

Value lists:

- Note values (18, 30): 0=1/4 1=1/8 2=1/16 3=1/32 4=8T 5=16T 6=1/2 7=1/1 8=2BAR 9=4BAR
- Scales (26): 0=CHR 1=MAJ 2=MIN 3=DOR 4=MIX 5=PEN 6=MPEN 7=HARM 8=PHRY 9=LYD 10=LOC 11=MEL 12=BLUES 13=WHOLE 14=DIMHW 15=DIMWH
- Modulation sources: 0=OFF 1=LFO 2=ENV 3=VEL 4=KEY 5=RAND 6=MODW 7=AT 8=EXPR 9=S&H 10=SLEW
- Modulation destinations: 0=OFF 1=PITCH 2=CUT 3=SHP 4=AMP 5=PAN 6=DIST 7=CHO 8=DLY 9=REV 10=RATE 11=VIB 12=E1 13=E2 14=E3 15=E4 16=E5 17=E6 18=E7 19=E8 20=DEPTH 21=VEL 22=TIME

Insert values A, B, C by type (`params.c:184-197`): SOFT, HARD, FOLD, FUZZ use DRIVE, TONE, LEVEL; CRUSH uses BITS, RATE, LPF; PHASR, FLANG, CHOR use RATE, DEPTH, FDBK.

### 3.2 Engine Parameters, ids 106..113

The same eight ids mean something different on each engine. Engine 1 is reserved: it was DIGITAL, and choosing it loads FM6 (`ui.c:1397-1400`). An engine 14, ADPCM, exists in the source but is not in the default build (`core.h:31-34`).

#### Engine 0: ANALOG

Source: `firmware/engines/src/eng_analog.c:220`. E2 is labelled SYNC when WAVE=SYNC; E3 is labelled SUB when WAVE=SUB (`:35-42`).

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | WAVE | 0..6 | 0 | Oscillator wave; 0=SAW 1=SQR 2=TRI 3=SIN 4=PWM 5=SYNC 6=SUB |  |
| 107 | E2 | DTN | 0..127 | 10 | Detune; cents |  |
| 108 | E3 | MIX | 0..127 | 64 | Oscillator mix; % |  |
| 109 | E4 | NOIS | 0..127 | 0 | Noise level; % |  |
| 110 | E5 | CUT | 0..127 | 90 | Filter cutoff; cutoff curve | 74 |
| 111 | E6 | RES | 0..127 | 30 | Filter resonance; % | 71 |
| 112 | E7 | DRV | 0..127 | 0 | Drive; % |  |
| 113 | E8 | KTR | 0..127 | 64 | Filter key tracking; % |  |

Presets: 0 SAW LEAD, 1 SOFT PAD, 2 SQR BASS, 3 PWM STR, 4 ACID, 5 SINE KEY, 6 RAVE, 7 SUB BASS, 8 PLUCK, 9 BRASS, 10 WIND, 11 STRINGS.

#### Engine 2: PHASE

Source: `firmware/engines/src/eng_phase.c:279`. Phase distortion.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | WAVE | 0..7 | 0 | Wave of line 1; 0=SAW 1=SQR 2=PLS 3=DSIN 4=SPLS 5=RSAW 6=RTRI 7=RTRP |  |
| 107 | E2 | WAVE2 | 0..8 | 0 | Second wave; 0=- 1=SAW 2=SQR 3=PLS 4=DSIN 5=SPLS 6=RSAW 7=RTRI 8=RTRP |  |
| 108 | E3 | DCW | 0..127 | 60 | Distortion depth (brightness); % | 74 |
| 109 | E4 | ENV | 0..127 | 64 | Envelope to DCW; % |  |
| 110 | E5 | DTN | 0..127 | 0 | Line detune; cents |  |
| 111 | E6 | LINE | 0..1 | 0 | How the lines combine; 0=MIX 1=RING |  |
| 112 | E7 | SUB | 0..127 | 0 | Sub level; % |  |
| 113 | E8 | FOLD | 0..127 | 0 | Wave folder; % |  |

Presets: 0 BRASS, 1 ORGAN, 2 STRING, 3 RESO, 4 BELL, 5 WIRE.

#### Engine 3: LOFI

Source: `firmware/engines/src/eng_lofi.c:227`. E3 becomes WAV# (16 tables) when WAVE=WRAM; E4 becomes DCY (stepped envelope) when CHIP=STEP (`:50-57`).

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | CHIP | 0..4 | 0 | Chip type; 0=4BIT 1=4B/2 2=8BIT 3=1BIT 4=STEP |  |
| 107 | E2 | WAVE | 0..4 | 0 | Wave; 0=PLS 1=TRI 2=SAW 3=NOIS 4=WRAM |  |
| 108 | E3 | DUTY | 0..127 | 64 | Pulse duty |  |
| 109 | E4 | CRSH | 0..127 | 0 | Sample-rate crush; % |  |
| 110 | E5 | SWP | 0..127 | 0 | Downward pitch sweep after note-on; % |  |
| 111 | E6 | VIB | 0..127 | 0 | Vibrato; % |  |
| 112 | E7 | ARP | 0..3 | 0 | Chip arpeggio; 0=OFF 1=OCT 2=MAJ 3=MIN |  |
| 113 | E8 | TONE | 0..127 | 127 | Low-pass; % | 74 |

Presets: 0 PULSE LD, 1 WAVE BASS, 2 ARP 8BIT, 3 WAVE LEAD, 4 STEP LEAD.

#### Engine 4: SAMPLE

Source: `firmware/src/eng_sample.c:247`. Sample sets 0..7 are PIANO, PIANO (alias), FLUTE, SAX, PIANO (alias), USR1, USR2, USR3 (`tools/gen_samples.py:73`, `eng_sample.c`).

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | SET | 0..7 | 0 | Sample set |  |
| 107 | E2 | TUNE | -24..24 | 0 | Tuning; semitones |  |
| 108 | E3 | BITS | 0..127 | 0 | Bit reduction |  |
| 109 | E4 | LOOP | 0..1 | 1 | Loop; 0=OFF 1=ON |  |
| 110 | E5 | CUT | 0..127 | 127 | Low-pass | 74 |
| 111 | E6 | - | 0..0 | 0 | Unused |  |
| 112 | E7 | DRV | 0..127 | 0 | Drive; % |  |
| 113 | E8 | - | 0..0 | 0 | Unused |  |

Presets: 0 PIANO, 1 alias of PIANO, 2 FLUTE, 3 SAX; 4 loads the DRUM engine instead (`ui.c:1354-1357`).

#### Engine 5: VOICE

Source: `firmware/src/eng_formant.c:224`. Formant voice, 4 voices at most.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | VOWL | 0..127 | 0 | Start vowel, A E I O U across the range |  |
| 107 | E2 | VOWL2 | 0..127 | 64 | End vowel |  |
| 108 | E3 | TALK | 0..127 | 0 | Time from VOWL to VOWL2; time curve |  |
| 109 | E4 | SHIFT | -12..12 | 0 | Formant shift; semitones |  |
| 110 | E5 | BUZZ | 0..127 | 64 | Glottal buzz; % |  |
| 111 | E6 | BRTH | 0..127 | 10 | Breath noise; % |  |
| 112 | E7 | Q | 0..127 | 64 | Formant resonance; % | 71 |
| 113 | E8 | RAND | 0..127 | 0 | Random vowel per note; % |  |

Presets: 0 CHOIR AAH, 1 VOX LEAD, 2 WOW BASS, 3 WHISPER.

#### Engine 6: TRIO

Source: `firmware/engines/src/eng_trio.c:358`. Three oscillators into one filter.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | WAVE | 0..15 | 0 | Oscillator set; 0=SAW3 1=PLS3 2=PPT 3=SST 4=TRI3 5=S&T 6=P&S 7=P+N 8=NOIS 9=SYNC 10=SYNCP 11=SYNC3 12=RING 13=RING3 14=R+S 15=R+SP |  |
| 107 | E2 | INT2 | -24..24 | 0 | Oscillator 2 interval; semitones |  |
| 108 | E3 | INT3 | -24..24 | -12 | Oscillator 3 interval; semitones |  |
| 109 | E4 | DTN | 0..50 | 6 | Detune; cents |  |
| 110 | E5 | MODE | 0..3 | 0 | Filter mode; 0=LP 1=BP 2=HP 3=NOT |  |
| 111 | E6 | CUT | 0..127 | 80 | Filter cutoff; cutoff curve | 74 |
| 112 | E7 | RES | 0..127 | 40 | Filter resonance; % | 71 |
| 113 | E8 | PW | 0..127 | 64 | Pulse width; % |  |

Presets: 0 FAT BASS, 1 ARP LEAD, 2 SYNC LEAD, 3 RING BELL, 4 CHIP CHOIR.

#### Engine 7: WHEEL

Source: `firmware/engines/src/eng_wheel.c:284`. Tonewheel organ. SUB, BODY and TOP offset groups of drawbars.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | REG | 0..15 | 4 | Drawbar registration; 0=FLUTE 1=MELLO 2=HOLLW 3=SMOOT 4=3BAR 5=BLUES 6=GOSPL 7=ROCK 8=TOPS 9=CLARI 10=REED 11=STRNG 12=CHAPL 13=BRITE 14=BASS 15=FULL |  |
| 107 | E2 | SUB | -8..8 | 0 | Sub drawbars offset |  |
| 108 | E3 | BODY | -8..8 | 0 | Body drawbars offset |  |
| 109 | E4 | TOP | -8..8 | 0 | Top drawbars offset |  |
| 110 | E5 | PERC | 0..6 | 0 | Percussion; 0=OFF 1=2ND 2=3RD 3=2SOFT 4=3SOFT 5=2SLOW 6=3SLOW |  |
| 111 | E6 | CLICK | 0..127 | 40 | Key click; % |  |
| 112 | E7 | DRV | 0..127 | 0 | Drive; % |  |
| 113 | E8 | ROTR | 0..2 | 1 | Rotary speaker; 0=OFF 1=SLOW 2=FAST |  |

Presets: 0 FULL ORGAN, 1 JAZZ PERC, 2 GOSPEL, 3 SOFT FLUTE, 4 ROCK DRIVE.

#### Engine 8: GRAIN

Source: `firmware/src/eng_grain.c:446`. Granular, 3 voices at most. SRC uses SAMPLE's set numbers.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | SRC | 0..7 | 0 | Sample set |  |
| 107 | E2 | POS | 0..127 | 32 | Position in the sample; % |  |
| 108 | E3 | SIZE | 0..127 | 80 | Grain size, 10..390 ms; % |  |
| 109 | E4 | DENS | 0..127 | 80 | Grain density; % |  |
| 110 | E5 | PTCH | -24..24 | 0 | Pitch; semitones |  |
| 111 | E6 | SPRD | 0..127 | 30 | Position and timing spread; % |  |
| 112 | E7 | RAND | 0..127 | 10 | Random detune and reversed grains; % |  |
| 113 | E8 | TONE | 0..127 | 127 | Low-pass; % | 74 |

Presets: 0 CLOUD PAD, 1 GLITCH, 2 FROZEN, 3 SHIMMER.

#### Engine 9: PHYS

Source: `firmware/src/eng_phys.c:241`. Physical models, 3 voices at most. With MODEL=MEMB, E2 is HARM and E7 is BEND; with MODEL=SYMP, E2 is CHRD (OCT 5TH 4TH MAJ MIN SUS 7TH ROOT), E5 is SYMP and E7 is BUZZ.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | MODEL | 0..3 | 0 | Model; 0=MODAL 1=STRNG 2=MEMB 3=SYMP |  |
| 107 | E2 | STRC | 0..127 | 64 | Structure; % |  |
| 108 | E3 | BRIT | 0..127 | 80 | Brightness; % | 74 |
| 109 | E4 | DAMP | 0..127 | 80 | Damping (127 rings on); % |  |
| 110 | E5 | POS | 0..127 | 20 | Strike or pluck position; % |  |
| 111 | E6 | ACC | 0..127 | 90 | Accent at full velocity; % |  |
| 112 | E7 | BOW | 0..127 | 0 | Sustained excitation; % |  |
| 113 | E8 | EXC | 0..127 | 0 | Exciter level in the output; % |  |

Presets: 0 BELL TREE, 1 MARIMBA, 2 PLUCK, 3 BOWED METAL, 4 KALIMBA, 5 HAND DRUM, 6 TOMS, 7 DRONE STRING, 8 HARP.

#### Engine 10: DRUM

Source: `firmware/src/eng_drum.c:330`. VOICE mode, GLIDE, ADSR, envelope destinations, LFO to pitch/filter/shape, TUNE and matrix PITCH/CUT/SHP have no effect (`:35-38`). Kits 1, 2 and 3 are aliases of 6, 5 and 8.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | KIT | 0..11 | 0 | Kit; 0=STD 1=66 2=10 3=77 4=80 5=10 6=66 7=55 8=77 9=DEEP 10=TIGHT 11=PERC |  |
| 107 | E2 | TUNE | 0..127 | 64 | Tuning; % |  |
| 108 | E3 | TONE | 0..127 | 64 | Tone; % | 74 |
| 109 | E4 | DECY | 0..127 | 64 | Decay; % |  |
| 110 | E5 | SNAP | 0..127 | 64 | Snap; % |  |
| 111 | E6 | ACC | 0..127 | 100 | Accent; % |  |
| 112 | E7 | KICK | 0..1 | 0 | Kick type; 0=PUNCH 1=ROUND |  |
| 113 | E8 | DRV | 0..127 | 0 | Drive; % |  |

Presets: 0 DRUM KIT, 1 DEEP KIT, 2 TIGHT KIT, 3 PERC KIT.

#### Engine 11: NOISE

Source: `firmware/engines/src/eng_noise.c:256`. With MODE=LFSR or META, E6 becomes LEN (register length) and E8 becomes CLK (semitones above the key) (`:45-53`).

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | MODE | 0..3 | 0 | Noise source; 0=ANLG 1=DUST 2=LFSR 3=META |  |
| 107 | E2 | COLR | 0..127 | 64 | Colour, white to brown; % |  |
| 108 | E3 | FREQ | 0..127 | 80 | Filter frequency; cutoff curve | 74 |
| 109 | E4 | RES | 0..127 | 30 | Filter resonance; % | 71 |
| 110 | E5 | TRK | 0..127 | 64 | Filter key tracking; % |  |
| 111 | E6 | DENS | 0..127 | 0 | Impulse density; % |  |
| 112 | E7 | DRFT | 0..127 | 0 | Random filter drift; % |  |
| 113 | E8 | CRSH | 0..127 | 0 | Crush; % |  |

Presets: 0 WIND, 1 RAIN, 2 ARCADE, 3 METAL.

#### Engine 12: FM6

Source: `firmware/src/eng_fm6.c:443`. Six-operator FM, 6 voices at most. E1..E7 are macros over the Track's patch (`:13-27`). ADSR and envelope destinations do nothing here.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | ALG | 0..32 | 0 | Algorithm, 0=the patch's own, 1..32 |  |
| 107 | E2 | FB | -7..7 | 0 | Feedback offset |  |
| 108 | E3 | MLVL | -64..63 | 0 | Modulator level (brightness); bipolar % | 74 |
| 109 | E4 | MRAT | -16..16 | 0 | Modulator ratio offset |  |
| 110 | E5 | MEG | -64..63 | 0 | Modulator envelope offset; bipolar % |  |
| 111 | E6 | VMOD | -7..7 | 0 | Velocity to modulators |  |
| 112 | E7 | DTUN | 0..127 | 0 | Detune; % |  |
| 113 | E8 | SLOT | 0..40 | 0 | Patch: 0..7=F1..F8, 8=OWN, 9..40=B1..B32 |  |

Presets: 0 TINE EP, 1 BELL, 2 FM BASS, 3 BRASS, 4 PAD, 5 MARIMBA, 6 ORGAN, 7 PLUCK.

#### Engine 13: SLICE

Source: `firmware/src/eng_slice.c:628`. Note 60 plays the START slice, 61 the next.

| Id | Slot | Label | Range | Default | Meaning and values | CC |
|---|---|---|---|---|---|---|
| 106 | E1 | SRC | 0..4 | 0 | Material; 0=BREAK 1=USR1 2=USR2 3=USR3 4=PIANO |  |
| 107 | E2 | DIV | 0..5 | 2 | How it is sliced; 0=4 1=8 2=16 3=32 4=AUTO 5=MAN |  |
| 108 | E3 | START | 0..31 | 0 | First slice |  |
| 109 | E4 | PTCH | -24..24 | 0 | Pitch (varispeed); semitones |  |
| 110 | E5 | MODE | 0..2 | 0 | Play mode; 0=ONE 1=GATE 2=LOOP |  |
| 111 | E6 | REV | 0..1 | 0 | Reverse; 0=OFF 1=ON |  |
| 112 | E7 | DCAY | 0..127 | 127 | Decay per slice, 127=none; time curve |  |
| 113 | E8 | TONE | 0..127 | 127 | Low-pass | 74 |

Presets: 0 CHOP, 1 STUTTER.

### 3.3 Globals

Shared by the four Tracks. Source: `core.h:86-107`, `params.c:198-235`.

| Id | Name | Label | Range | Default | Meaning and values |
|---|---|---|---|---|---|
| 0 | `G_BPM` | BPM | 40..240 | 120 | Tempo; BPM |
| 1 | `G_SWING` | SWG | 0..100 | 0 | Global swing; % |
| 2 | `G_CLOCK` | CLK | 0..2 | 0 | Clock source; a change stops the transport; 0=INT 1=USB 2=TRS |
| 3 | `G_TUNE` | TUNE | -50..50 | 0 | Master tune, cents |
| 4 | `G_DTIME` | TIME | 0..12 | 1 | Delay time; 0=1/4 1=1/8 2=1/16 3=1/32 4=8T 5=16T 6=1/2 7=1/1 8=2BAR 9=4BAR 10=1/8D 11=1/16D 12=1/4D |
| 5 | `G_DFDBK` | FDBK | 0..120 | 60 | Delay feedback; % |
| 6 | `G_DCOLOR` | COLR | 0..127 | 70 | Delay colour; % |
| 7 | `G_DMIX` | MIX | 0..127 | 90 | Delay level; % |
| 8 | `G_RSIZE` | SIZE | 0..127 | 90 | Reverb size; % |
| 9 | `G_RDAMP` | DAMP | 0..127 | 60 | Reverb damping; % |
| 10 | `G_CRATE` | CRT | 0..127 | 40 | Chorus rate; LFO Hz curve |
| 11 | `G_CDEPTH` | CDP | 0..127 | 60 | Chorus depth; % |
| 12 | `G_MIDI` | MIDI | 0..1 | 0 | Inert, never read; 0=USB 1=TRS |
| 13 | `G_SYNC` | SYNC | 0..0 | 0 | Inert; 0=-- |
| 14 | `G_ROUTE` | ROUT | 0..5 | 0 | MIDI IN routing (section 2.1); 0=CH1-4 1=SEL 2=CH5-8 3=CH9-12 4=CH13-16 5=TRACK |
| 15 | `G_INFO` | CPU | 0..0 | 0 | Inert |
| 16 | `G_SLOT` | SLOT | 1..4 | 1 | Project slot shown on the Device; 1=A .. 4=D |
| 17 | `G_NAME` | NAME | 0..0 | 0 | Inert; 0=-- |
| 18 | `G_LOAD` | LOAD | 0..1 | 0 | SET only stores the value, nothing loads; 0=-- 1=GO |
| 19 | `G_SAVE` | SAVE | 0..1 | 0 | SET only stores the value, nothing saves; 0=-- 1=GO |
| 20 | `G_ENGSEL` | ENG | 0..13 | 0 | SET changes the engine of the selected Track (section 5); engine index, section 3.2 |
| 21 | `G_ENGGO` | SET | 0..1 | 0 | Unused; 0=-- 1=GO |
| 22 | `G_CLRSEQ` | CLRSQ | 0..1 | 0 | SET only stores the value; 0=-- 1=GO |
| 23 | `G_INITSND` | INIT | 0..1 | 0 | SET only stores the value; 0=-- 1=GO |
| 24 | `G_RTYPE` | TYPE | 0..2 | 2 | Reverb model; 0=ROOM 1=SPRING 2=HALL |
| 25 | `G_DRLVL` | - | 0..0 | 0 | Inert |
| 26 | `G_DRREV` | - | 0..0 | 0 | Inert |

## 4. SysEx protocol

### 4.1 Framing

`F0 7D 46 4C <cmd> <args> F7` (`editor.c:11-21`). All bytes are 7 bit. A value ("v14") is two bytes, low 7 bits first, of `value + 8192` (`editor.c:40-58`).

`TRACK_PARAM` (`editor.c:844-861`):

- Read: `F0 7D 46 4C 1F <track> <id> F7`
- Write: `F0 7D 46 4C 1F <track> <id> <lo> <hi> F7`
- Reply to both: `F0 7D 46 4C 1F <track> <id> <lo> <hi> F7`, with the value now in force, after clamping.
- Tracks are 0..3. The selected Track does not change.

Example: ANALOG CUT (id 110) to 90 on Track 1 is `F0 7D 46 4C 1F 00 6E 5A 40 F7`.

An unknown command, a wrong argument length or an invalid track or id gets **no reply** (`editor.c:387-437`, `846`). Values out of range are clamped, not refused.

Useful commands that do not write flash:

| Cmd | Name | Arguments | Use |
|---|---|---|---|
| 1 | INFO | none | Version string, counts, engine names |
| 2 / 3 | GET / SET | scope, id [, v14] | Scope 0 selected Track, scope 1 globals |
| 5 | DESC | scope, id | Range, default, label, value names |
| 8 | PRESET | engine, preset | Sound load on the selected Track |
| 10 | NAMES | engine | Preset names |
| 22 | WATCH | 0, 1 or 3 | Push changes made on the Device |
| 25 | PING | none | Keeps WATCH alive |
| 27 | TRACK | [track] | Read or change the selected Track |
| 28 | TRACK_MIX | track [, level v14, mute] | Mixer |
| 29 | TRACK_DUMP | track | All Parameters of a Track |
| 31 | TRACK_PARAM | track, id [, v14] | One Parameter of any Track |

With WATCH on, the Device pushes CHANGED (23), RELOAD (24), STEP_CHANGED (26) and TRACK_CHANGED (32). For an unselected Track only level, pan and mute are pushed (`editor.c:136`). Pushes stop 3 s after the last request (`editor.c:213`). The Bridge's own writes are not pushed back.

### 4.2 Pacing

**1.8.5.** Received frames go into a 648-byte queue, each with 2 length bytes (`usb.c:711-735`). When there is no room the USB packet is refused and retried, "so frames sent back to back ... are none of them lost" (`usb.c:2242-2263`). A `TRACK_PARAM` write takes 10 bytes of queue, so roughly 60 fit (computed, not measured).

The hold-back applies to the whole MIDI endpoint. **If the SysEx queue is full, notes and CCs sent after it wait too.** The same happens when fewer than 24 of the 64 channel-message slots are free.

**1.8.0 to 1.8.4.** One frame is held. A frame that arrives before the previous one is released is dropped without a reply. These versions pin older BSP revisions (`5942e68` for 1.8.0 to 1.8.2, `9670b5d` for 1.8.3 and 1.8.4) that do not have the queue.

**Disagreement.** The protocol document ("Notes for the editor", lines 451-460) still says one request at a time, 10 to 50 ms each, measured with firmware 1.0. That is stale for 1.8.5.

Rules that follow:

1. Read the version with `INFO`. Waiting for each reply before the next request works everywhere. Sending ahead is only valid from 1.8.5.
2. Even on 1.8.5, limit the frames in flight, to keep notes from queuing behind SysEx.
3. Merge pending writes to the same Parameter and keep the latest value. Felucca's web editor does this (`web/editor.html`, `Link.request`), with a 300 ms timeout and one retry.
4. Keep the MIDI **input** port open and read it. If nobody reads the replies, the main loop can block for up to 200 ms on one (`usb.c:2337-2360`).
5. Do not put a channel message inside a SysEx: any status byte below F8 aborts the frame (`usb.c:2155-2160`, `2226-2231`). Realtime bytes are allowed.

### 4.3 How long a write takes

The main loop handles one frame per call. It makes one call per pass, then more while it waits for a 15 ms frame to end (`main.c:230`, `267-272`). Every `SET` and `TRACK_PARAM` write also forces a full redraw of the page on screen (`editor.c:514`, `855`). If a redraw takes 15 ms or more, only one frame is handled per pass. With the screen off nothing is drawn (`ui_draw.c`, `ui_draw`). The real rate has to be measured.

## 5. Changing engine and preset

| | Program Change | `PRESET` (8), or `SET` scope 1 id 20 |
|---|---|---|
| Can change engine | No | Yes |
| Track | The one its channel plays | The selected one |
| Selected Track changes | No | Must already be the target |
| Numbering | n-th preset shown, from 0 | Engine index, preset index |
| Source | `ui.c:1461-1501` | `editor.c:496-520`, `560-580` |

`TRACK_PARAM` cannot change the engine. To change it on another Track send `TRACK n`, `PRESET engine preset`, then `TRACK` with the old selection. This moves the Device's display and its keys for a moment, and resets the cursor (`ui.c:1749-1762`).

Program Change has two special cases. On DRUM it only sets the KIT, skipping the aliases, and does not cut notes. On FM6, 0..7 are the presets and 8..39 the voice bank slots B1..B32, if loaded. A number past the last is ignored.

**What a load resets** (`ui.c:1269-1277`, `1343-1410`). Everything in the sound goes to its default, then takes the preset's values: E1..E8, envelope, envelope to filter, voice mode and the four sends. This includes the LFO, the matrix, the insert and aftertouch routing.

**What a load keeps**: LVL, PAN, MUTE, arpeggiator and scale (17..28), pattern settings (29..32), slicer (45..48), CHRD, VOIC and QNTZ. Globals and the other Tracks are not touched.

**Sounding notes are cut.** Every load releases the notes of that Track (`ui.c:1359`, `seq.c:1429-1437`).

- Same engine: the notes go into release, with the new preset's release time.
- New engine: sounding voices fade out in 2.9 ms. Up to 4 notes that arrive during the fade are played after it (`voice.c:395-409`, `487-526`).
- Later note-offs for the released notes are harmless.

Program Change is noted in the audio interrupt but loaded by the main loop. **A note sent right after it may start on the old sound and then be cut.** If several arrive before the load, only the last counts.

A `PRESET` that changes engine runs two loads, the engine's first preset and then the one asked for.

## 6. Flash

### 6.1 Commands the Bridge must never send

| Cmd | Name | Writes |
|---|---|---|
| 9 | PROJECT, op 1 (save) | Project slot. Op 0 (load) writes nothing but replaces all the music |
| 11, 12, 13, 14 | SMP_BEGIN, SMP_WRITE, SMP_END, SMP_ERASE | User samples |
| 18, 19, 21 | UP_PUT, UP_STORE, UP_ERASE | User presets |
| 35 | UI_SET | Settings |
| 38 | FAV_SET | Settings |
| 67 | BACKUP_PUT | Projects, settings, user presets (item 0 restores to RAM only) |
| 69 | FM6_PUT, target 3 | User preset patch. Target 0 (a Track) is RAM only |
| 73 | MENU_SET | Settings, except ids 21, 22 and 26..29 |
| 74, 75, 76 | FM6B_BEGIN, FM6B_WRITE, FM6B_END | FM6 voice bank |
| 79 | LEARN_SET | Settings |
| 81 | PALETTE_SET, ops 1 and 2 | Settings. Ops 0 and 3 are RAM only |

Sources: `editor.c:581-765`, `editor_preferences.c:47-126`, `editor_backup.c:91-150`, `editor_fm6.c:50-101`, `editor_menu.c:46-112`, `editor_learn.c:30-47`, `editor_palette.c:34-60`.

Also never send the firmware-update messages: `F0 22 24 35 7D F7` (reboots into the boot loader), `F0 22 24 35 7F F7` (starts an update) and `00 59` frames (`usb.c:2149-2202`, `main.c:232-252`).

Avoid `BACKUP_LIST` (65): no flash write, but it stops the transport. The protocol document's own "Safety" note lists fewer commands than this table. An allowlist in the Bridge is safer than a blocklist.

### 6.2 The autosave writes flash without any command

`project.c:1310-1418`. With MENU > SYSTEM > RESTORE LAST ON, the default, the Device saves the current music to a flash area of its own when all of this is true:

- a Parameter, engine, preset, global or step has changed since the last save, whatever changed it, **CC and SysEx included**;
- nothing has changed for 10 s, the transport is stopped, no key is down and no voice is sounding;
- 60 s have passed since the previous autosave.

So a pattern that changes Parameters and then stops leads to one flash write. The four project slots, user presets and samples are not touched. Two effects matter:

- the next power-on restores the sound the Bridge left, not the one the user had;
- the erase stops the audio for about 40 ms, though only in silence.

The only way to prevent it is RESTORE LAST OFF. The user can set it by hand on the Device. `MENU_SET` id 15 value 1 does it too, but is itself one settings write.

This conflicts with a strict reading of the map's rule "never send a command that writes the Device's flash": no such command is sent, yet flash is written. It needs a decision.

## 7. Clock

- Global `G_CLOCK` (id 2): INT, USB or TRS. Incoming clock is ignored on INT. Changing the source stops the transport.
- On USB, Start **runs Felucca's own sequencer**, Continue resumes it, Stop stops it (`midi_clock.c:14-33`). If it is playing and no pulse arrives for 500 ms it stops (`seq.c:1469-1479`).
- Clock pulses alone, without Start, still set the tempo (`midi_clock.c:53-103`). 1.8.5 measures over 24 pulses and smooths the result, so it follows slowly. 1.8.0 to 1.8.4 use 6 pulses and no smoothing. The result is written to `G_BPM`, 40..240.
- That tempo drives the delay time, the LFO SYNC and the envelope sync.
- **With the USB clock and the transport stopped, the arpeggiator does not advance** (`seq.c:1469-1493`, `472-499`). With INT it runs freely at `G_BPM`.

An alternative that suits "Strudel is the only sequencer": leave the clock on INT and write `G_BPM` with `SET` scope 1 id 0. Delay, LFO and arpeggiator then follow the tempo. The limits are whole BPM and no phase alignment with Strudel.

## 8. Side effects

| Action | Automation | Undo | Screen |
|---|---|---|---|
| CC | Recorded only if the Track is selected, armed and **playing** | No copy | Normal refresh |
| `TRACK_PARAM`, `SET` | Same | No copy | Full redraw of the page |
| `PRESET`, engine change, Program Change | Not recorded | Replaces the single undo copy | Full redraw |
| Notes | Recorded into steps if the Track is armed and playing | No copy | May show "MIDI IN -> Tn", may wake the screen |

- Automation: `motion.c:219-241`. The set of Parameters it can record is `motion.c:34-45`. With the transport stopped nothing is recorded.
- Undo: `ui.c:856-1025`. The Device has one copy for all Tracks, so a Bridge preset change overwrites the user's. Program Change on DRUM, and to an FM6 bank voice, takes no copy.
- While one of Felucca's songs runs, writes to Parameters the song owns are refused; the reply carries the old value (`editor.c:850`).
- Disagreement: the protocol document's "Sound loads and undo" note says a load drops the Track's automation. The code keeps it for the common Parameters (`ui.c:1011-1025`).

### Open points that need the real Device

1. Which firmware version it runs (`INFO`).
2. Round-trip time of `TRACK_PARAM`, and the highest sustained write rate, waiting for replies and sending ahead.
3. How much the forced redraw costs, page by page and with the screen off.
4. Whether sending ahead works through Chrome's Web MIDI and the operating system without loss on 1.8.5.
5. Note and CC latency and jitter while the SysEx queue is busy.
6. How long to wait after a Program Change or `PRESET` before sending a note.
7. Whether fast CC or `TRACK_PARAM` changes are audible as steps, and on which Parameters.
8. How well the tempo follows clock pulses without Start.

## Method

The Parameter tables were extracted from the source with a script, then checked by hand against `core.h`, `params.c` and the engine files. Meanings were written by hand from the source comments. The firmware was not built or run.
