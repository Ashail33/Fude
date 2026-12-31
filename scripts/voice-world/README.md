# World dialogue voices

Everyday lines (villagers, signs, story talk, Fude) are recorded with ElevenLabs
(eleven_multilingual_v2), one voice per kind of speaker (`voiceGroup` in
src/engine/audio/voices.ts): fude, narrator, girl, boy, female-young,
female-adult, female-elder, male-young, male-adult, male-elder, deep.

1. `node world-lines.mjs && node talk-lines.mjs && node group-lines.mjs` list every
   spoken line and its voice (written to /tmp).
2. chunks.json groups them into ~850-character takes per voice (word spaces
   removed: the voice pauses at every space otherwise).
3. Each take is recorded as one generation, then `fetch.py <run-status.json>`
   downloads it and `split.py` cuts it into one clip per line (faster-whisper
   word times aligned to the known lines in kana; lines that don't match well
   are skipped and fall back to the device voice).
4. Clips go to public/voice/world/<voice>/<n>.mp3, listed in
   public/voice/world/index.json as { line: { voice: n } }.

Recorded so far: Fude, the narrator, and part of the girls' voice (chunks 0-12, 16, 17).
Still to record: chunks 13-15 and 18-47.
