# Local Piper TTS Design

## Intent

RomaWebUI must speak Russian replies promptly and locally. Windows SAPI and Chromium speech both failed in the embedded Electron context, so the replacement must not depend on either engine.

## Approach

Use the `piper-tts` Python package with a Russian Piper voice. The desktop main process asks a small local Python helper to synthesize a WAV file, then plays that file in the Electron renderer. Piper and its model are downloaded once; all later synthesis stays on the computer.

## Constraints

- No cloud TTS or text sent off-device.
- One active answer at a time; a newer answer cancels the prior audio.
- Keep the existing `speech:speak` / `speech:stop` interface so voice mode and the read-aloud button use the same path.
- Show a short readable error if local synthesis is unavailable; never display a PowerShell command or model text.

## Acceptance

- A Russian reply produces local WAV audio and begins playback without a Windows SAPI call.
- Stopping voice mode stops current audio.
- The initial download happens only when Piper or the model is missing.
