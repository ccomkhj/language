// Pronunciation through the voices already installed on the device. Nothing is sent anywhere by this code.
const synth = window.speechSynthesis;

const voiceFor = (locale) => {
  const prefix = locale.slice(0, 2);
  const voices = synth.getVoices().filter((voice) => voice.lang.startsWith(prefix));
  return voices.find((voice) => voice.localService) ?? voices[0];
};

// Some browsers report no voices until later, so only an explicit list without a match counts as "no".
export const canSpeak = (locale) =>
  Boolean(synth) && (synth.getVoices().length === 0 || Boolean(voiceFor(locale)));

export function speak(text, locale, { pitch = 1 } = {}) {
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locale;
  utterance.voice = voiceFor(locale) ?? null;
  utterance.rate = 0.92;
  utterance.pitch = pitch;
  synth.speak(utterance);
}

export const stopSpeaking = () => synth?.cancel();

synth?.getVoices();
