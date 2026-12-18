"""Create development-only 16 kHz mono WAV files for ASR tests."""
import array
import json
import math
import random
from pathlib import Path
import re
import subprocess
import tempfile
import wave

tests = Path(__file__).resolve().parent
html = (tests.parent / 'index.html').read_text()
chunks = json.loads(re.search(r'^const CHUNKS=(\[.*?\]);', html, re.MULTILINE)[1])
assert len(chunks) == 100 and len({chunk['id'] for chunk in chunks}) == 100
output = tests / 'generated-audio'
output.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=output) as scratch:
    text = Path(scratch) / 'phrase.txt'
    fixtures = [(str(chunk['id']), chunk['en'], 'slt') for chunk in chunks]
    for voice in ('slt', 'rms', 'awb'):
        for label, phrase in [('really', 'Really?'), ('riley', 'Riley.'), ('nearly', 'Nearly.'),
                              ('really-good', 'Really good.'), ('exactly', 'Exactly.')]:
            fixtures.append((f'short-{label}-{voice}', phrase, voice))
    for fixture, phrase, voice in fixtures:
        # Use an input file so punctuation in a chunk is never parsed as a filter option.
        text.write_text(phrase.replace('’', "'"))
        name = output / f"{fixture}.wav"
        subprocess.run([
            'ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'lavfi', '-i', f'flite=textfile={text}:voice={voice}',
            '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', str(name),
        ], check=True)
        with wave.open(str(name)) as audio:
            assert (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) == (16000, 1, 2)
            assert audio.getnframes() > 0
    # Approximate the observed 3.5 s recording length and -28.5 dBFS RMS.
    # This is synthetic input, not a reconstruction of the user's recording.
    rng = random.Random(42)
    for voice in ('slt', 'rms', 'awb'):
        for label in ('really', 'riley', 'nearly'):
            with wave.open(str(output / f'short-{label}-{voice}.wav')) as source:
                phrase = array.array('h', source.readframes(source.getnframes()))
            count, offset = 56000, 24000
            gain = 32768 * 10 ** (-28.5 / 20) * math.sqrt(count / sum(x*x for x in phrase))
            samples = array.array('h', (round(rng.uniform(-70, 70)) for _ in range(count)))
            for i, value in enumerate(phrase, offset):
                samples[i] = max(-32768, min(32767, samples[i] + round(value * gain)))
            raw = Path(scratch) / 'input.wav'
            with wave.open(str(raw), 'wb') as audio:
                audio.setparams((1, 2, 16000, 0, 'NONE', ''))
                audio.writeframes(samples.tobytes())
            encoded = Path(scratch) / 'encoded.m4a'
            ffmpeg = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
            subprocess.run([*ffmpeg, '-i', str(raw), '-c:a', 'aac', '-b:a', '48k', str(encoded)], check=True)
            subprocess.run([*ffmpeg, '-i', str(encoded), '-c:a', 'pcm_s16le', '-ar', '16000',
                            str(output / f'short-{label}-{voice}-aac.wav')], check=True)
print(f'固定合成音声 WAV: {len(fixtures)}件、AAC往復の比較音声: 9件')
