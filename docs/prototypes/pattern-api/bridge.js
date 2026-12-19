// PROTOTYPE, throwaway. Question: can the FM-1 be played with Strudel's own vocabulary, and what is left over?
// NRPN only, so it needs the Felucca fork (v1.8.5-fast). Never sends a command that writes flash.
import { common, engines } from './data.js';

// ---------- pure part: Strudel value -> Device value ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const exp = (v, lo, span) => (127 * Math.log(Math.max(v, lo) / lo)) / Math.log(span); // inverse of Felucca's curves
const toTime = (s) => exp(s * 1000, 1, 10000); // 1 ms .. 10 s
const toCut = (hz) => exp(hz, 30, 16000 / 30); // 30 Hz .. 16 kHz
const toLfo = (hz) => exp(hz, 0.05, 800); // 0.05 .. 40 Hz
const unit = (v) => v * 127;

const WAVES = { sawtooth: 'SAW', saw: 'SAW', square: 'SQR', sqr: 'SQR', triangle: 'TRI', tri: 'TRI', sine: 'SIN', sin: 'SIN', pulse: 'PWM' };
const DRUMS = { bd: 36, sd: 38, cp: 39, hh: 42, oh: 46, lt: 43, mt: 45, ht: 48, rim: 37, cb: 56 }; // General MIDI notes
const CUTOFF = { analog: 'cut', phase: 'dcw', lofi: 'tone', sample: 'cut', trio: 'cut', grain: 'tone', phys: 'brit', drum: 'tone', noise: 'freq', slice: 'tone' };
const RESONANCE = { analog: 'res', voice: 'q', trio: 'res', noise: 'res' };
const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');

export function soundOf(s, n) {
  if (s === undefined) return {};
  s = String(s).toLowerCase();
  if (DRUMS[s]) return { engine: 'drum', drumNote: DRUMS[s] };
  if (WAVES[s]) return { engine: 'analog', preset: 0, wave: WAVES[s] };
  if (s === 'supersaw') return { engine: 'trio', preset: 0, wave: 'SAW3' };
  if (s === 'piano') return { engine: 'sample', preset: 0 };
  if (!engines[s]) return { error: `sound "${s}" is not on the FM-1` };
  let preset;
  if (n !== undefined) {
    const list = engines[s].presets;
    preset = isNaN(n) ? list.findIndex((p) => norm(p).includes(norm(n))) : ((Math.round(n) % list.length) + list.length) % list.length;
    if (preset < 0) return { error: `${s} has no preset "${n}" (${list.map(norm).join(' ')})` };
  }
  return { engine: s, preset };
}

// returns { key: value } in Device units, plus the names that do not exist on this engine
export function paramsOf(v, engine) {
  const out = {}, missing = [];
  const E = engines[engine]?.params ?? {};
  const put = (name, key, val) => (key && (E[key] || common[key]) ? (out[key] = val) : missing.push(name));
  const has = (k) => v[k] !== undefined;
  if (has('attack')) put('attack', 'atk', toTime(v.attack));
  if (has('decay')) put('decay', 'dec', toTime(v.decay));
  if (has('sustain')) put('sustain', 'sus', unit(v.sustain));
  if (has('release')) put('release', 'rel', toTime(v.release));
  const filt = has('cutoff') ? 'cutoff' : has('hcutoff') ? 'hcutoff' : has('bandf') ? 'bandf' : undefined;
  if (filt) {
    put(filt, CUTOFF[engine], toCut(v[filt]));
    const kind = { cutoff: 'LP', hcutoff: 'HP', bandf: 'BP' }[filt];
    if (engine === 'analog') out.ftype = kind;
    else if (engine === 'trio') out.mode = kind;
    else if (kind !== 'LP') missing.push(filt);
  }
  for (const q of ['resonance', 'hresonance', 'bandq']) if (has(q)) put(q, RESONANCE[engine], (v[q] / 50) * 127);
  if (has('lpenv')) put('lpenv', 'envflt', v.lpenv * 14); // octaves; CUT has 14 steps per octave (approximate)
  if (has('pan')) put('pan', 'pan', v.pan * 127 - 64);
  if (has('room')) put('room', 'rev', unit(v.room));
  if (has('delay')) put('delay', 'dly', unit(v.delay));
  if (has('chorus')) put('chorus', 'cho', unit(v.chorus));
  if (has('shape')) put('shape', 'dst', unit(v.shape));
  if (has('distort')) put('distort', 'dst', unit(v.distort / (1 + v.distort)));
  if (has('drive')) put('drive', 'drv', unit(v.drive));
  if (has('noise')) put('noise', 'nois', unit(v.noise));
  if (has('detune')) put('detune', 'dtn', v.detune * 100);
  if (has('pw')) put('pw', engine === 'lofi' ? 'duty' : 'pw', unit(v.pw));
  if (has('crush')) { out.insrt = 'CRUSH'; out.insa = (clamp(v.crush, 1, 16) - 1) * 8 + 4; }
  if (has('vib')) { put('vib', 'lforate', toLfo(v.vib)); out.lfopit = (v.vibmod ?? 0.5) * 8; }
  if (has('vowel')) put('vowel', 'vowl', ('aeiou'.indexOf(String(v.vowel)[0]) / 4) * 127);
  for (const k in v) { // what Strudel has no word for: Felucca's own label and raw value
    if (k.startsWith('f_')) put(k, k.slice(2), v[k]);
    if (k.startsWith('fp:')) put(k.slice(3), k.slice(3), v[k]);
  }
  return { params: out, missing };
}
export function encode(key, val, engine) { // -> [id, steps above the minimum]
  const d = engines[engine]?.params[key] ?? common[key];
  if (typeof val === 'string' && isNaN(val)) { const i = d.names?.findIndex((n) => norm(n) === norm(val)) ?? -1; if (i < 0) return null; return [d.id, i]; }
  return [d.id, clamp(Math.round(+val), d.min, d.max) - d.min];
}

// ---------- the Device ----------
const G = globalThis, log = (m) => G.logger(`[fm-1] ${m}`);
const st = (G.__fm1proto ??= { req: (...a) => req(...a), tracks: [0, 1, 2, 3].map(() => ({ known: {}, touched: new Set() })), warned: new Set(), q: Promise.resolve(), trace: true });
const warn = (m) => { if (!st.warned.has(m)) { st.warned.add(m); log(m); } };
const names = Object.fromEntries(Object.entries(engines).map(([k, e]) => [e.index, k]));
const req = (...a) => (st.q = st.q.then(() => new Promise((res) => {
  const t = setTimeout(() => done(null), 1000);
  const done = (d) => { clearTimeout(t); st.in.removeEventListener('midimessage', on); res(d); };
  const on = ({ data: d }) => { if (d[0] === 0xf0 && d[1] === 0x7d && d[4] === a[0]) done([...d.slice(5, -1)]); };
  st.in.addEventListener('midimessage', on);
  st.out.send([0xf0, 0x7d, 0x46, 0x4c, ...a, 0xf7]);
})));
async function dump(t) { // the sound as loaded: what an omitted control goes back to
  const d = await req(29, t); if (!d) return;
  const T = st.tracks[t]; T.engine = names[d[1]]; T.preset = d[2]; T.base = [];
  for (let i = 3; i + 1 < d.length; i += 2) T.base.push((d[i] | (d[i + 1] << 7)) - 8192);
}
const connect = () => (st.ready ??= (async () => {
  const a = await navigator.requestMIDIAccess({ sysex: true });
  const f = (m) => [...m.values()].find((p) => /felucca/i.test(p.name));
  st.in = f(a.inputs); st.out = f(a.outputs);
  if (!st.out) { st.ready = undefined; return log('no FM-1 found'); }
  await st.in.open();
  const info = await req(1);
  const fast = info?.some((b, i) => b === 0x5a && info[i + 1] === 1 && info[i + 2] & 2);
  for (let t = 0; t < 4; t++) await dump(t);
  log(`connected${fast ? '' : ', but this firmware has no NRPN: Parameters will not move'}. Tracks: ${st.tracks.map((t) => t.engine).join(', ')}`);
  st.on = true;
})().catch((e) => { st.ready = undefined; log(e.message); }));
async function load(t, engine, preset) {
  const old = (await req(27))?.[0] ?? 0;
  if (old !== t) await req(27, t);
  await req(8, engines[engine].index, preset);
  if (old !== t) await req(27, old);
  await dump(t);
}

// ---------- the output, used like .midi() ----------
const toMidi = (n) => (typeof n === 'number' ? n : G.noteToMidi(n));
G.Pattern.prototype.felucca = function (track, { sticky = false } = {}) {
  connect();
  G.ensureMinimalOutput?.();
  st.warned.clear();
  st.tracks.forEach((t) => (t.known = {}));
  return this.onSchedule((hap, time, cps) => {
    try {
      if (!st.on) return;
      const at = G.getClockBridge().getPerformanceTime(time); if (!at) return;
      const v = typeof hap.value === 'object' ? hap.value : { note: hap.value };
      const snd = soundOf(v.s, v.n); if (snd.error) return warn(snd.error);
      const t = clamp((track ?? v.midichan ?? (snd.drumNote ? 4 : 1)) - 1, 0, 3), T = st.tracks[t], ch = t;
      if (snd.engine && (snd.engine !== T.engine || (snd.preset !== undefined && snd.preset !== T.preset))) {
        T.engine = snd.engine; T.preset = snd.preset ?? 0; T.known = {}; T.touched.clear();
        T.loading = load(t, T.engine, T.preset).finally(() => (T.loading = undefined)); log(`Track ${t + 1}: ${T.engine} ${engines[T.engine].presets[T.preset]}`);
      }
      const { params, missing } = paramsOf(v, T.engine);
      missing.forEach((m) => warn(`${m} does nothing on ${T.engine}`));
      if (snd.wave) params.wave = snd.wave;
      const note = snd.drumNote ?? (v.note !== undefined ? toMidi(v.note) : undefined), want = new Map();
      if (note !== undefined && !sticky && T.base) for (const id of T.touched) want.set(id, T.base[id] - minOf(id, T.engine));
      for (const k in params) {
        const e = encode(k, params[k], T.engine); if (!e) { warn(`${k} has no value "${params[k]}"`); continue; }
        want.set(e[0], e[1]); if (note !== undefined) T.touched.add(e[0]);
      }
      const sent = [], bytes = [];
      for (const [id, x] of want) if (T.known[id] !== x) {
        T.known[id] = x; sent.push(`${id}=${x + minOf(id, T.engine)}`);
        bytes.push(0xb0 | ch, 99, 0, 0xb0 | ch, 98, id, 0xb0 | ch, 6, x);
      }
      // a load resets the sound, so Parameters wait for it; the note does not
      if (bytes.length) T.loading ? T.loading.then(() => st.out.send(bytes, at)) : st.out.send(bytes, at);
      if (note !== undefined) {
        const vel = clamp(Math.round((v.gain ?? 1) * (v.velocity ?? 0.9) * 127), 1, 127), ms = (hap.duration.valueOf() / cps) * 1000;
        st.out.send([0x90 | ch, note, vel], at);
        st.out.send([0x80 | ch, note, 0], at + ms - Math.min(1, ms / 2));
      }
      if (st.trace && sent.length) console.log(`[fm-1] T${t + 1} note ${note ?? '-'} ${sent.join(' ')}`);
    } catch (e) { warn(e.message); }
  });
};
const minOf = (id, engine) => (st.mins ??= {})[`${engine}${id}`] ??= [...Object.values(common), ...Object.values(engines[engine].params)].find((d) => d.id === id).min;

// two ways to reach what Strudel has no word for; only one should survive
for (const k of new Set([...Object.keys(common), ...Object.values(engines).flatMap((e) => Object.keys(e.params))])) G.registerControl('f_' + k);
G.Pattern.prototype.fp = function (key, val) { return this.set(G.reify(val).withValue((x) => ({ ['fp:' + key]: x }))); };
