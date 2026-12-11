// iPhone browsers cannot vibrate, so urgent alerts beep there instead.
// Gentle nudges stay silent: a beep at every ping would give hiders away.
let audio: AudioContext | null = null;

// Browsers only allow sound after a tap, so wake it on the first one.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    () => {
      try {
        const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Audio) return;
        audio ??= new Audio();
        if (audio.state !== 'running') void audio.resume();
      } catch {
        // no sound on this browser
      }
    },
    { passive: true },
  );
}

export function buzz(pattern: number | number[]) {
  if ('vibrate' in navigator) navigator.vibrate(pattern);
}

export function alarm(pattern: number | number[]) {
  if ('vibrate' in navigator) {
    navigator.vibrate(pattern);
    return;
  }
  if (!audio) return;
  try {
    void audio.resume();
    for (let i = 0; i < 3; i++) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = 880;
      gain.gain.value = 0.25;
      tone.connect(gain).connect(audio.destination);
      tone.start(audio.currentTime + i * 0.35);
      tone.stop(audio.currentTime + i * 0.35 + 0.22);
    }
  } catch {
    // no sound on this browser
  }
}
