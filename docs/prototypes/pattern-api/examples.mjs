// PROTOTYPE. Each example is a complete strudel.cc pattern.
export const examples = (url) => Object.entries({
  '1 A standard pattern, unchanged except for the output':
`note("c2 eb2 g2 bb2").s("sawtooth").lpf("400 2000").lpq(20)
  .attack(.005).decay(.2).sustain(.3).release(.2)
  .room(.3).felucca()`,
  '2 Drums by their standard names (Track 4)':
`s("bd hh sd hh, ~ ~ ~ oh").gain(.8).felucca()`,
  '3 Engine as sound, preset as n':
`note("c3 e3 g3 b3").s("<trio:arplead fm6:tine wheel:gospel>").felucca()`,
  '4 Tracks: argument of the output, or midichan':
`stack(
  note("<c2 ab1>").s("trio:0").lpf(600).felucca(1),
  note("g4 c5 eb5 g5").s("fm6:1").room(.5).midichan(2).felucca(),
  s("bd*4, ~ cp").felucca()
)`,
  '5 Leftovers, style A: prefixed controls':
`note("c3 e3 g3 b3").s("phase:0").f_dcw("20 60 90 120").f_fold("<0 60>").felucca()`,
  '6 Leftovers, style B: one method taking the label':
`note("c3 e3 g3 b3").s("phase:0").fp('dcw', "20 60 90 120").fp('fold', "<0 60>").felucca()`,
  '7 Control present in one cycle, absent in the next: back to the preset':
`note("c3 e3 g3 b3").s("analog:0").when("<1 0>", x => x.lpf(300)).felucca()`,
  '8 Modulation between notes: a second pattern without notes':
`stack(
  note("<c2 g1>").s("trio:0").felucca(1),
  lpf(sine.range(200, 4000)).segment(32).felucca(1)
)`,
}).map(([k, v]) => [k, `// FM-1 prototype ${k}\nawait import('${url}')\n\n${v}\n`]);
