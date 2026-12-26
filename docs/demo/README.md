# Genio — Démo motion design (35 s, 1280×720)

Vidéo de démonstration de **Genio v5.0** : 100 % produite localement à partir de
l'UI publique réelle (`https://genio.hitech.tn/app`) et de mesures réelles du
serveur (25/12/2026). Aucun asset externe, aucune keyframe à la main : les
images sont rendues par `window.renderAt(t)` dans Chromium puis encodées avec
ffmpeg.

## Médias livrés

| Fichier | Rôle | Détails |
|---|---|---|
| `genio-demo.mp4` | Vidéo complète | 35,2 s · 1280×720 · 30 i/s · H.264 High (yuv420p, BT.709) · AAC 48 kHz stéréo 192 kbit/s · ~9,7 Mo |
| `demo-highlight.gif` | Aperçu README (scène 3) | 8,2 s · 480 px · 10 i/s · 96 couleurs · ~3,3 Mo |
| `poster.jpg` | Poster principal (t = 15,9 s) | 1280×720 · JPEG q2 |
| `poster-intro.jpg` | Poster intro (t = 2,8 s) | 1280×720 · JPEG q2 |
| `screenshots/*.png` | Captures réelles Playwright | mobile 390×844 @2x (KeyGate, Command Center, réponse, activité) + desktop 1440×900 @2x |
| `genio-demo-audio.wav` | Bande-son intermédiaire (générée) | PCM 16-bit 48 kHz · −16,4 LUFS · crête −0,7 dBFS (ignorée par git) |

## Storyboard

| Temps | Scène | Animation | Source réelle |
|---|---|---|---|
| 0,0 – 4,45 s | Intro `جينيو / GENIO` | Tracé des anneaux, logo élastique, titre en dégradé, chips en cascade | DA Genio, polices Noto Kufi Arabic + Orbitron |
| 4,3 – 9,45 s | KeyGate | Téléphone en lévitation, scanline, chip « API Key + Bearer », 3 arguments en cascade | `screenshots/keygate-mobile.png` |
| 9,3 – 18,25 s | Command Center | Frappe simulée de la requête derja, tap sur la carte, étapes 1→2→3, bascule capture command → réponse → activité, pill résultat | `command-mobile.png`, `answer-mobile.png`, `activity-mobile.png` |
| 18,1 – 24,45 s | Métriques réelles | Anneaux animés : 90 tok/s, 3,06 s, 32K ctx, 2,9 To libres + equalizers | `/api/v1/status`, `df -h /data`, test public |
| 24,3 – 29,85 s | Architecture | Navigateur desktop en perspective, chaîne à 5 étages avec pulse lumineux | `screenshots/desktop-answer.png` |
| 29,7 – 35,2 s | Outro | Logo, CTA `genio.hitech.tn/app` (curseur), GitHub, chips, fondu | — |

## Mesures réelles utilisées

- **Requête de démo** : « شوفلي قداش فما مساحة حرة في /data وقداش من RAM مستعملة. »
- **Public via Tunnel** : réponse complète en **3,06 s** (`playwright`, 25/12/2026), tool call `df -h /data && free -h`.
- **Local** : 3,25 s, en-tête UI `tok/s 90`, statut modèle `openfrognano-4b:32k`.
- **Disque** : `/data` = 3,6 To, 561 Go utilisés, **2,9 To libres** (17 %).
- **Modèle** : OpenFrogNano-4B Q4_K_M, alias `openfrognano-4b:32k`, 32 768 ctx,
  `think=false`, 4,07 Go VRAM à 32K, 92–96 tok/s sur génération simple
  (voir `docs/MODEL_ROUTING.md` et le rapport de bench du 25/12/2026).
- **Audio** : −16,4 LUFS intégré, crête vraie −0,7 dBFS (mesuré `ffmpeg ebur128`).

## Pipeline reproductible

Prérequis : `node` (Playwright est déjà dans `genio_client/node_modules`),
`/snap/bin/chromium` (ou `GENIO_CHROMIUM=/chemin/chrome`), `ffmpeg` (libx264 + aac),
`python3` avec `numpy`, polices `Noto Kufi Arabic` / `Noto Sans Arabic`.

```bash
cd /data/ai_tools/genio
node scripts/demo/render_video.mjs              # audio + 1056 frames + MP4 + posters + GIF
node scripts/demo/render_video.mjs --keep-frames # conserve /tmp/opencode/genio_motion_frames
```

Étapes internes :

1. `scripts/demo/make_audio.py` synthétise la bande-son (pad additif par scène,
   sub pulse 96 BPM, whooshes aux transitions, clics de frappe, chimes, riser,
   seed fixe → déterministe) dans `docs/demo/genio-demo-audio.wav`.
2. `scripts/demo/render_video.mjs` sert le dépôt en HTTP local, lance Chromium
   headless (1280×720, DPR 1, `--force-color-profile=srgb`) et rend les 1056
   frames (`t = i / 30`) en 4 workers Playwright dans
   `/tmp/opencode/genio_motion_frames`.
3. ffmpeg encode `genio-demo.mp4` (CRF 17, preset slow, faststart), extrait les
   posters et génère le GIF highlight.
4. Les frames temporaires sont supprimées sauf `--keep-frames`.

Durée mesurée du rendu complet : **300 s** pour les 1056 frames (≈ 3,5 i/s sur
la machine), encodage ≈ 13 s.

## Fichiers source

- `scripts/demo/motion/index.html` — scènes HTML/CSS/SVG + moteur de timeline pure
  `renderAt(t)` (aucune animation CSS temporelle : rendu déterministe).
- `scripts/demo/make_audio.py` — synthèse audio numpy.
- `scripts/demo/render_video.mjs` — rendu Playwright + ffmpeg + probes ffprobe.

## Captures réelles

Capturées par Playwright sur `https://genio.hitech.tn/app` (Chromium
`/snap/bin/chromium`), déverrouillage par saisie de la clé dans KeyGate :

- `keygate-mobile.png` — écran de déverrouillage public.
- `command-mobile.png` — Command Center à vide (quick actions, métriques).
- `answer-mobile.png` — réponse derja + badge étapes.
- `activity-mobile.png` — détail des tool calls déplié.
- `desktop-command.png` / `desktop-answer.png` — même parcours en 1440×900.
