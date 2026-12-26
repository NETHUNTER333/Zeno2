# OpenCode Agent Prompt — Hitaishi Voice Runtime

Copy and paste the prompt below directly into your OpenCode agent inside this `voice-runtime/` repository:

---

You are working inside `hitaishi-voice-runtime`, a standalone Node.js + Express microservice that hosts small ONNX Speech-to-Text (STT) and English/Indic Text-to-Speech (TTS) models for the main Hitaishi web app.

## Current Structure
- `package.json`: standalone deps (`@huggingface/transformers` `^3.5.2`, `kokoro-js` `^1.2.1`, `express`, `cors`, `dotenv`, `tsx`). **Do NOT upgrade `@huggingface/transformers` to v4 inside this repo** because `kokoro-js@1.2.1` depends on v3.x.
- `models.ts`: catalog & selector helpers for verified Hugging Face ONNX models:
  - STT: `onnx-community/moonshine-tiny-ONNX` (default EN, 27M), `onnx-community/whisper-tiny` (default Indic/99 langs, 39M), `onnx-community/whisper-tiny.en`, `onnx-community/moonshine-base-ONNX`
  - TTS: `onnx-community/Kokoro-82M-v1.0-ONNX` (EN + HI), `Xenova/mms-tts-hin`, `bernettorlando/mms-tts-tel-ONNX-q8`, `AshmithaRaja/mms-tts-tam-onnx`, `onnx-community/mms-tts-kan-ONNX`, `Xenova/mms-tts-eng`, `onnx-community/kitten-tts-nano-0.1-ONNX`, `onnx-community/Supertonic-TTS-2-ONNX`.
- `server.ts`: Express API on `PORT` (default `8787`) with optional Bearer auth (`VOICE_RUNTIME_API_KEY`):
  - `GET /health`
  - `GET /v1/models`
  - `POST /v1/models/preload` (`{ modelId }`)
  - `POST /v1/stt` (`{ audioBase64, language?, modelId? }` -> `{ ok, text, modelUsed, repoId, durationSec }`)
  - `POST /v1/tts` (`{ text, language?, gender?, modelId?, voiceId?, speed? }` -> `audio/wav` with `X-Voice-Model`, `X-Voice-Repo`, `X-Voice-Id` headers)
- `Dockerfile`: `node:22-slim` with `ffmpeg` installed for WebM/Opus/MP4 -> 16kHz mono WAV decoding.

## Your Tasks
1. Run `npm install` and verify `npm run check` passes cleanly.
2. Start the server (`npm run dev`), hit `GET /health` and `GET /v1/models`, and verify both return `200 OK`.
3. Optionally wire native inference for `kitten-tts-nano` and `supertonic-tts-2` in `server.ts`.
4. Test `POST /v1/tts` with English (`kokoro-82m`), Hindi (`mms-tts-hin`), Telugu (`mms-tts-tel`), Tamil (`mms-tts-tam`), and Kannada (`mms-tts-kan`).
5. Test `POST /v1/stt` with English (`moonshine-tiny`) and Hindi/Telugu (`whisper-tiny-multilingual`).
6. Deploy with Docker (Fly.io / Railway / Render / Cloud Run / Hugging Face Spaces) with a persistent volume at `HF_HOME=/data/hf-cache` and `VOICE_RUNTIME_API_KEY` set.
7. Provide the final main app env vars:
   - `HITAISHI_VOICE_RUNTIME_URL=https://<deployed-host>`
   - `HITAISHI_VOICE_RUNTIME_KEY=<VOICE_RUNTIME_API_KEY>`
