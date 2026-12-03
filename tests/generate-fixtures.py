"""Create development-only 16 kHz mono WAV files from the 100 base chunks."""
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
    for chunk in chunks:
        # Use an input file so punctuation in a chunk is never parsed as a filter option.
        text.write_text(chunk['en'].replace('’', "'"))
        name = output / f"{chunk['id']}.wav"
        subprocess.run([
            'ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'lavfi', '-i', f'flite=textfile={text}:voice=slt',
            '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', str(name),
        ], check=True)
        with wave.open(str(name)) as audio:
            assert (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) == (16000, 1, 2)
            assert audio.getnframes() > 0
print('固定合成音声 WAV: 100件を生成・形式検証')
