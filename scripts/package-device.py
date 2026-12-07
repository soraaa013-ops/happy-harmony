"""Build or verify a reproducible public DevEco project ZIP."""
import argparse
import json
import re
import stat
import zipfile
from pathlib import Path
from tempfile import NamedTemporaryFile

from release_artifacts import ROOT, check_zip, export_files


def inputs(root):
    profile = json.loads((root / 'harmony/build-profile.json5').read_text())
    if profile['app'].get('signingConfigs'):
        raise ValueError('Export requires a public build-profile.json5 without signingConfigs.')
    files = export_files(root)
    guides = {}
    for name, alias in [('device-demo.md', 'README-device.md'), ('resume-release-setup.md', 'resume-release-setup.md')]:
        guide = (root / 'docs' / name).read_text()
        # These two copies move one level up. Keep relative Markdown links pointing into docs/.
        guide = re.sub(r'\]\((?![a-zA-Z][\w+.-]*:|#|/)([^)\s]+)\)', r'](docs/\1)', guide)
        if alias in files:
            raise ValueError('Export guide alias collides with a project input: ' + alias)
        guides[alias] = guide.encode()
    return sorted([*files, *guides]), guides


def content(root, name, guides):
    return guides[name] if name in guides else (root / name).read_bytes()


def zip_entry(name):
    entry = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    entry.create_system = 3
    mode = 0o755 if name.startswith('scripts/') and name.endswith('.sh') else 0o644
    entry.external_attr = (stat.S_IFREG | mode) << 16
    return entry


def verify(root, source):
    names, guides = inputs(root)
    with zipfile.ZipFile(source) as archive:
        if archive.namelist() != names:
            raise ValueError('Unexpected, missing, duplicate or unordered entries in the DevEco export.')
        for entry in archive.infolist():
            name = entry.filename
            expected = zip_entry(name)
            data = content(root, name, guides)
            if (entry.file_size != len(data) or entry.external_attr != expected.external_attr or
                    entry.date_time != expected.date_time or entry.create_system != expected.create_system or
                    entry.compress_type != zipfile.ZIP_DEFLATED or archive.read(entry) != data):
                raise ValueError('DevEco export differs from project input: ' + name)
    return len(names)


def package(root, destination):
    names, guides = inputs(root)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as output:
        temp = Path(output.name)
    try:
        with zipfile.ZipFile(temp, 'w') as archive:
            for name in names:
                archive.writestr(zip_entry(name), content(root, name, guides),
                                 compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(temp) as archive:
            check_zip(archive, set(names), 'DevEco export')
        temp.chmod(0o644)
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', metavar='ZIP', type=Path, help='compare an archive to this source tree')
    args = parser.parse_args()
    try:
        if args.verify:
            count = verify(ROOT, args.verify)
            print(f'Verified {count} entries against the public project inputs.')
        else:
            output = ROOT / 'artifacts/happy-harmony-device-project.zip'
            package(ROOT, output)
            print(output)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error))
