# Hitaishi Voice Runtime

Standalone ONNX Speech-to-Text (STT) and English/Indic Text-to-Speech (TTS) service designed to be pushed to its own Git repo and deployed separately from the main web app.

## Quick Start

```bash
cd voice-runtime
cp .env.example .env
npm install
npm run dev
```

Verify:
- `GET http://localhost:8787/health`
- `GET http://localhost:8787/v1/models`

## Connect to Main App

```env
HITAISHI_VOICE_RUNTIME_URL="https://your-deployed-voice-runtime-url"
HITAISHI_VOICE_RUNTIME_KEY="same-value-as-VOICE_RUNTIME_API_KEY"
```

See `OPENCODE_PROMPT.md` for the copy-paste OpenCode agent prompt.
