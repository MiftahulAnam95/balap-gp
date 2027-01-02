"""Create the small seamless engine bed used by WebAudio; original Ducati MP3 is untouched.

Optional tool: python -m pip install miniaudio
Run from anywhere: python scripts/build_ducati_loop.py
The 51-second recording has several rev sweeps and a quiet tail, so looping it
whole would make RPM drift independently of the bike's physics.
"""
from array import array
from pathlib import Path
import sys
import wave

import miniaudio

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "sound/Ducati/mesin/Ducati_mesin_mono_515216640.mp3"
OUTPUT = ROOT / "sound/Ducati/mesin/ducati-engine-loop.wav"
RATE = 24_000
START = 10.55  # section of sustained engine tone, before the first throttle-off
DURATION = 0.974375  # boundary chosen near a quiet zero crossing
CROSSFADE = 0.14

audio = miniaudio.decode_file(str(SOURCE), nchannels=1, sample_rate=RATE)
start = round(START * RATE)
length = round(DURATION * RATE)
blend = round(CROSSFADE * RATE)
segment = audio.samples[start:start + length + blend]
assert len(segment) == length + blend
loop = array("h", segment[:length])
# Overlap the continuation after the end onto the beginning. The very first
# sample then follows the original last sample, and the fade ends at the exact
# original waveform: no silence or click at the loop boundary.
for i in range(blend):
    weight = i / (blend - 1)
    loop[i] = round(segment[length + i] * (1 - weight) + segment[i] * weight)
if sys.byteorder != "little":
    loop.byteswap()  # WAV PCM selalu little-endian
with wave.open(str(OUTPUT), "wb") as wav:
    wav.setnchannels(1)
    wav.setsampwidth(2)
    wav.setframerate(RATE)
    wav.writeframes(loop.tobytes())
print(f"{OUTPUT.relative_to(ROOT)}: {DURATION}s, mono {RATE}Hz, {OUTPUT.stat().st_size} bytes")
