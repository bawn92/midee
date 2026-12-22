"""Builds the two room-tone loops in src/assets/rooms/. Needs numpy, scipy, ffmpeg.

  python3 scripts/build-ambience.py <restaurant.ogg>

club.mp3    "Restaurant ambience" by stephan (pdsounds.org, public domain),
            https://commons.wikimedia.org/wiki/File:Restaurant_ambience.ogg
            muffled and set back in a small vaulted room.
winter.mp3  synthesised: wind outside a window, a radiator settling.

Each file is a seamless loop of LOOP seconds with PAD seconds of the same loop
wrapped round both ends, so a player can loop any LOOP-second span that starts
inside the first pad and never touch the MP3 encoder's padding.
"""
import subprocess
import sys

import numpy as np
from scipy import signal

SR = 44100
PAD = 0.5
FADE = 3.0
OUT = 'src/assets/rooms/'
rng = np.random.default_rng(1935)


def band(x, lo, hi, order=2):
    return signal.sosfilt(signal.butter(order, [lo, hi], 'band', fs=SR, output='sos'), x)


def low(x, hz, order=2):
    return signal.sosfilt(signal.butter(order, hz, 'low', fs=SR, output='sos'), x, axis=0)


def drift(n, seconds):
    """Slow random curve, 0..1, turning over about every `seconds`."""
    knots = rng.uniform(0, 1, int(n / SR / seconds) + 4)
    t = np.arange(n) / SR / seconds
    i = t.astype(int)
    f = (1 - np.cos((t - i) * np.pi)) / 2
    return knots[i] * (1 - f) + knots[i + 1] * f


def room(x, seconds, wet):
    n = int(seconds * SR)
    ir = rng.normal(size=(n, 2)) * np.exp(-np.arange(n) / SR * 6.9 / seconds)[:, None]
    ir = low(ir, 2600)
    ir /= np.sqrt((ir**2).sum(0))
    return x * (1 - wet) + wet * np.stack(
        [signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in (0, 1)], 1
    )


def write(x, name, rms_db):
    fade = int(FADE * SR)
    loop = x[: len(x) - fade].copy()
    t = np.linspace(0, np.pi / 2, fade)[:, None]
    loop[:fade] = loop[:fade] * np.sin(t) + x[-fade:] * np.cos(t)
    loop *= 10 ** (rms_db / 20) / np.sqrt((loop**2).mean())
    loop = np.tanh(loop / 0.7) * 0.7
    pad = int(PAD * SR)
    out = np.concatenate([loop[-pad:], loop, loop[:pad]]).astype('<f4')
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
         '-b:a', '72k', '-map_metadata', '-1', OUT + name],
        input=out.tobytes(), check=True)
    print(name, 'loop seconds:', len(loop) / SR)


def club(src):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', src, '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-'],
        capture_output=True, check=True).stdout
    x = np.frombuffer(raw, '<f4').reshape(-1, 2)[2 * SR : 71 * SR].astype(float)
    x = signal.sosfilt(signal.butter(2, 110, 'high', fs=SR, output='sos'), x, axis=0)
    write(room(low(x, 1900), 0.9, 0.45), 'club.mp3', -27)


def winter():
    n = int((60 + FADE) * SR)
    gust = 0.25 + 0.75 * drift(n, 5.5) * (0.6 + 0.4 * drift(n, 1.7))
    out = np.zeros((n, 2))
    for c in (0, 1):
        noise = rng.normal(size=n)
        body = band(noise, 70, 340) * gust
        air = band(noise, 420, 900) * gust**2 * 0.32
        whistle = band(noise, 560, 610) * gust**4 * 0.5
        hiss = band(rng.normal(size=n), 2600, 5200) * 0.012 * (0.4 + 0.6 * drift(n, 9))
        out[:, c] = body + air + whistle + hiss
    out = low(out, 5200)
    out /= np.sqrt((out**2).mean())
    t = np.arange(int(0.5 * SR)) / SR
    at = 4.0
    while at < 58:
        f = rng.uniform(900, 1500)
        tick = sum(np.sin(2 * np.pi * f * r * t) * a * np.exp(-t * d)
                   for r, a, d in ((1, 1, 26), (2.71, 0.5, 40), (4.9, 0.2, 70)))
        i = int(at * SR)
        pan = rng.uniform(0.35, 0.65)
        out[i : i + len(t)] += tick[:, None] * np.array([1 - pan, pan]) * rng.uniform(0.15, 0.5)
        at += rng.uniform(0.35, 0.8) if rng.random() < 0.45 else rng.uniform(6, 13)
    write(room(out, 0.6, 0.25), 'winter.mp3', -29)


club(sys.argv[1])
winter()
