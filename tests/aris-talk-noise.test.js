const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const talk = require('../assets/js/aris-talk');

const SR = 48000;
const N = 2048;

function formant(freq) {
  function gauss(f, c, w) {
    const x = (f - c) / w;
    return Math.exp(-x * x);
  }
  return 0.55 * gauss(freq, 500, 200) + gauss(freq, 1500, 320) + 0.4 * gauss(freq, 2500, 340);
}

function addSine(out, freq, amp, phase) {
  const w = (2 * Math.PI * freq) / SR;
  let i;
  for (i = 0; i < out.length; i += 1) out[i] += amp * Math.sin(w * i + (phase || 0));
}

function scaleToRms(samples, rms) {
  let sum = 0;
  let i;
  for (i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  const gain = rms / (Math.sqrt(sum / samples.length) || 1);
  const out = new Float32Array(samples.length);
  for (i = 0; i < samples.length; i += 1) out[i] = samples[i] * gain;
  return out;
}

function mix(parts) {
  const out = new Float32Array(parts[0].length);
  let p;
  let i;
  for (p = 0; p < parts.length; p += 1) {
    for (i = 0; i < out.length; i += 1) out[i] += parts[p][i];
  }
  return out;
}

function mulberry32(seed) {
  let a = seed;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(seed) {
  const out = new Float32Array(N);
  const rnd = mulberry32(seed);
  let i;
  for (i = 0; i < N; i += 1) out[i] = rnd() * 2 - 1;
  return out;
}

function voice(f0) {
  const out = new Float32Array(N);
  let h;
  for (h = 1; h <= 30; h += 1) {
    const f = f0 * h;
    if (f < 80 || f > 3800) continue;
    addSine(out, f, formant(f), 0.13 * h);
  }
  return out;
}

function music() {
  const out = new Float32Array(N);
  const notes = [[49, 1.5], [73, 1.2], [98, 0.9], [147, 0.5], [196, 0.3], [294, 0.18], [392, 0.1], [784, 0.05]];
  let i;
  for (i = 0; i < notes.length; i += 1) addSine(out, notes[i][0], notes[i][1], i);
  return out;
}

function chatter() {
  const out = new Float32Array(N);
  const rnd = mulberry32(99);
  let f;
  for (f = 220; f <= 4000; f += 37) addSine(out, f, 0.7 + rnd() * 0.6, rnd() * 6.28);
  return out;
}

function twoTalkers() {
  const out = new Float32Array(N);
  const pitches = [188, 231];
  let idx;
  for (idx = 0; idx < pitches.length; idx += 1) {
    let h;
    for (h = 1; h <= 14; h += 1) {
      const f = pitches[idx] * h;
      if (f > 3400) break;
      addSine(out, f, formant(f) * 0.5, idx * 1.3 + h);
    }
  }
  const rnd = mulberry32(21);
  let f;
  for (f = 180; f <= 4200; f += 90) addSine(out, f, 0.22, rnd() * 6);
  return out;
}

function cough() {
  const out = new Float32Array(N);
  const rnd = mulberry32(3);
  let f;
  for (f = 180; f <= 2600; f += 55) addSine(out, f, 0.4 + rnd(), rnd() * 4);
  return out;
}

function beat() {
  const out = new Float32Array(N);
  const rnd = mulberry32(4);
  let i;
  addSine(out, 60, 1.6, 0);
  addSine(out, 120, 0.9, 0.4);
  addSine(out, 180, 0.4, 0.8);
  for (i = 0; i < 280; i += 1) out[i] += (rnd() * 2 - 1) * 1.4;
  return out;
}

function fricative() {
  const out = new Float32Array(N);
  const rnd = mulberry32(42);
  let f;
  for (f = 1600; f <= 6000; f += 35) addSine(out, f, 0.5 + rnd(), rnd() * 6);
  return out;
}

function smear(samples, delay, gain) {
  const out = new Float32Array(samples.length);
  let i;
  for (i = 0; i < samples.length; i += 1) {
    out[i] = samples[i] + (i >= delay ? samples[i - delay] * gain : 0);
  }
  return out;
}

function tone(freq) {
  const out = new Float32Array(N);
  addSine(out, freq, 1, 0);
  return out;
}

function chord() {
  const out = new Float32Array(N);
  addSine(out, 440, 1, 0);
  addSine(out, 554, 0.8, 0.4);
  addSine(out, 659, 0.7, 0.8);
  return out;
}

function fftPower(samples) {
  const n = samples.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let i;
  for (i = 0; i < n; i += 1) re[i] = samples[i];
  for (i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  let size;
  for (size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = (-2 * Math.PI) / size;
    let base;
    for (base = 0; base < n; base += size) {
      let k;
      for (k = 0; k < half; k += 1) {
        const ang = step * k;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        const jr = re[base + k + half];
        const ji = im[base + k + half];
        const tr = wr * jr - wi * ji;
        const ti = wr * ji + wi * jr;
        re[base + k + half] = re[base + k] - tr;
        im[base + k + half] = im[base + k] - ti;
        re[base + k] += tr;
        im[base + k] += ti;
      }
    }
  }
  const bins = n / 2;
  const power = new Array(bins);
  for (i = 0; i < bins; i += 1) power[i] = re[i] * re[i] + im[i] * im[i];
  return power;
}

function describe(samples) {
  return talk.describeVoice({
    timeDomain: samples,
    spectrum: fftPower(samples),
    sampleRate: SR,
    fftSize: samples.length,
  });
}

function detail(described) {
  return JSON.stringify({
    ratio: Number(described.speechRatio.toFixed(3)),
    flat: Number(described.flatness.toFixed(3)),
    harm: Number(described.harmonicity.toFixed(3)),
    zcr: Math.round(described.zcrHz),
    bass: Number(described.bassRatio.toFixed(3)),
  });
}

function expectVoice(name, samples, yes) {
  const described = describe(samples);
  assert.equal(described.voice, yes, name + ' ' + detail(described));
  return described;
}

function calibrate(level, ms) {
  const floor = talk.createNoiseFloor();
  let elapsed = 0;
  const step = 50;
  while (elapsed < ms) {
    floor.push(level, step, true, false);
    elapsed += step;
  }
  return floor;
}

function play(watch, frames) {
  let t = 200;
  let armed = null;
  let confirmed = null;
  let i;
  for (i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    const event = watch.push({
      rms: frame.rms,
      dt: frame.dt,
      now: t,
      voice: frame.voice,
      ceiling: frame.ceiling,
    });
    if (armed == null && (event === 'arm' || event === 'candidate')) armed = t - 200;
    if (confirmed == null && event === 'candidate') {
      confirmed = t - 200;
      break;
    }
    t += frame.dt;
  }
  return { armed: armed, confirmed: confirmed, baseline: watch.baseline(), limit: watch.limit() };
}

function fillVoice(rms, count, voice, ceiling) {
  const frames = [];
  let i;
  for (i = 0; i < count; i += 1) frames.push({ rms: rms, dt: 20, voice: voice, ceiling: ceiling });
  return frames;
}

test('a bin-centered tone lands in that FFT bin', () => {
  const bin = 10;
  const freq = (bin * SR) / N;
  const power = fftPower(scaleToRms(tone(freq), 0.1));
  let peak = 0;
  let at = 0;
  let i;
  for (i = 1; i < power.length; i += 1) {
    if (power[i] > peak) {
      peak = power[i];
      at = i;
    }
  }
  assert.equal(at, bin);
});

test('near voice is voice, and music, chatter, a tone, a cough, and a beat are not', () => {
  expectVoice('vowel', scaleToRms(voice(132), 0.12), true);
  expectVoice('vowel room', mix([scaleToRms(voice(132), 0.12), scaleToRms(noise(5), 0.015)]), true);
  expectVoice('vowel reverb', scaleToRms(smear(voice(140), 180, 0.45), 0.12), true);
  expectVoice('vowel over chatter', mix([scaleToRms(voice(128), 0.16), scaleToRms(chatter(), 0.045)]), true);
  expectVoice('vowel over music', mix([scaleToRms(voice(150), 0.16), scaleToRms(music(), 0.05)]), true);
  expectVoice('soft vowel', scaleToRms(voice(190), 0.055), true);
  expectVoice('higher voice', scaleToRms(voice(210), 0.1), true);

  expectVoice('music', scaleToRms(music(), 0.09), false);
  expectVoice('music plus room', mix([scaleToRms(music(), 0.08), scaleToRms(noise(8), 0.012)]), false);
  expectVoice('chatter', scaleToRms(chatter(), 0.04), false);
  expectVoice('distant talkers', scaleToRms(twoTalkers(), 0.04), false);
  expectVoice('tv', mix([scaleToRms(twoTalkers(), 0.03), scaleToRms(music(), 0.025)]), false);
  expectVoice('cough', scaleToRms(cough(), 0.12), false);
  expectVoice('beat', scaleToRms(beat(), 0.16), false);
  expectVoice('fricative', scaleToRms(fricative(), 0.07), false);
  expectVoice('whistle', scaleToRms(tone(1000), 0.1), false);
  expectVoice('chord', scaleToRms(chord(), 0.1), false);
  expectVoice('room tone', scaleToRms(noise(11), 0.008), false);
});

test('analyser bytes and float decibels keep the same voice decision', () => {
  function asBytes(power) {
    let max = 0;
    let i;
    for (i = 0; i < power.length; i += 1) if (power[i] > max) max = power[i];
    const bytes = new Uint8Array(power.length);
    const minDb = -100;
    const maxDb = -30;
    const peakDb = -30;
    for (i = 0; i < power.length; i += 1) {
      const db = 10 * Math.log10((power[i] / max) * Math.pow(10, peakDb / 10) + 1e-12);
      const clamped = Math.max(minDb, Math.min(maxDb, db));
      bytes[i] = Math.round(((clamped - minDb) / (maxDb - minDb)) * 255);
    }
    return bytes;
  }
  function asDb(power) {
    const out = new Float32Array(power.length);
    let i;
    for (i = 0; i < power.length; i += 1) out[i] = 10 * Math.log10(power[i] + 1e-12);
    return out;
  }
  function timeBytes(samples) {
    const out = new Uint8Array(samples.length);
    let i;
    for (i = 0; i < samples.length; i += 1) {
      const v = Math.max(-1, Math.min(1, samples[i]));
      out[i] = Math.max(0, Math.min(255, Math.round(v * 128 + 128)));
    }
    return out;
  }
  const scenes = [
    ['vowel', scaleToRms(voice(132), 0.12), true],
    ['music', scaleToRms(music(), 0.09), false],
    ['chatter', scaleToRms(chatter(), 0.04), false],
    ['beat', scaleToRms(beat(), 0.16), false],
  ];
  let s;
  for (s = 0; s < scenes.length; s += 1) {
    const name = scenes[s][0];
    const pcm = scenes[s][1];
    const yes = scenes[s][2];
    const power = fftPower(pcm);
    const fromDb = talk.describeVoice({
      timeDomain: pcm,
      spectrum: asDb(power),
      sampleRate: SR,
      fftSize: N,
    });
    const fromBytes = talk.describeVoice({
      timeDomain: timeBytes(pcm),
      spectrum: asBytes(power),
      sampleRate: SR,
      fftSize: N,
      minDecibels: -100,
      maxDecibels: -30,
    });
    assert.equal(fromDb.voice, yes, name + ' db ' + detail(fromDb));
    assert.equal(fromBytes.voice, yes, name + ' bytes ' + detail(fromBytes));
  }
});

test('the noise floor is the room, and speech has to clear a margin above it', () => {
  const early = talk.createNoiseFloor();
  let i;
  for (i = 0; i < 20; i += 1) early.push(0.05, 50, true, false);
  assert.equal(early.ready(), false);
  assert.equal(early.speechThreshold(), 0.045);

  const quiet = calibrate(0.01, 1600);
  assert.equal(quiet.ready(), true);
  assert.ok(Math.abs(quiet.floor() - 0.01) < 0.002, 'quiet floor ' + quiet.floor());
  assert.equal(quiet.speechThreshold(), 0.045);
  assert.ok(Math.abs(quiet.bargeThreshold(0.035) - 0.035) < 0.001);

  const noisy = calibrate(0.05, 1600);
  assert.ok(Math.abs(noisy.floor() - 0.05) < 0.002, 'noisy floor ' + noisy.floor());
  assert.ok(Math.abs(noisy.speechThreshold() - 0.125) < 0.005, 'speech line ' + noisy.speechThreshold());
  assert.ok(noisy.bargeThreshold(0.042) > 0.13, 'barge line ' + noisy.bargeThreshold(0.042));

  const talked = talk.createNoiseFloor();
  for (i = 0; i < 40; i += 1) talked.push(0.2, 50, true, true);
  assert.equal(talked.ready(), true);
  assert.equal(talked.speechThreshold(), 0.045);

  const room = calibrate(0.02, 1600);
  const settled = room.floor();
  room.push(0.2, 5000, false, false);
  assert.ok(Math.abs(room.floor() - settled) < 0.001, 'ARIS speaking moved the floor to ' + room.floor());
  room.push(0.2, 5000, true, true);
  assert.ok(Math.abs(room.floor() - settled) < 0.001, 'member speech moved the floor to ' + room.floor());
  room.push(0.01, 1000, true, false);
  assert.ok(room.floor() < settled && room.floor() > 0.017, 'floor jumped to ' + room.floor());
  room.push(0.01, 20000, true, false);
  assert.ok(room.floor() < 0.013, 'floor did not settle, saw ' + room.floor());
});

test('quiet and noisy rooms: near voice counts, music and chatter do not', () => {
  const scenes = [
    ['near voice', scaleToRms(voice(132), 0.16), true],
    ['soft voice', scaleToRms(voice(190), 0.06), true],
    ['voice over music', mix([scaleToRms(voice(150), 0.2), scaleToRms(music(), 0.05)]), true],
    ['voice over chatter', mix([scaleToRms(voice(128), 0.18), scaleToRms(chatter(), 0.04)]), true],
    ['music', scaleToRms(music(), 0.1), false],
    ['chatter', scaleToRms(chatter(), 0.06), false],
    ['distant talkers', scaleToRms(twoTalkers(), 0.08), false],
    ['tv', mix([scaleToRms(twoTalkers(), 0.04), scaleToRms(music(), 0.03)]), false],
    ['cough', scaleToRms(cough(), 0.14), false],
    ['beat', scaleToRms(beat(), 0.18), false],
  ];

  function accept(roomFloor, samples) {
    const described = describe(samples);
    let sum = 0;
    let i;
    for (i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / samples.length);
    const line = roomFloor.speechThreshold();
    return described.voice && rms >= line;
  }

  const quiet = calibrate(0.008, 1600);
  const noisy = calibrate(0.05, 1600);
  assert.ok(noisy.speechThreshold() > quiet.speechThreshold());

  let s;
  for (s = 0; s < scenes.length; s += 1) {
    const name = scenes[s][0];
    const samples = scenes[s][1];
    const near = scenes[s][2];
    assert.equal(accept(quiet, samples), near, 'quiet ' + name);
    if (name === 'soft voice') {
      assert.equal(accept(noisy, samples), false, 'soft voice should lose to a noisy room');
    } else {
      assert.equal(accept(noisy, samples), near, 'noisy ' + name);
    }
  }
});

test('desktop barge-in needs a near voice that outlasts the hold', () => {
  const desk = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  desk.noteSentence(0);
  const musicPlay = play(desk, fillVoice(0.2, 40, false));
  assert.equal(musicPlay.confirmed, null);
  assert.equal(musicPlay.armed, null);
  assert.ok(desk.baseline() < 0.04, 'music climbed the baseline to ' + desk.baseline());

  const cough = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  cough.noteSentence(0);
  const coughPlay = play(cough, fillVoice(0.18, 5, true).concat(fillVoice(0.02, 20, false)));
  assert.equal(coughPlay.confirmed, null, 'a short burst confirmed at ' + coughPlay.confirmed);

  const voiced = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  voiced.noteSentence(0);
  const held = play(voiced, fillVoice(0.16, 20, true));
  assert.ok(held.armed != null && held.armed <= 120, 'arm ' + held.armed);
  assert.ok(held.confirmed != null && held.confirmed <= 500, 'confirm ' + held.confirmed);

  const room = calibrate(0.05, 1600);
  const ceiling = room.bargeThreshold(0.035);
  const chatterish = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  chatterish.noteSentence(0);
  const under = play(chatterish, fillVoice(0.08, 30, true, ceiling));
  assert.equal(under.confirmed, null, 'voice under the room line confirmed');

  const over = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  over.noteSentence(0);
  const louder = play(over, fillVoice(0.2, 20, true, ceiling));
  assert.ok(louder.confirmed != null && louder.confirmed <= 500, 'near voice missed, ceiling ' + ceiling);

  const ios = talk.createBargeWatch({ platform: 'ios', baseline: 0.04 });
  ios.noteSentence(0);
  assert.equal(ios.push({ rms: 0.4, dt: 50, now: 100, voice: false, ceiling: 5 }), 'grace');
  assert.equal(ios.push({ rms: 0.4, dt: 200, now: 400, voice: false, ceiling: 5 }), 'arm');
  assert.equal(ios.push({ rms: 0.4, dt: 300, now: 700, voice: false, ceiling: 5 }), 'candidate');
});

test('a consonant between vowels still counts, and one blip does not finish the hold', () => {
  const gate = talk.createVoiceGate();
  assert.equal(gate.push({ voice: true }, 40), true);
  assert.equal(gate.push({ voice: false }, 40), true);
  assert.equal(gate.push({ voice: false }, 100), true);
  assert.equal(gate.push({ voice: false }, 40), false);
  gate.reset();
  assert.equal(gate.push({ voice: false }, 40), false);

  const watch = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  const bridge = talk.createVoiceGate();
  watch.noteSentence(0);
  let t = 200;
  let confirmed = false;
  let n;
  for (n = 0; n < 20; n += 1) {
    const raw = n % 6 !== 4;
    const voice = bridge.push({ voice: raw }, 20);
    const event = watch.push({ rms: voice ? 0.16 : 0.02, dt: 20, now: t, voice: voice });
    if (event === 'candidate') confirmed = true;
    t += 20;
  }
  assert.equal(confirmed, true);

  const blipWatch = talk.createBargeWatch({ platform: 'desktop', baseline: 0.02 });
  const blipGate = talk.createVoiceGate();
  blipWatch.noteSentence(0);
  t = 200;
  confirmed = false;
  const blip = [{ raw: true, dt: 40, rms: 0.18 }];
  let extra;
  for (extra = 0; extra < 15; extra += 1) blip.push({ raw: false, dt: 20, rms: 0.03 });
  let b;
  for (b = 0; b < blip.length; b += 1) {
    const voice = blipGate.push({ voice: blip[b].raw }, blip[b].dt);
    const event = blipWatch.push({ rms: blip[b].rms, dt: blip[b].dt, now: t, voice: voice });
    if (event === 'candidate') confirmed = true;
    t += blip[b].dt;
  }
  assert.equal(confirmed, false);
});

test('listening ignores loud music, and a near voice in a noisy room still starts', () => {
  const musicVad = talk.createVad({ speechFrames: 4, silenceMs: 200, minUtteranceMs: 50 });
  let i;
  for (i = 0; i < 8; i += 1) {
    assert.equal(musicVad.push(0.2, 40, 'listening', { voice: false, threshold: 0.045 }), 'silence');
  }

  const noisy = talk.createVad({ speechFrames: 4, silenceMs: 200, minUtteranceMs: 50 });
  for (i = 0; i < 6; i += 1) {
    assert.equal(noisy.push(0.08, 40, 'listening', { voice: true, threshold: 0.125 }), 'silence');
  }
  assert.equal(noisy.push(0.2, 40, 'listening', { voice: true, threshold: 0.125 }), 'noise');
  assert.equal(noisy.push(0.2, 40, 'listening', { voice: true, threshold: 0.125 }), 'noise');
  assert.equal(noisy.push(0.2, 40, 'listening', { voice: true, threshold: 0.125 }), 'noise');
  assert.equal(noisy.push(0.2, 40, 'listening', { voice: true, threshold: 0.125 }), 'speech_start');

  const plain = talk.createVad({ speechRms: 0.05, speechFrames: 3, silenceMs: 200, minUtteranceMs: 50 });
  assert.equal(plain.push(0.2, 40, 'listening'), 'noise');
  assert.equal(plain.push(0.2, 40, 'listening'), 'noise');
  assert.equal(plain.push(0.2, 40, 'listening'), 'speech_start');
});

test('the desktop session reads the processed track and logs the noise floor', () => {
  const mic = talk.talkMicConstraints();
  assert.equal(mic.echoCancellation, true);
  assert.equal(mic.noiseSuppression, true);
  assert.equal(mic.autoGainControl, true);
  assert.deepEqual(talk.micProcessingPatch({}), {});
  assert.deepEqual(
    talk.micProcessingPatch({ echoCancellation: false, noiseSuppression: true, autoGainControl: true }),
    { echoCancellation: true }
  );
  assert.deepEqual(
    talk.micProcessingPatch({ noiseSuppression: false, autoGainControl: false }),
    { noiseSuppression: true, autoGainControl: true }
  );

  const session = fs.readFileSync(path.join(__dirname, '..', 'assets/js/aris-talk-session.js'), 'utf8');
  assert.match(session, /talkMicConstraints\(\)/);
  assert.match(session, /micProcessingPatch\(/);
  assert.match(session, /new root\.MediaStream\(\[track\]\)/);
  assert.match(session, /createMediaStreamSource\(analysisStream\(micStream\)\)/);
  assert.match(session, /getFloatFrequencyData/);
  assert.match(session, /getByteFrequencyData/);
  assert.match(session, /describeVoice\(/);
  assert.match(session, /createNoiseFloor\(/);
  assert.match(session, /createVoiceGate\(/);
  assert.match(session, /bargeWatch\.platform === 'desktop'/);
  assert.match(session, /vad\.push\(rms, dt, 'listening'\)/);
  assert.match(session, /ARIS talk noise: floor=/);
  assert.match(session, /voice=' \+ \(voice \? 'yes' : 'no'\)/);
  assert.match(session, /ARIS talk mic: echoCancellation=/);
  assert.equal(/createRequire\s*\(\s*import\.meta\.url\s*\)/.test(session), false);
});
