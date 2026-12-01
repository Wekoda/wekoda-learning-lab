/** Pronúncia com a voz do próprio navegador (speechSynthesis): nada sai do computador. */
export function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}
export function speak(text: string) {
  if (!canSpeak()) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE";
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
