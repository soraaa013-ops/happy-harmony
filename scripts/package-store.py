"""Package validated Chinese listing fields and phone/tablet artwork for AppGallery."""
import argparse
import hashlib
import json
import os
import re
import struct
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

from release_artifacts import ROOT, regular_source


SCREENS = ('01-welcome', '02-connect', '03-sessions', '04-chat')
FIELDS = (('一句话简介', 'listing/short-description.txt', 17),
          ('应用介绍', 'listing/description.txt', 8000),
          ('新版本特性', 'listing/whats-new.txt', 500),
          ('审核员操作说明', 'reviewer-notes.txt', None))


def jpeg_dimensions(data):
    if not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9'):
        raise ValueError('Incomplete JPEG screenshot')
    offset = 2
    while offset + 4 <= len(data) and data[offset] == 255:
        marker = data[offset + 1]
        length = int.from_bytes(data[offset + 2:offset + 4], 'big')
        if length < 2 or offset + length + 2 > len(data) or marker == 0xda:
            break
        if marker in (0xc0, 0xc1, 0xc2) and length >= 8:
            height, width = struct.unpack_from('>HH', data, offset + 5)
            return width, height
        offset += length + 2
    raise ValueError('Missing JPEG image dimensions')


def entries(root):
    text = regular_source(root, 'docs/store-listing.md').read_text()
    app = json.loads(regular_source(root, 'harmony/AppScope/app.json5').read_text())['app']
    data = {'store-listing.md': text.encode(),
            'build-info.json': (json.dumps({k: app[k] for k in ('bundleName', 'versionName', 'versionCode')},
                                           indent=2) + '\n').encode()}
    for heading, target, limit in FIELDS:
        parts = re.findall(r'^#{2,3} ' + re.escape(heading) + r'\s*\n([\s\S]*?)(?=^#{1,3} |\Z)', text, re.M)
        if len(parts) != 1 or not parts[0].strip():
            raise ValueError('Missing or duplicated store field: ' + heading)
        value = parts[0].strip()
        if limit and len(value) > limit:
            raise ValueError(f'{heading} exceeds {limit} characters')
        data[target] = (value + '\n').encode()

    icon = regular_source(root, 'artifacts/store/icon.png').read_bytes()
    if (not icon.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') or len(icon) < 45 or
            struct.unpack_from('>II', icon, 16) != (216, 216) or
            not icon.endswith(b'\x00\x00\x00\x00IEND\xaeB\x60\x82') or len(icon) > 3_000_000):
        raise ValueError('Expected a 216 x 216 PNG icon within 3 MB')
    data['icon.png'] = icon
    for width, height in ((1080, 1920), (1920, 1280)):
        for name in SCREENS:
            relative = f'{width}x{height}/{name}.jpg'
            image = regular_source(root, 'artifacts/store/' + relative).read_bytes()
            if len(image) > 5_000_000 or jpeg_dimensions(image) != (width, height):
                raise ValueError('Invalid store screenshot: ' + relative)
            data['screenshots/' + relative] = image
    data['SHA256SUMS.txt'] = ''.join(
        f'{hashlib.sha256(value).hexdigest()}  {name}\n' for name, value in sorted(data.items())).encode()
    return data


def verify(archive, data):
    names = sorted(data)
    with ZipFile(archive) as kit:
        if kit.namelist() != names:
            raise ValueError('Missing, duplicate, extra or unordered store kit entries')
        for info in kit.infolist():
            expected = data[info.filename]
            if info.file_size != len(expected) or kit.read(info) != expected:
                raise ValueError('Store kit differs from current sources: ' + info.filename)


def write(destination, data):
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as output:
        temp = Path(output.name)
    try:
        with ZipFile(temp, 'w') as kit:
            for name, value in sorted(data.items()):
                info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                kit.writestr(info, value, compress_type=ZIP_DEFLATED, compresslevel=9)
        verify(temp, data)
        os.chmod(temp, 0o644)
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', type=Path, metavar='ZIP', help='compare ZIP with current inputs')
    args = parser.parse_args()
    try:
        data = entries(ROOT)
        if args.verify:
            verify(args.verify, data)
            print(f'Verified {len(data)} store kit entries against current inputs.')
        else:
            output = ROOT / 'artifacts/happy-harmony-store-kit.zip'
            write(output, data)
            print(output)
    except (BadZipFile, OSError, ValueError, KeyError) as error:
        raise SystemExit(str(error))
