# fm-strudel

Playing and sound-shaping an M-VAVE FM-1 synthesizer from patterns written on strudel.cc.

## Language

**Device**:
A physical M-VAVE FM-1 running the Felucca firmware.
_Avoid_: Synth, board, Felucca (that is the firmware alone)

**Track**:
One of the Device's four sound parts, each with its own engine, preset and Parameters. Never a Strudel pattern.
_Avoid_: Part, voice, channel

**Parameter**:
A single sound-shaping value belonging to one Track.
_Avoid_: Knob, control (in Strudel, a control is a named value in a pattern)

**Bridge**:
The library this project produces, which connects Strudel patterns to the Device.
_Avoid_: Plugin, driver, adapter
