"""Create development-only 16 kHz mono WAV files for ASR tests."""
import json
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
print(f'固定合成音声 WAV: {len(fixtures)}件を生成・形式検証')
