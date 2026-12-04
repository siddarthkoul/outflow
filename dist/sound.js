let context;
let impact;

const patterns = {
  press: [{ offset: 0, decay: 0.034, frequency: 895, gain: 0.40 }, { offset: 0.010, decay: 0.020, frequency: 370, gain: 0.25 }],
  key: [{ offset: 0, decay: 0.020, frequency: 1580, gain: 0.32 }, { offset: 0.009, decay: 0.025, frequency: 495, gain: 0.30 }],
  save: [{ offset: 0, decay: 0.052, frequency: 255, gain: 0.75 }, { offset: 0.011, decay: 0.045, frequency: 730, gain: 0.35 }, { offset: 0.046, decay: 0.040, frequency: 340, gain: 0.32 }],
};

export function playSound(kind = 'press', volume = 0.28) {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio || volume <= 0) return;
  try {
    context ??= new Audio();
    if (context.state === 'suspended') void context.resume().catch(() => {});
    if (!impact) {
      impact = context.createBuffer(1, Math.ceil(context.sampleRate * 0.09), context.sampleRate);
      const samples = impact.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    for (const { offset, decay, frequency, gain } of patterns[kind]) {
      const time = context.currentTime + offset;
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const envelope = context.createGain();
      source.buffer = impact;
      filter.type = 'bandpass';
      filter.frequency.value = frequency * (0.94 + Math.random() * 0.12);
      filter.Q.value = 0.8;
      envelope.gain.setValueAtTime(0.001, time);
      envelope.gain.linearRampToValueAtTime(gain * volume * 0.22, time + 0.0012);
      envelope.gain.exponentialRampToValueAtTime(0.001, time + decay);
      source.connect(filter).connect(envelope).connect(context.destination);
      source.start(time);
      source.stop(time + decay + 0.002);
    }
  } catch { /* Sound feedback is optional on browsers without an active audio output. */ }
}
