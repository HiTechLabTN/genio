#!/usr/bin/env python3
"""Genio — syntaxe sonore de la démo motion design (100% synthèse numpy).

Aucun asset externe : pad ambient, sub pulse, whoosh de transition,
clics de frappe, chimes de succès et outro. Déterministe (seed fixe).
Sortie : WAV PCM 16-bit stéréo 48 kHz.
"""
from __future__ import annotations

import argparse
import wave
from pathlib import Path

import numpy as np

SR = 48000
DURATION = 35.2
RNG = np.random.default_rng(20261225)


def _t(n: int) -> np.ndarray:
    return np.arange(n, dtype=np.float64) / SR


def band_noise(n: int, lo: float, hi: float) -> np.ndarray:
    """Bruit blanc filtré passe-bande (FFT, pente douce)."""
    x = RNG.standard_normal(n)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    ramp = np.clip((freqs - (lo - 180)) / 360, 0, 1) * np.clip(
        ((hi + 180) - freqs) / 360, 0, 1)
    mask = np.sin(ramp * np.pi / 2) ** 2
    y = np.fft.irfft(spec * mask, n)
    return y / (np.max(np.abs(y)) + 1e-12)


def add(buf: np.ndarray, sig: np.ndarray, start: float, pan: float = 0.0,
        gain: float = 1.0) -> None:
    """Ajoute un signal mono dans le buffer stéréo avec pan égal-puissance."""
    i0 = int(round(start * SR))
    if i0 >= buf.shape[0] or i0 + len(sig) <= 0:
        return
    j0 = max(0, -i0)
    i0 = max(0, i0)
    j1 = min(len(sig), buf.shape[0] - i0)
    if j1 <= j0:
        return
    seg = sig[j0:j1] * gain
    ang = (pan + 1) * np.pi / 4
    buf[i0:i0 + len(seg), 0] += seg * np.cos(ang)
    buf[i0:i0 + len(seg), 1] += seg * np.sin(ang)


def bell(freq: float, decay: float = 0.55, amp: float = 0.2) -> np.ndarray:
    t = _t(int(decay * 6 * SR))
    env = (1 - np.exp(-t * 420)) * np.exp(-t / decay)
    sig = np.sin(2 * np.pi * freq * t)
    sig += 0.30 * np.sin(2 * np.pi * freq * 2.01 * t) * np.exp(-t * 6)
    sig += 0.14 * np.sin(2 * np.pi * freq * 3.02 * t) * np.exp(-t * 11)
    return amp * sig * env


def tick(freq: float = 1900.0, decay: float = 0.022, amp: float = 0.05) -> np.ndarray:
    t = _t(int(decay * 8 * SR))
    env = np.exp(-t / decay) * (1 - np.exp(-t * 3000))
    sig = np.sin(2 * np.pi * freq * t) + 0.4 * np.sin(2 * np.pi * freq * 1.5 * t)
    sig += 0.25 * band_noise(len(t), 2500, 7000) * np.exp(-t / (decay * 0.6))
    return amp * sig * env


def pad_chord(buf: np.ndarray, start: float, end: float, notes: list[float],
              gain: float = 0.038) -> None:
    """Pad additif doux, stéréo désaccordé, fondu entrée/sortie."""
    fade = 0.9
    a = max(0.0, start - fade * 0.5)
    b = min(DURATION, end + fade * 0.5)
    n = int((b - a) * SR)
    t = _t(n)
    env = np.ones(n)
    fi = int(fade * SR * 0.5)
    fo = int(fade * SR * 0.5)
    fi = min(fi, n // 2)
    fo = min(fo, n // 2)
    env[:fi] = np.sin(np.linspace(0, np.pi / 2, fi)) ** 2
    env[n - fo:] = np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    for ci, f in enumerate(notes):
        for ch in (0, 1):
            det = 1 + (0.0013 if ch == 0 else -0.0013) * (1 + ci * 0.12)
            ph = (ci * 1.7 + ch * 0.9) % (2 * np.pi)
            w = 2 * np.pi * f * det * t + ph
            lfo = 1 + 0.13 * np.sin(2 * np.pi * (0.07 + ci * 0.017) * t + ci + ch)
            voice = np.sin(w) + 0.30 * np.sin(2 * w + 0.4) + 0.10 * np.sin(3 * w)
            # léger shimmer d'octave pour la brillance
            voice += 0.08 * np.sin(2 * np.pi * f * 2 * det * t + 0.8 + ch)
            i0 = int(a * SR)
            m = min(n, buf.shape[0] - i0)
            if m > 0:
                buf[i0:i0 + m, ch] += (gain * env * lfo * voice / (1 + ci * 0.22))[:m]


def whoosh(buf: np.ndarray, at: float, amp: float = 0.30,
           lo: float = 260.0, hi: float = 2800.0) -> None:
    pre, post = 0.48, 0.62
    n = int((pre + post) * SR)
    t = np.arange(n) / SR - pre
    # enveloppe continue : montée gaussienne puis décroissance exponentielle
    env = np.where(t < 0, np.exp(-(t / 0.22) ** 2), np.exp(-t / 0.18))
    sig = band_noise(n, lo, hi) * env * amp * 0.62
    add(buf, sig, at - pre, pan=-0.25, gain=1.0)
    add(buf, np.roll(sig, 67), at - pre, pan=0.3, gain=0.9)
    # impact sub doux
    nt = int(0.7 * SR)
    tt = _t(nt)
    f = 42 + 62 * np.exp(-tt * 14)
    phase = 2 * np.pi * np.cumsum(f) / SR
    sub = np.sin(phase) * np.exp(-tt * 7.5) * (1 - np.exp(-tt * 600))
    add(buf, sub, at, pan=0.0, gain=0.34)


def riser(buf: np.ndarray, start: float, end: float, amp: float = 0.12) -> None:
    n = int((end - start) * SR)
    t = np.arange(n) / SR
    env = (t / (end - start)) ** 2.2
    lo = band_noise(n, 500, 2200)
    hi = band_noise(n, 1800, 6500)
    mix = (1 - t / (end - start)) * lo + (t / (end - start)) * hi
    sig = mix * env * amp
    add(buf, sig, start, pan=-0.2, gain=0.75)
    add(buf, np.roll(sig, 53), start, pan=0.25, gain=0.75)


def build(duration: float = DURATION) -> np.ndarray:
    n = int(round(duration * SR))
    buf = np.zeros((n, 2), dtype=np.float64)

    # ---------- nappes harmoniques par scène ----------
    pad_chord(buf, 0.0, 4.8, [73.42, 110.0, 146.83, 174.61, 220.0, 329.63])
    pad_chord(buf, 4.3, 9.8, [58.27, 116.54, 174.61, 220.0, 293.66, 349.23])
    pad_chord(buf, 9.3, 18.6, [87.31, 130.81, 174.61, 220.0, 261.63, 329.63, 392.0])
    pad_chord(buf, 18.1, 24.8, [65.41, 130.81, 196.0, 261.63, 293.66, 329.63])
    pad_chord(buf, 24.3, 30.2, [87.31, 116.54, 130.81, 174.61, 220.0, 261.63, 293.66])
    pad_chord(buf, 29.7, 35.2, [73.42, 110.0, 146.83, 185.0, 220.0, 293.66, 329.63])

    # ---------- sub pulse (ambiance rythmique discrète) ----------
    step = 0.625  # 96 BPM
    times = np.arange(4.3, 29.7, step)
    nt = int(0.42 * SR)
    tt = _t(nt)
    kick = np.sin(2 * np.pi * (55 * tt + 18 * np.exp(-tt * 20) * tt))
    kick *= np.exp(-tt * 11) * (1 - np.exp(-tt * 900)) * 0.13
    for i, at in enumerate(times):
        add(buf, kick, at, pan=0.0, gain=1.0 if i % 2 == 0 else 0.62)
        if i % 2 == 1:
            add(buf, tick(5200, 0.018, 0.012), at + step / 2, pan=0.35)

    # ---------- intro ----------
    whoosh(buf, 0.16, amp=0.22, lo=180, hi=2200)
    add(buf, bell(523.25, 0.75, 0.12), 0.14, pan=-0.12)
    add(buf, bell(783.99, 0.9, 0.08), 0.24, pan=0.18)
    for i, f in enumerate((146.83, 220.0, 293.66, 440.0)):
        add(buf, bell(f, 0.4, 0.045), 0.82 + i * 0.1, pan=-0.3 + i * 0.2)
    riser(buf, 1.3, 2.2, amp=0.055)
    for i in range(3):
        add(buf, tick(1200 + i * 260, 0.03, 0.05), 2.15 + i * 0.16,
            pan=-0.35 + i * 0.35)

    # ---------- transitions ----------
    for at in (4.3, 9.3, 18.1, 24.3):
        whoosh(buf, at, amp=0.30)
    riser(buf, 17.0, 18.25, amp=0.085)
    riser(buf, 28.9, 29.85, amp=0.10)

    # ---------- scène 2 : KeyGate ----------
    add(buf, tick(880, 0.06, 0.06), 5.55, pan=-0.4)
    add(buf, bell(1174.66, 0.3, 0.065), 5.62, pan=-0.15)
    add(buf, tick(1500, 0.025, 0.03), 6.4, pan=-0.4)
    for i in range(3):
        add(buf, bell(659.25 * (1 + i * 0.122), 0.28, 0.042),
            5.25 + i * 0.30, pan=0.35)

    # ---------- scène 3 : Command Center ----------
    t0, t1 = 10.25, 11.95
    rng2 = np.random.default_rng(77)
    nt_typing = int((t1 - t0) / 0.058)
    for i in range(nt_typing):
        at = t0 + i * 0.058 + rng2.uniform(0, 0.012)
        add(buf, tick(rng2.uniform(1600, 2500), 0.012, 0.036),
            at, pan=rng2.uniform(-0.25, 0.25))
    # tap / envoi
    add(buf, tick(420, 0.05, 0.12), 12.12, pan=0.25)
    add(buf, bell(880, 0.25, 0.06), 12.15, pan=0.25)
    # réponse
    add(buf, bell(1046.5, 0.5, 0.075), 12.95, pan=0.3)
    add(buf, bell(1318.5, 0.35, 0.05), 13.6, pan=0.25)
    add(buf, tick(1320, 0.045, 0.055), 14.3, pan=0.2)
    whoosh(buf, 14.36, amp=0.10, lo=500, hi=3500)
    add(buf, bell(1568.0, 0.3, 0.05), 14.4, pan=0.3)
    # chime de résultat (triade montante)
    for i, (f, at) in enumerate(((1046.5, 15.30), (1318.5, 15.42), (1568.0, 15.54))):
        add(buf, bell(f, 0.7, 0.095 - i * 0.015), at, pan=-0.15 + i * 0.2)
    add(buf, bell(2093.0, 0.45, 0.03), 15.68, pan=0.3)

    # ---------- scène 4 : métriques ----------
    for i, f in enumerate((523.25, 659.25, 783.99, 1046.5)):
        at = 18.65 + i * 0.13
        add(buf, tick(1000 + i * 180, 0.03, 0.045), at, pan=-0.3 + i * 0.2)
        add(buf, bell(f, 0.55, 0.05), at + 0.06, pan=-0.3 + i * 0.2)
    riser(buf, 18.6, 20.15, amp=0.05)
    for i in range(3):
        add(buf, tick(1250 + i * 190, 0.035, 0.05), 20.55 + i * 0.16,
            pan=-0.35 + i * 0.35)
        add(buf, bell(987.77 * (1 + i * 0.12), 0.3, 0.03), 20.58 + i * 0.16,
            pan=-0.35 + i * 0.35)

    # ---------- scène 5 : architecture ----------
    for i, f in enumerate((659.25, 783.99, 880.0, 1046.5, 1174.66)):
        at = 24.78 + i * 0.16
        add(buf, tick(1600, 0.02, 0.036), at, pan=0.35 - i * 0.15)
        add(buf, bell(f, 0.32, 0.038), at + 0.015, pan=0.35 - i * 0.15)
    add(buf, tick(1400, 0.025, 0.035), 25.25, pan=0.2)
    for i in range(4):
        add(buf, tick(880 + i * 110, 0.02, 0.028), 25.5 + i * 0.48,
            pan=-0.25 + (i % 2) * 0.5)

    # ---------- scène 6 : outro ----------
    whoosh(buf, 29.72, amp=0.34, lo=220, hi=3200)
    add(buf, bell(293.66, 1.1, 0.13), 29.78, pan=-0.15)
    add(buf, bell(587.33, 1.2, 0.11), 29.86, pan=0.15)
    for i, f in enumerate((523.25, 659.25, 783.99, 1046.5)):
        add(buf, bell(f, 0.45, 0.045), 30.02 + i * 0.1, pan=-0.3 + i * 0.2)
    for i, (f, at) in enumerate(((783.99, 30.74), (987.77, 30.86),
                                 (1174.66, 30.98), (1567.98, 31.12))):
        add(buf, bell(f, 0.95, 0.075), at, pan=-0.2 + i * 0.14)
    riser(buf, 30.5, 31.1, amp=0.045)
    for i in range(3):
        add(buf, tick(1150 + i * 230, 0.03, 0.045), 31.38 + i * 0.14,
            pan=-0.3 + i * 0.3)
    # nappe finale lumineuse
    pad_chord(buf, 32.2, 35.2, [587.33, 739.99, 880.0, 1174.66], gain=0.019)

    # ---------- master ----------
    # fade-in / fade-out globaux
    t = np.arange(n) / SR
    fade = np.clip(t / 0.25, 0, 1) * np.clip((duration - 0.08 - t) / 0.65, 0, 1)
    fade = np.sin(np.clip(fade, 0, 1) * np.pi / 2) ** 2
    buf *= fade[:, None]

    # high-pass 28 Hz (retire la composante continue)
    spec = np.fft.rfft(buf, axis=0)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    spec *= np.clip((freqs - 15) / 30, 0, 1)[:, None]
    buf = np.fft.irfft(spec, n, axis=0)

    # léger soft-clip + normalisation crête
    buf = np.tanh(buf * 1.15) / 1.15
    peak = float(np.max(np.abs(buf)))
    buf *= 0.92 / peak
    return buf


def write_wav(buf: np.ndarray, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(buf, -1, 1)
    pcm = (pcm * 32767.0).astype("<i2")
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/demo/genio-demo-audio.wav")
    ap.add_argument("--duration", type=float, default=DURATION)
    args = ap.parse_args()
    buf = build(args.duration)
    write_wav(buf, Path(args.out))
    rms = float(np.sqrt(np.mean(buf ** 2)))
    print(f"audio written: {args.out} ({args.duration:.2f}s, "
          f"peak={np.max(np.abs(buf)):.3f}, rms={rms:.4f} / "
          f"{20 * np.log10(rms + 1e-12):.1f} dBFS)")


if __name__ == "__main__":
    main()
