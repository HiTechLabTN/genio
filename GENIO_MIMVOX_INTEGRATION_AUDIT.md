# GENIO × MIMVOX — READ-ONLY INTEGRATION FEASIBILITY AUDIT

**Objective:** Determine whether Mimvox (https://github.com/tarpetos/mimvox) can improve Genio's (https://github.com/HiTechLabTN/genio) local voice capabilities — especially voice cloning, multilingual TTS, voice personalization and audio generation.

**Mode:** Read-only audit. No repository file modified, no models downloaded, no commits/branches/tags/releases created, no Genio architecture or contracts changed, existing Arabic TTS service preserved, Genio system prompt and Tunisian Derja-first behavior preserved.

**Report date:** Sat Dec 12 2026  
**Decision:** RECOMMENDED FOR NON-COMMERCIAL EXPERIMENTATION ONLY (see §15)

---

## 1. Executive summary

Mimvox is a well-engineered, privacy-first, local-first desktop voice-cloning and TTS application. Technically it is impressive: a Rust desktop frontend driving a Python ML engine via a JSON-lines protocol, with persistent workers for OmniVoice (zero-shot TTS), RVC (voice conversion/training), Whisper+NLLB (dubbing/translation), Seed-VC (zero-shot native accent) and Perth (inaudible AI watermark). It exposes a local HTTP API (OpenAI-compatible `/v1/audio/speech`, `/rpc`, `/events` SSE, `/files`) and an MCP server for AI assistants.

However, for Genio's specific needs the audit identifies **three hard blockers**:

1. **Tunisian Arabic (`aeb`) is NOT supported by Mimvox.** The OmniVoice language registry (`engine/src/mimvox_engine/backends/omnivoice.py`, `LANGS`) maps `ar` → `arb` (Modern Standard Arabic) only. VoxCPM2 and Chatterbox likewise list `ar` but not `aeb`. HolosTTS supports only `uk`. Genio is Tunisian Derja-first; Mimvox cannot speak Tunisian Derja and would add no voice capability for Genio's primary language.
2. **Licensing is non-commercial.** Mimvox source code is PolyForm Noncommercial License 1.0.0. Its default speech model (OmniVoice) weights are CC BY-NC 4.0. Its translation model (NLLB-200) is CC BY-NC 4.0. Genio cannot incorporate Mimvox source code or its default model weights in any commercial offering.
3. **Genio already has a working Arabic TTS path** (`genio_server/voice/arabic_tts_service.py`, port 5051, MMS-TTS-ara, MSA phonetics) and a Qwen3-TTS VODER service (port 5050), both of which Mimvox would duplicate rather than replace meaningfully for Tunisian.

Mimvox is technically sound but **not a fit for Genio's Tunisian Derja-first production voice stack**. It is worth keeping under watch as a non-commercial experimentation reference (voice cloning quality, RVC training UX, watermark design), but no integration work should begin unless and until Mimvox adds Tunisian Arabic (`aeb`) and reconsiders its non-commercial license.

---

## 2. Mimvox architecture explained in simple terms

Mimvox is a **local desktop application** that runs entirely on the user's computer — no account, no cloud, no telemetry. It has four runtime parts:

| Part | Language | Role |
|------|----------|------|
| **App** | Rust (Rune UI) | Windows/macOS/Linux desktop UI: record, train, speak, audiobooks, edit (redub), design, settings; microphone capture & playback (cpal/hound); auto-updater |
| **Engine** | Python (child process of the app) | Asyncio event loop; owns one generation slot; manages workers; speaks JSON-lines over stdin/stdout to the app |
| **OmniVoice worker** | Python (child of engine) | Zero-shot TTS model (k2-fsa OmniVoice, 0.6B diffusion LM, ~60 languages). Clones a voice from a 7–12 s reference clip; no training needed for "quick" use |
| **RVC worker** | Python (Applio venv, separate env) | Retrieval-based Voice Conversion trained on a longer recording; makes the timbre closer to the user's voice; needs ~3+ min of audio |
| **Speech worker** | Python (engine env) | Whisper turbo (reference-clip cutting, dub transcription), NLLB-200 (translation), Hybrid Demucs (music removal from media) |
| **Seed-VC worker** | Python (engine env) | Zero-shot voice converter for the "native US accent" of untrained voices (GPL-3.0, optional) |
| **Watermark worker** | Python (engine, Perth) | Inaudible watermark + "AI-generated with Mimvox" tag on every output |

**How a phrase is spoken:** The user types text → engine picks a TTS backend for the language → OmniVoice synthesizes from the voice's reference clip → (if trained) RVC converts timbre → engine plays each segment as soon as ready (streaming) → final file saved (WAV/MP3/FLAC/Opus/AAC/PCM).

**Local HTTP API** (off by default, port 8765, loopback by default, token required off-loopback):
- `POST /v1/audio/speech` — OpenAI-compatible speech (model, voice, input, response_format)
- `POST /rpc` — any engine method (voices, speech, audiobooks, edit, training)
- `GET /events` — Server-Sent Events for live progress
- `POST/GET /files` — upload/download within data folders only
- `GET /docs`, `GET /openapi.json` — interactive reference

**MCP server** (`mimvox-mcp`): lets Claude Desktop / Claude Code list voices, speak text, read audiobooks, pause/resume, follow jobs, move files, call any engine method.

**Headless server** (`mimvox-server`): runs the engine + API without the window.

**Voice cloning flow:** Drop recordings / read a preset (Quick ~1 min, Standard ~6–7 min, Pro ~15–20 min) → app cleans + joins + quality-checks each take → press "Train" → Applio RVC trains a timbre model (epochs chosen from dataset length) → voice speaks in the user's timbre. Alternatively "Import voice model" (`.pth` + `.index`) or "Design" a voice from a gender/age/pitch/description (OmniVoice terms or free text for VoxCPM2) with no recording.

**Output quality (measured, RTX 4070):** OmniVoice RTF ~0.10–0.28; first chunk ~1–4 s; RVC conversion ~1–3 s per segment; training 6.4 min of audio ≈ 55 min; speaker similarity ECAPA ~0.81 raw / 0.94 +RVC (ceiling 0.93 = real recordings against each other).

**Watermarking:** Every output carries an inaudible watermark (Resemble AI Perth) and an "AI-generated with Mimvox" metadata tag, so synthetic speech is distinguishable from real recordings.

**Consent model (explicit, repeated in README/DISCLAIMER):** clone only your own voice or a voice with explicit written permission; no impersonation/fraud/deception; non-commercial use only; follow local deepfake/biographic law.

---

## 3. Genio current voice architecture

Genio is a Tunisian Derja-first, sovereign AI agent platform. Its voice stack is deliberately small and local:

### 3.1 Arabic TTS sidecar (`genio_server/voice/arabic_tts_service.py`)
- FastAPI sidecar on `127.0.0.1:5051`, localhost only
- Backend: `facebook/mms-tts-ara` (VITS, CPU), CC-BY-NC-4.0, ~150 MB one-time download
- Speaks **Modern Standard Arabic** phonetics; Tunisian-dialect text in Arabic script is "intelligible but NOT dialect-authentic" (documented limit)
- `POST /synthesize {"text","language":"ar"}` → `audio/wav`; `GET /health`
- Lazy-load under a lock, one synthesis at a time; CPU-only by default (avoids GPU contention with Ollama/Qwen); no downloads at import; 503 if model absent, 500 on failure, 400 on empty text, 422 on non-Arabic-script or `language != "ar"`
- Contract: "never fake audio"; text always remains the source of truth

### 3.2 Client-side Arabic voice (`genio_client/src/lib/arabicVoice.ts`)
- `speakArabic(text)` → `POST` to sidecar `/synthesize`, plays returned WAV blob
- Errors returned as Tunisian Derja strings (never silent); text always source of truth
- `arabicSpeakable()` pre-check mirrors the sidecar contract
- `arabicVoiceAvailable()` health probe (4 s timeout)

### 3.3 VODER / Qwen3-TTS (`genio_client/src/App.tsx`, `engines/voder/voder_service.py`)
- `speakViaVoder(text)` → `POST http://127.0.0.1:5050/synthesize` (CORS-enabled), backend `voder-qwen3-tts-1.7b`
- Silent no-op on failure (text remains source of truth)
- French/English paths use browser SpeechSynthesis + Qwen3-TTS, untouched by Arabic path

### 3.4 Speech recognition / transcription
- Browser `SpeechRecognition` with explicit `ar-TN` → `ar-SA` fallback (deprecated live preview; authoritative transcript is server-side)
- `transcribeAudio(blob)` → `POST /api/v1/voice/transcribe` with `language: "ar"` (Darija), same-origin or via nginx proxy on `https://genio.hitech.tn`
- Server-side transcription pipeline (faster-whisper/whisper)

### 3.5 WebSocket agent channel (`WS /ws/agent`)
- Client → server actions include `voice_wav`; server → client message types include `voice_ready`
- Part of a distributed ReAct agent harness (Ollama + local tools)

### 3.6 Voice output type (`genio_client/src/lib/types.ts`)
- `AudioPayload`, `answer` with optional `audio`, `voice_ready` with `path`/`duration`
- `useVoiceOutput()` hook, mascot face/gaze/posture/voice mapping (`mascotBehavior.ts`)

**Genio voice contracts preserved:** Arabic sidecar (5051), VODER/Qwen3-TTS (5050), browser SpeechSynthesis, WebSocket `voice_wav`/`voice_ready`, `/api/v1/voice/transcribe`. None of these would be removed or replaced by a Mimvox integration.

---

## 4. Feature comparison

| Capability | Genio (current) | Mimvox | Gap / notes |
|------------|-----------------|--------|-------------|
| Arabic TTS | MMS-TTS-ara (MSA phonetics, port 5051) | OmniVoice `arb` (MSA) | Mimvox adds no Tunisian (`aeb`) |
| Tunisian Derja TTS | Documented limit (intelligible, not dialect-authentic) | **Not supported** | Critical gap |
| Voice cloning (zero-shot) | No | OmniVoice from 7–12 s reference | Mimvox stronger |
| Voice cloning (trained, RVC) | No | Applio RVC from 3+ min recording | Mimvox stronger |
| Voice design (no recording) | No | OmniVoice terms / free text (VoxCPM2) | Mimvox stronger |
| Multilingual TTS (~60 langs) | Qwen3-TTS (limited), browser SS | OmniVoice (~60), VoxCPM2 (30), Chatterbox (23), HolosTTS (uk) | Mimvox broader |
| Audiobooks / chapters | No | Yes (EPUB/DOCX/PDF/…, chapter-level, resume, 1–3 voices) | Mimvox stronger |
| Redub / translate & dub video | No | Yes (Whisper + NLLB + Demucs, slot fitting, subtitles) | Mimvox stronger |
| Local HTTP API | `/api/v1/voice/transcribe` only | Full OpenAI-compatible speech + `/rpc` + `/events` | Mimvox richer |
| MCP for AI assistants | No | Yes (`mimvox-mcp`) | Mimvox has it |
| AI watermark on output | No | Perth (inaudible) + metadata tag | Mimvox has it |
| Voice personalization (sliders) | No | Expressiveness + Voice match | Mimvox has it |
| Local-first, no cloud | Yes (mostly) | Yes (strictly) | Parity |
| GPU/CPU fallback | CPU-only Arabic sidecar | Auto GPU→CPU with memory guards | Mimvox more robust |
| Commercial use | Depends on Genio stack | **No** (PolyForm + CC BY-NC models) | Mimvox blocks commercial |

**Verdict on features:** Mimvox is feature-rich for **generic** multilingual voice cloning, but brings **nothing to Genio's Tunisian Arabic requirement**, and its non-commercial license narrows applicability further.

---

## 5. Tunisian Arabic compatibility findings

This is a **critical requirement** for Genio. Verified directly against the actual Mimvox backend source code:

### 5.1 Language registry (verified)

| Language | Code | OmniVoice (`backends/omnivoice.py`) | VoxCPM2 (`backends/clone.py`) | Chatterbox (`backends/clone.py`) | HolosTTS (`backends/holos.py`) |
|----------|------|-------------------------------------|-------------------------------|----------------------------------|-------------------------------|
| Tunisian Arabic | `aeb` | **❌ absent** | **❌ absent** | **❌ absent** | **❌ absent** |
| Modern Standard Arabic | `ar` → `arb` | ✅ (`"ar": "arb"`) | ✅ (`ar`) | ✅ (`ar`) | ❌ |
| Standard Arabic | `arb` | (mapped from `ar`) | ✅ | ✅ | ❌ |
| Algerian Arabic | `arq` | **❌ absent** | **❌ absent** | **❌ absent** | **❌ absent** |
| Libyan Arabic | `ayl` | **❌ absent** | **❌ absent** | **❌ absent** | **❌ absent** |
| Moroccan Arabic | `ary` | **❌ absent** | **❌ absent** | **❌ absent** | **❌ absent** |
| Egyptian Arabic | `arz` | **❌ absent** | **❌ absent** | **❌ absent** | **❌ absent** |
| Ukrainian | `uk` | ✅ | ✅ | ✅ | ✅ (HolosTTS, exact stress) |
| English | `en` | ✅ | ✅ | ✅ | ❌ |
| French | `fr` | ✅ | ✅ | ✅ | ❌ |

Source files:
- `engine/src/mimvox_engine/backends/omnivoice.py` — `LANGS` dict (line ~54), `SECOND_CHOICE = frozenset({"he","lo","km","my"})`; note comment `"ar": "arb"` and `LANGS.get(lang)` used in `_ready_for` — an unknown code raises `bad_request` "OmniVoice does not speak …"
- `engine/src/mimvox_engine/backends/clone.py` — `VOXCPM_LANGS` and `CHATTERBOX_LANGS` frozensets (both include `ar`, neither includes `aeb`)
- `engine/src/mimvox_engine/backends/holos.py` — `languages = frozenset({"uk"})`, synthesise raises `bad_request` for non-`uk`

### 5.2 Dialect / script handling

- OmniVoice text front-end (`omnivoice_text.py`) spells out numbers/units/abbreviations per language; Ukrainian stress marks (`+`/acute) supported; Russian/Belarusian Cyrillic `І`,`Х`,`С` counted as `I`,`X`,`C`. **No Tunisian-specific phoneme/stress handling.**
- OmniVoice carries the **accent of the reference clip** into the target language. A Tunisian reference clip would be spoken with a Tunisian-colored accent *if* the model knew Tunisian — but `aeb` is not in `LANGS`, so `tts.generate` with `lang="aeb"` raises `bad_request` "OmniVoice does not speak 'aeb'".
- Code-switching Derja/French/English: **not supported**. The language is a single setting per segment; no mixed-language handling.
- Arabic script: OmniVoice would attempt Arabic-script text under `arb` (MSA), but Tunisian vocabulary/pronunciation would not be modeled authentically — same documented limitation Genio already honestly states for MMS-TTS-ara.

### 5.3 Tunisian compatibility verdict

| Question | Answer | Source |
|----------|--------|--------|
| Is `aeb` (Tunisian Arabic) supported? | **No** | `LANGS` has no `aeb` |
| Is `arb` (Standard Arabic) supported? | Yes | `"ar": "arb"` in `LANGS` |
| Are Algerian/Libyan/Moroccan/Egyptian dialects supported? | **No** | None in any backend |
| Can the model read Arabic script? | Yes (as `arb`, MSA phonetics) | OmniVoice front-end |
| Does it handle Tunisian vocabulary/pronunciation? | **No** | No `aeb` model/front-end |
| Does it code-switch Derja/French/English? | **No** | Single language per segment |

**Bottom line:** Mimvox cannot speak Tunisian Derja. For Genio — whose entire value proposition is Tunisian Derja-first — Mimvox adds no usable Arabic voice capability. Genio's existing MMS-TTS-ara sidecar already covers Modern Standard Arabic with an honest documented limit; Mimvox would not improve the Tunisian case at all.

---

## 6. Model and hardware requirements

| Component | VRAM | Host RAM | Disk | Notes |
|-----------|------|----------|------|-------|
| OmniVoice (default speech) | 4.5 GB (5.7 GB with native accent) | 3.1 GB (6.4–7.5 GB on CPU) | 3.3 GB | Default backend; ~60 languages |
| VoxCPM2 (optional) | 6.1 GB | 10.9 GB while loading | 4.7 GB | 30 languages; ~7× slower than OmniVoice |
| Chatterbox (optional) | 3.2 GB | 5.1 GB | 3.0 GB | 23 languages; ~3× slower; best for English |
| HolosTTS (Ukrainian, optional) | 1.2 GB (1.9 GB on GTX 1650) | 2.1 GB | 0.9 GB | Ukrainian exact stress |
| Whisper turbo (Edit/reference) | 2.4 GB (4.8 GB w/ translation) | 2.2 GB; 5.1 GB on CPU | 1.6 GB | Reference-clip cutting, dub transcription |
| NLLB-200 600M (translation) | — | — | 2.5 GB | Redub translate; CC BY-NC |
| NLLB-200 1.3B (better translation, optional) | 2.73 GB (weights) | ~3.3 GB process | 2.7 GB (fp16) | Optional "better" translation |
| Hybrid Demucs (music removal) | 1.2 GB | 1.4 GB | 335 MB | Remove background music from media |
| DPDFNet2 (noise removal) | CPU only | — | 10 MB | Recording noise removal |
| Inworld Voice Isolator (optional) | GPU: 256 MB; CPU: 233 MB | — | — | Optional better noise removal |
| Voice training (RVC/Applio) | 5.8 GB | 2.6 GB | — | Epochs chosen from dataset length |
| Voice matching (RVC) | 1.9 GB | 2.1 GB | — | Convert zero-shot speech to trained timbre |
| Character voices (Gemma 4 12B) | 7.3 GB | 6.9 GB | 7.1 GB | Audiobook narrator/character assignment |
| Seed-VC (native accent, optional) | 1.5 GB | — | 1.8 GB | Zero-shot converter for untrained voices |
| **Full install** | — | — | **13–52 GB** | 13 GB engine+one voice model; 52 GB everything; +~0.1 GB/voice |

**Hardware guidance (from Mimvox README):**
- **Recommended:** NVIDIA GPU with 8 GB+ VRAM (tested RTX 4070, 12 GB)
- **Minimum workable:** 4 GB card → Chatterbox only (OmniVoice doesn't fit); CPU-only works but very slow (1–4 min per short sentence)
- **CPU-only:** needs 12 GB+ RAM, 16 GB to keep other programs open; a short sentence takes 1–4 minutes
- **macOS:** Apple Silicon (MPS) supported; Intel Macs **not supported**
- **ARM64 Windows/Linux:** not built (GPUs unsupported by PyTorch)
- **Disk:** setup downloads models from Hugging Face at install; models are **not** bundled with the app

**Genio hardware context:** Genio already runs Ollama/Qwen on GPU. Adding Mimvox would mean GPU contention — Mimvox unloads models after 10 idle minutes and fences GPU memory, but concurrent generation/training still requires the card. On a 4–8 GB card, Mimvox and Ollama/Qwen cannot run their models simultaneously.

---

## 7. Licensing matrix

Mimvox does **not** bundle models; setup downloads them onto the user's computer from their own sources under their own licences. The app source itself is PolyForm Noncommercial.

| Component | Licence | Commercial use? | Notes / classification |
|-----------|---------|-----------------|------------------------|
| **Mimvox source code** | PolyForm Noncommercial 1.0.0 | ❌ No (separate license from author) | Personal/charity/education/public-institution use only |
| **OmniVoice model weights** (`k2-fsa/OmniVoice`) | CC BY-NC 4.0 | ❌ No | Non-commercial only; attribution; "due to constraints from its training data (e.g., Emilia)" |
| **OmniVoice code** | Apache-2.0 | ✅ | Code only; weights are CC BY-NC |
| **Qwen3-0.6B backbone** (OmniVoice LLM init) | Apache-2.0 | ✅ | Backbone only |
| **Higgs Audio 2 audio tokenizer** (inside OmniVoice) | Boson Higgs Audio 2 Community License | ⚠️ Acceptable-use policy applies; outputs may not improve another LLM | Attestation notices required |
| **NLLB-200 distilled 600M / 1.3B** | CC BY-NC 4.0 | ❌ No | Redub translation; non-commercial only |
| **Seed-VC** (zero-shot native accent) | GPL-3.0 | ⚠️ Copyleft | **Incompatible with PolyForm for bundling**; setup downloads separately (private use OK); a Mimvox package must not include Seed-VC |
| **VoxCPM2** | Apache-2.0 | ✅ | Code + weights |
| **Chatterbox** | MIT | ✅ | Code + weights; Perth watermark MIT |
| **RVC / Applio** | MIT | ✅ | Voice conversion/training |
| **Perth watermark** (Resemble AI) | MIT | ✅ | Inaudible watermark on all output |
| **DPDFNet2** (noise removal) | Apache-2.0 | ✅ | ONNX model from Ceva-IP/DPDFNet |
| **Inworld Voice Isolator v1** | Apache-2.0 | ✅ | Optional better noise removal |
| **Hybrid Demucs weights** (`hdemucs_high_trained`) | **Not stated** (trained on MUSDB18-HQ + internal) | ⚠️ Treat as non-commercial | MUSDB18-HQ is educational/research only; verify before any other use |
| **fastText lid.176** (language ID) | CC BY-SA 3.0 | ⚠️ Share-alike | Design language warning |
| **Whisper** (`large-v3-turbo`) | MIT | ✅ | Redub transcription, reference cutting |
| **llama.cpp** (character voices) | MIT | ✅ | Prebuilt binary with CUDA runtime |
| **Gemma 4 12B instruct** | Apache-2.0 | ✅ | Character voices (audiobook roles) |
| **IndexTTS-2.5** (legacy, removed) | bilibili Model Use License | ❌ Not OSI | Removed from current versions; setup offers to delete old installs |

**Classification summary:**
- **Suitable for non-commercial testing:** Mimvox source (PolyForm NC), OmniVoice weights (CC BY-NC), NLLB-200 (CC BY-NC), Hybrid Demucs weights (treat as NC)
- **Requires separate commercial permission:** Mimvox source (ask author), OmniVoice weights (CC BY-NC has no commercial path)
- **Requires further legal review:** Hybrid Demucs weights (unstated licence), Seed-VC (GPL-3.0 copyleft vs PolyForm incompatibility), Higgs Audio 2 tokenizer (acceptable-use policy)
- **Suitable for commercial (component-level):** VoxCPM2, Chatterbox, Perth, RVC/Applio, DPDFNet2, Whisper, llama.cpp, Gemma 4, HolosTTS

**Critical legal observation:** Even if Genio were non-commercial, Mimvox's PolyForm Noncommercial source licence is **incompatible with bundling Seed-VC (GPL-3.0)** — two copyleft/noncommercial licences that do not combine. And the default OmniVoice voice (CC BY-NC 4.0) cannot be used commercially. For a Tunisian public-institution or charity context, PolyForm NC *might* permit use, but Genio's broader licensing posture is unknown from this audit.

**No legal guarantee is offered; each component's licence controls.**

---

## 8. Security assessment

| Area | Mimvox position | Assessment for Genio |
|------|-----------------|----------------------|
| **Local API authentication** | Off by default; token optional on loopback, required off-loopback (`Authorization: Bearer <token>`); token in `<data>/api/token`, shown/copied in Settings, `mimvox-server token show` | Good baseline. Genio would need to decide token policy if exposing Mimvox to its own API clients. |
| **Loopback-only defaults** | API serves on `127.0.0.1:8765` while app open; local network always needs token | Reasonable; Genio already binds its server to `127.0.0.1` for several endpoints |
| **Network exposure** | Off by default; web pages in a browser refused without token (Host/Origin/Sec-Fetch-Site checks) | Defence-in-depth present |
| **CORS / origin** | Not detailed in audited sources; web-page refusal by headers | Would need review before exposing to Genio's web UI |
| **File upload/download restrictions** | `/files` uploads/downloads inside a few data folders only; uploads deleted after 24 h; paths checked with the OS before use (not folders/devices/pipes, no `..`, no long names) | Good path hygiene; Genio's `/api/v1/voice/transcribe` similarly restricts |
| **Voice data storage** | Voices/datasets/trained models/audio live in the app's data folder; never uploaded by the app; delete via UI or delete the data folder | Matches Genio's local-first ethos; voice models + reference recordings are (in many places) biometric/personal data |
| **Consent & deletion** | Explicit consent dialog (own voice or explicit written permission); delete voice in UI or delete data folder | Strong; Genio would need to mirror this for any voice-cloning feature |
| **AI-generated audio watermarking** | Perth inaudible watermark + "AI-generated with Mimvox" metadata tag on every output; do not remove/weaken/hide | Good transparency practice; Genio currently does not watermark |
| **Prevention of unauthorized voice impersonation** | Consent dialog + DISCLAIMER prohibits impersonation/fraud; technical enforcement is **not** present (any reference clip can be used) | Policy-only, not technical — Genio would need its own consent/attestation layer if it ever clones voices |

**Security gaps for Genio:** Mimvox's voice cloning has **no technical guardrail** against cloning someone else's voice (only a consent dialog). Genio would need to add speaker-attestation/consent capture before offering any voice-cloning feature. Also, Mimvox's API token model and CORS behaviour would need review against Genio's existing `GENIO_API_KEY` / rate-limit / CORS allow-list design.

---

## 9. Three integration approaches

### Approach A — Mimvox as an independent optional local HTTP service

Genio keeps its own voice stack unchanged. Mimvox is installed separately by the user (own installer, own data folder, own models). Genio optionally discovers `http://127.0.0.1:8765` and offers a "Use Mimvox for voice" toggle that calls `POST /v1/audio/speech` or `/rpc`.

| Criterion | Assessment |
|-----------|------------|
| Technical complexity | Low — Genio only needs an HTTP client to Mimvox's API; no shared code |
| Performance | Good (Mimvox is fast, ~RTF 0.1–0.3) but GPU contention with Ollama/Qwen on small cards |
| Resource consumption | High addition (13–52 GB disk, 4.5+ GB VRAM for OmniVoice) |
| Security | Mimvox's own token/API boundary; Genio adds an allow-list of allowed voices/text |
| Privacy | Local-first on both sides; no data crosses between them unless Genio forwards text |
| Installation complexity | Moderate — user must run Mimvox setup separately (models downloaded from HF) |
| Maintenance burden | Low for Genio (Mimvox is independent); but version drift of the API contract must be tracked |
| Licence compatibility | ❌ Poor — PolyForm Noncommercial + CC BY-NC OmniVoice weights |
| Tunisian Derja support | ❌ None (`aeb` not supported) |

### Approach B — Reusing selected model/backend concepts while keeping Genio's FastAPI architecture

Genio studies Mimvox's design (persistent engine workers, JSON-lines protocol, GPU memory fencing, zero-shot + RVC split, Perth watermark, consent dialog) and re-implements equivalent ideas in Genio's own Python/FastAPI stack using independently licensed components (e.g. VoxCPM2 Apache-2.0 or Chatterbox MIT for voice cloning, a permissive TTS for Arabic).

| Criterion | Assessment |
|-----------|------------|
| Technical complexity | High — re-implementing workers, streaming, memory guards, watermark |
| Performance | Potentially good if Genio controls the stack |
| Resource consumption | Controllable by Genio (pick smaller models) |
| Security | Genio controls auth/CORS/path hygiene end-to-end |
| Privacy | Fully local; Genio controls data |
| Installation complexity | High — Genio must package/download its own models |
| Maintenance burden | High — Genio owns the ML stack |
| Licence compatibility | ✅ Good if components chosen carefully (VoxCPM2 Apache-2.0, Chatterbox MIT, Perth MIT) |
| Tunisian Derja support | ❌ Still none unless Genio trains/fine-tunes its own Darija model (not in scope) |

### Approach C — Building a Genio-native voice provider adapter with independently licensed models

Genio adds a thin adapter that calls an external TTS/voice-cloning service (could be Mimvox's API, or another provider) through a Genio-defined interface, with consent capture, watermarking option, and language routing (Arabic → Genio's MMS-TTS-ara sidecar; other languages → adapter).

| Criterion | Assessment |
|-----------|------------|
| Technical complexity | Moderate |
| Performance | Depends on the upstream provider |
| Resource consumption | Low on Genio side if upstream is remote; high if local |
| Security | Adapter mediates auth; upstream must be trustworthy |
| Privacy | Text/audio leaves Genio's boundary if upstream is remote — violates local-first for voice |
| Installation complexity | Low |
| Maintenance burden | Moderate (adapter + contract testing) |
| Licence compatibility | Depends on upstream; Mimvox would be ❌ (PolyForm NC) |
| Tunisian Derja support | ❌ None unless upstream supports `aeb` |

---

## 10. Recommended approach with reasons

**Recommended: Do not integrate Mimvox into Genio at this time.** Classify as **RECOMMENDED FOR NON-COMMERCIAL EXPERIMENTATION ONLY.**

**Reasons:**
1. **Tunisian Arabic (`aeb`) is not supported** — verified directly in Mimvox's source (`omnivoice.py` `LANGS`, `clone.py` `VOXCPM_LANGS`/`CHATTERBOX_LANGS`, `holos.py`). Genio is Tunisian Derja-first; Mimvox cannot speak Tunisian and would not improve Genio's primary voice capability. Genio's existing MMS-TTS-ara sidecar already covers Modern Standard Arabic with an honest documented limit.
2. **Non-commercial licensing** — Mimvox source (PolyForm NC) and its default OmniVoice weights (CC BY-NC 4.0) preclude commercial use and are incompatible with bundling GPL-3.0 Seed-VC. Genio cannot safely incorporate them.
3. **Duplication, not augmentation** — Genio already has an Arabic TTS sidecar (port 5051), a Qwen3-TTS VODER service (port 5050), browser SpeechSynthesis, and a WebSocket `voice_wav` channel. Mimvox would duplicate these without adding Tunisian.
4. **Voice cloning has no technical impersonation guardrail** — Mimvox relies on a consent dialog only. Genio would need speaker attestation before offering cloning, which is out of scope.

**What Mimvox is still useful for (non-commercial experimentation):**
- Reference for local-first voice-cloning UX (presets, quality checks, one-click training, RVC index)
- Reference for Perth watermark + metadata tagging
- Reference for a local HTTP/MCP speech API design
- Watch for a future `aeb` (Tunisian Arabic) model addition and a licence change

**If Genio later wants multilingual (non-Tunisian) voice cloning**, the cleaner path is Approach B/C using **independently licensed** components (VoxCPM2 Apache-2.0, Chatterbox MIT, Perth MIT) — not Mimvox source.

---

## 11. Phased implementation plan

| Phase | Goal | Activities | Exit criteria |
|-------|------|------------|---------------|
| **0 — Monitor** (now) | Track Mimvox without integrating | Watch for `aeb` support in `LANGS`; track licence changes; evaluate VoxCPM2/Chatterbox/Permissive alternatives | `aeb` in Mimvox `LANGS` **or** a permissive-licence Darija model becomes available |
| **1 — Prototype (non-commercial only)** | Verify voice-cloning quality on a separate machine | Run Mimvox standalone; measure Darija-adjacent Arabic (`arb`) quality; test Perth watermark presence; measure GPU contention with Ollama | Quality report; resource numbers on Genio's target hardware |
| **2 — Consent & watermark design** | Decide whether Genio wants voice cloning at all | Design speaker-attestation/consent capture; decide watermark policy (Perth-like or other) | Signed-off consent flow + watermark spec |
| **3 — Adapter (if Phase 0 succeeds)** | Thin Genio adapter to a local TTS/voice service | Define Genio voice-provider interface; route Arabic → Genio's MMS-TTS-ara sidecar; other languages → adapter; add tests | Adapter passes contract tests; no regression to existing Arabic path |
| **4 — Production (only if licensed)** | Enable for users | Only if a commercially usable Darija-capable TTS/voice-cloning stack exists | Production rollout with monitoring |

**No implementation should begin before Phase 0's exit criteria are met.**

---

## 12. Exact files that would eventually need changes (if integration were ever approved)

These are listed for completeness only; **none are changed by this audit.**

In Genio (`/data/ai_tools/genio/`):
- `genio_client/src/lib/arabicVoice.ts` — would need a `mimvoxSpeak()` fallback and health probe to `http://127.0.0.1:8765`
- `genio_client/src/App.tsx` — voice-output routing (VODER → possibly Mimvox API)
- `genio_client/src/lib/audio.ts` / `useVoiceOutput()` — audio payload routing
- `genio_client/src/lib/types.ts` — `AudioPayload` may need a `provider`/`voice_id` field
- `genio_client/src/lib/permissions.ts` — microphone/voice-cloning consent permission
- `genio_server/server/main.py` — optional proxy or `POST /api/v1/voice/synthesize` route to Mimvox `/rpc`/`/v1/audio/speech`
- New file: `genio_server/voice/mimvox_client.py` — HTTP client to Mimvox API (token, allow-list, path hygiene)
- New file: `genio_server/voice/consent.py` — speaker-attestation/consent capture (required before any cloning)
- `genio_server/voice/arabic_tts_service.py` — **must remain unchanged** (preserved)

None of these should be touched until Phase 0 exit criteria are met.

---

## 13. Tests required before any implementation

| Test | Purpose |
|------|---------|
| **Language-support test** | Confirm `aeb` in Mimvox `LANGS` / confirm MSA `arb` quality on Tunisian text (WER against a Darija reference) |
| **Consent test** | Verify a speaker-attestation flow blocks cloning of non-owned voices |
| **Watermark test** | Verify Perth watermark is present and detectable on Genio-routed output |
| **GPU-contention test** | Run Mimvox OmniVoice + Ollama/Qwen simultaneously on Genio's target card (4–8 GB) |
| **Licence-compatibility test** | Legal review that PolyForm NC + CC BY-NC + Genio's stack can coexist for Genio's intended deployment |
| **Path/security test** | Verify Mimvox `/files` path hygiene and Genio-side allow-list block traversal/upload escapes |
| **Regression test** | Genio's existing Arabic sidecar (port 5051), VODER (5050), WebSocket `voice_wav`, `/api/v1/voice/transcribe` all still pass after any adapter code is added |

---

## 14. Explicit blockers and unresolved questions

| # | Blocker / question | Why it blocks |
|---|--------------------|---------------|
| B1 | **Tunisian Arabic (`aeb`) not in Mimvox `LANGS`** | Genio is Tunisian Derja-first; Mimvox adds no usable Arabic voice. Unresolved until Mimvox adds `aeb` or a Darija-capable model. |
| B2 | **PolyForm Noncommercial source licence** | Genio cannot incorporate Mimvox source commercially. Unresolved until author grants a separate licence or Genio's deployment is confirmed non-commercial. |
| B3 | **OmniVoice weights CC BY-NC 4.0** | Default voice non-commercial. Unresolved unless Genio uses only permissive models (VoxCPM2/Chatterbox) — but those also lack `aeb`. |
| B4 | **Seed-VC GPL-3.0 vs PolyForm incompatibility** | Cannot bundle Seed-VC with Mimvox source under PolyForm. Unresolved without licence harmonisation. |
| B5 | **No technical impersonation guardrail** | Consent dialog only; Genio would need speaker attestation before offering cloning. |
| B6 | **GPU contention with Ollama/Qwen** | Genio's stack already uses the GPU for the LLM; adding a 4.5 GB VRAM TTS model may degrade chat performance on 4–8 GB cards. |

**Unresolved questions:**
- Will Mimvox add `aeb` (Tunisian Arabic)? (Not in current `LANGS`; no public roadmap found in audited files.)
- Does tarpetos offer a commercial licence for Mimvox source or OmniVoice weights? (README says "open an issue to ask"; not confirmed.)
- Is Genio's deployment commercial or non-commercial? (Determines whether PolyForm NC even applies.)

---

## 15. Final decision

**RECOMMENDED FOR NON-COMMERCIAL EXPERIMENTATION ONLY**

**Justification:** Mimvox is technically well-engineered and privacy-aligned with Genio's local-first ethos, and it offers capabilities Genio lacks (zero-shot voice cloning, trained RVC, audiobooks, redub, Perth watermark, MCP). However, it **fails Genio's critical requirement** (Tunisian Arabic `aeb` is not supported; only MSA `arb`), and its **non-commercial licensing** (PolyForm source + CC BY-NC OmniVoice weights) precludes commercial use and conflicts with GPL-3.0 Seed-VC bundling. Genio already maintains its own Arabic TTS sidecar with an honest documented limitation, so Mimvox would duplicate rather than meaningfully improve Genio's voice stack for Tunisian Derja.

**Mimvox remains worth watching** as a non-commercial experimentation reference (voice-cloning UX, watermark design, local API/MCP pattern). Integration should be reconsidered only if Mimvox adds Tunisian Arabic support **and** reconsiders its non-commercial licensing, or if Genio adopts independently licensed components (VoxCPM2/Chatterbox/Perth) via a Genio-native adapter — neither of which is true today.

**No implementation, no commit, no branch, no tag, no release results from this audit.** All Genio repositories remain unchanged.

---

**Files consulted (read-only, no modification):**
- Mimvox: `README.md`, `docs/architecture.md`, `contract/engine-protocol.md`, `LICENSE.md`, `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`, `docs/performance.md`, `DISCLAIMER.md`, `engine/src/mimvox_engine/backends/__init__.py`, `engine/src/mimvox_engine/backends/omnivoice.py`, `engine/src/mimvox_engine/backends/clone.py`, `engine/src/mimvox_engine/backends/holos.py`
- Genio (local): `genio_server/voice/arabic_tts_service.py`, `genio_server/voice/arabic_tts_service.py.bak`, `genio_server/server/main.py`, `genio_client/src/lib/arabicVoice.ts`, `genio_client/src/App.tsx`, `genio_client/src/lib/audio.ts`, `genio_client/src/lib/types.ts`, `engines/voder/voder_service.py`
