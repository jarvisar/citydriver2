// Combustion textures, rather than a pitched musical oscillator. Each firing
// excites a short pressure pulse and a damped exhaust resonance; cylinder
// imbalance, breath and cycle variation break up the perfectly periodic buzz.
// Three RPM bands have separate coast/load takes so revs and pedal effort
// change the texture as well as its pitch. All samples are generated here.
// One takes about 10 ms on a desktop and several times that on a phone, and a
// car has six, so they are made in short steps (see createEngineBank).
const STEP = 4095;
export function createEngineBuffer(...args) {
  const making = engineBufferSteps(...args);
  for (;;) { const { done, value } = making.next(); if (done) return value; }
}
function* engineBufferSteps(ctx, profile, rpm, loaded, seed = 0xeca17) {
  const rate = ctx.sampleRate, cycles = Math.max(8, Math.round(rpm / 120 * 2));
  const length = Math.round(cycles * 120 / rpm * rate), overlap = Math.round(rate * .045);
  const buffer = ctx.createBuffer(1, length, rate), data = buffer.getChannelData(0);
  const tail = new Float32Array(overlap);
  let randomState = seed >>> 0;
  const random = () => { randomState ^= randomState << 13; randomState ^= randomState >>> 17; randomState ^= randomState << 5; return (randomState >>> 0) / 4294967296; };
  const cylinders = profile.cylinders;
  const imbalance = cylinders === 12 ? [1, .93, .97, .9, .98, .95, .99, .92, .96, .94, 1, .91]
    : cylinders === 8 ? [1, .68, .93, .8, .7, 1, .76, .92] : cylinders === 6 ? [1, .91, .96, .89, .98, .93] : [1, .84, .95, .89];
  const bodyHz = (loaded ? 105 : 145) / Math.sqrt(profile.body);
  const resonance = 2 * Math.cos(2 * Math.PI * bodyHz / rate) * Math.exp(-1 / (rate * .008));
  const resonanceDecay = Math.exp(-2 / (rate * .008));
  const fastDecay = Math.exp(-1 / (rate * .00032));
  const slowDecay = Math.exp(-1 / (rate * (loaded ? .0032 : .0018)));
  const airDecay = Math.exp(-2 * Math.PI * (loaded ? 1600 : 850) / rate);
  let phase = 0, firing = -1, fast = 0, slow = 0, r1 = 0, r2 = 0, air = 0, dc = 0, previousPulse = 0;
  let cycleGain = 1;
  const step = cycles * cylinders / length;
  // Warm up filters before storing the loop, so its first sample is settled.
  const warmup = Math.round(rate * .2);
  phase = -warmup * step;
  for (let i = -warmup; i < length + overlap; i++) {
    if (!(i & STEP)) yield;
    phase += step;
    const next = Math.floor(phase);
    if (next !== firing) {
      firing = next;
      if (firing % cylinders === 0) cycleGain = .94 + random() * .12;
      const strength = imbalance[(firing % cylinders + cylinders) % cylinders] * cycleGain * (.95 + random() * .1);
      fast += strength; slow += strength;
    }
    fast *= fastDecay; slow *= slowDecay;
    const pulse = slow - fast;
    // A differentiated pressure wave rings through the exhaust, with a little
    // turbulent breath shaped by each combustion, not constant white hiss.
    const resonated = (pulse - previousPulse) + resonance * r1 - resonanceDecay * r2;
    previousPulse = pulse; r2 = r1; r1 = resonated;
    air = airDecay * air + (1 - airDecay) * (random() * 2 - 1);
    const raw = pulse * .55 + resonated * .12 + air * (.12 + pulse * .8) * profile.rasp;
    dc += (raw - dc) * (1 - Math.exp(-2 * Math.PI * 28 / rate));
    const sample = Math.tanh((raw - dc) * (loaded ? 1.8 : 1.25));
    if (i >= 0 && i < length) data[i] = sample;
    else if (i >= length) tail[i - length] = sample;
  }
  // A short equal-power join hides the stochastic seam. Band gains are
  // normalized to RMS, so crossfading cannot create a loud mid-RPM island.
  for (let i = 0; i < overlap; i++) {
    const angle = i / (overlap - 1) * Math.PI / 2;
    data[i] = tail[i] * Math.cos(angle) + data[i] * Math.sin(angle);
  }
  yield;
  let energy = 0;
  for (const sample of data) energy += sample * sample;
  const normalize = .2 / Math.max(.001, Math.sqrt(energy / length));
  for (let i = 0; i < length; i++) data[i] *= normalize;
  // Align the firing fundamental between all takes. Equal-power fades alone
  // cannot prevent two exhaust recordings from canceling when their phases
  // oppose; align once here instead of compensating with extra volume.
  const omega = 2 * Math.PI * cycles * cylinders / length;
  let real = 0, imaginary = 0;
  for (let i = 0; i < length; i++) { if (!(i & STEP)) yield; real += data[i] * Math.cos(omega * i); imaginary += data[i] * Math.sin(omega * i); }
  const shift = Math.atan2(imaginary, real) / omega;
  const aligned = data.slice();
  for (let i = 0; i < length; i++) {
    if (!(i & STEP)) yield;
    const position = (i + shift + length) % length, a = Math.floor(position), fraction = position - a;
    data[i] = aligned[a] * (1 - fraction) + aligned[(a + 1) % length] * fraction;
  }
  return buffer;
}

export function engineBandWeights(rpm, references) {
  const weights = references.map(() => 0);
  if (rpm <= references[0]) { weights[0] = 1; return weights; }
  for (let i = 0; i < references.length - 1; i++) if (rpm < references[i + 1]) {
    const blend = Math.log(rpm / references[i]) / Math.log(references[i + 1] / references[i]);
    weights[i] = Math.cos(blend * Math.PI / 2); weights[i + 1] = Math.sin(blend * Math.PI / 2); return weights;
  }
  weights[weights.length - 1] = 1;
  return weights;
}

const REFERENCES = ({ idle, redline }) => [idle, idle + (redline - idle) * .43, redline * .9];
// The six loops of a profile, coasting and pulling at each of the reference revs
function* bankSteps(ctx, profile) {
  const buffers = [];
  for (const [band, rpm] of REFERENCES(profile).entries()) for (const loaded of [false, true]) buffers.push(yield* engineBufferSteps(ctx, profile, rpm, loaded, 0xeca17 + band * 137 + Number(loaded) * 971));
  return buffers;
}
// The last few engines heard are kept, about 2.3 MB each
const KEPT = 8;
// How long an engine left behind goes on (s), long enough to die away (see SWAP in audio.js)
const DYING = 2.5;

export function createEngineBank(ctx, destination) {
  const cache = new Map();
  const voices = Array.from({ length: 6 }, () => { const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(destination); return { gain, source: null }; });
  // The engine asked for, the one heard (the last one, until the next is made),
  // the making of the next, and when one left behind is stopped
  let wanted = null, playing = null, making = null, references = [], firstUpdate = true, stopAt = Infinity;
  function silence() {
    for (const voice of voices) { voice.source?.stop(); voice.source?.disconnect(); voice.source = null; }
    playing = null; stopAt = Infinity;
  }
  function start(profile, buffers) {
    silence();
    playing = profile; references = REFERENCES(profile); firstUpdate = true;
    // (the last used go to the end of the line)
    cache.delete(profile); cache.set(profile, buffers);
    if (cache.size > KEPT) cache.delete(cache.keys().next().value);
    const startTime = ctx.currentTime + .005;
    for (let i = 0; i < voices.length; i++) {
      const voice = voices[i];
      voice.gain.gain.cancelScheduledValues(ctx.currentTime); voice.gain.gain.setValueAtTime(0, ctx.currentTime);
      const source = ctx.createBufferSource(); source.buffer = buffers[i]; source.loop = true;
      source.connect(voice.gain); source.start(startTime); voice.source = source;
    }
  }
  return {
    nodeCount: 12, sourceCount: 6,
    // An engine kept starts at once, and any other once it has been made (see
    // `work`). On foot there is none (`silent`): the last one just dies away.
    setProfile(profile) {
      if (profile === wanted) return;
      wanted = profile; making = null; stopAt = Infinity;
      if (profile.silent) stopAt = ctx.currentTime + DYING;
      else if (cache.has(profile)) start(profile, cache.get(profile));
      else making = bankSteps(ctx, profile);
    },
    // Goes on making the engine asked for, for up to `ms`. True once it starts.
    work(ms) {
      if (!making) return false;
      const until = performance.now() + ms;
      do {
        const { done, value } = making.next();
        if (done) { making = null; start(wanted, value); return true; }
      } while (performance.now() < until);
      return false;
    },
    update(rpm, load, target) {
      if (playing && ctx.currentTime > stopAt) silence();
      if (!playing) return;
      if (playing !== wanted) {
        if (!wanted.silent) for (const voice of voices) target(voice.gain.gain, 0, .15);
        return;
      }
      const weights = engineBandWeights(rpm, references);
      const coast = Math.cos(load * Math.PI / 2), power = Math.sin(load * Math.PI / 2);
      for (let i = 0; i < voices.length; i++) {
        const band = Math.floor(i / 2), voice = voices[i];
        // Start every band at the same crank phase and effective RPM. Ramping
        // from playbackRate=1 would permanently offset the layers and produce
        // hollow cancellation during a blend.
        // (not also targeted: that cancels the value just set, from currentTime on)
        if (firstUpdate) voice.source.playbackRate.setValueAtTime(rpm / references[band], ctx.currentTime);
        else target(voice.source.playbackRate, rpm / references[band], .065);
        target(voice.gain.gain, weights[band] * (i % 2 ? power : coast), .075);
      }
      firstUpdate = false;
    },
    dispose() { for (const voice of voices) { voice.source?.stop(); voice.source?.disconnect(); voice.gain.disconnect(); } cache.clear(); },
  };
}
