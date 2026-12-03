import hashlib
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
destination = Path(sys.argv[1]).resolve()
destination.mkdir(parents=True, exist_ok=True)
html = (root / 'index.html').read_text()
version = re.search(r'name="ej-release" content="(v[\d.]+-beta)"', html)[1]
tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode().split('\0')
sources = {name: (root / name).read_bytes() for name in sorted(filter(None, tracked))}
public = {
    name: data for name, data in sources.items()
    if '/' not in name and (
        Path(name).suffix in {'.png', '.webp', '.svg', '.wav'}
        or name in {'index.html', 'sw.js', 'manifest.webmanifest'}
    )
}
assert {'index.html', 'sw.js', 'manifest.webmanifest'} <= public.keys()


def ledger(files):
    return ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in files.items()).encode()


def archive(label, files):
    path = destination / f'English-Journey-{version}-{label}.zip'
    with ZipFile(path, 'w', ZIP_DEFLATED) as output:
        for name, data in files.items():
            output.writestr(name, data)
    with ZipFile(path) as output:
        assert output.testzip() is None
        assert output.namelist() == list(files)
        assert ledger({name: output.read(name) for name in files}) == ledger(files)
    return path


public_zip = archive('public', public)
backup = dict(sources)
backup['SOURCE-COMMIT.txt'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root)
if len(sys.argv) > 2:
    result = Path(sys.argv[2])
    backup['verification-results.txt'] = result.read_bytes()
backup['PUBLIC-SHA256SUMS.txt'] = ledger(public)
backup['SHA256SUMS.txt'] = ledger(backup)
backup_zip = archive('development', backup)
checksums = ledger({path.name: path.read_bytes() for path in (public_zip, backup_zip)})
(destination / 'SHA256SUMS.txt').write_bytes(checksums)
print(checksums.decode(), end='')
