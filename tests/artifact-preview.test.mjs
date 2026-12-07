import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { openArtifactPreview } from '../client/src/artifact-preview.js';

const base = '/v0/artifacts/demo/versions/1/files';
function fixture() {
  const html = Buffer.from('<script src="assets/demo app.js"></script>');
  const script = Buffer.alloc(270000, 65);
  const resources = new Map([
    ['index.html', html],
    ['assets/demo app.js', script]
  ]);
  const manifest = {
    entry: { path: 'index.html' },
    files: Array.from(resources, ([path, data]) => ({
      path,
      size: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
      mimeType: path.endsWith('.html') ? 'text/html' : 'text/javascript'
    }))
  };
  const events = [];
  const bridge = {
    previewBegin(id, title, entry) {
      events.push(['begin', id, title, entry]);
    },
    previewPut(id, path, mime, offset, data) {
      events.push(['put', path, offset, Buffer.from(data, 'base64').length]);
    },
    previewOpen(id) {
      events.push(['open', id]);
    },
    previewCancel(id) {
      events.push(['cancel', id]);
    }
  };
  const agent = {
    async request(url, options) {
      assert.ok(url.startsWith(base + '/'));
      assert.equal(options.responseType, 'bytes');
      const data = resources.get(decodeURIComponent(url.slice(base.length + 1)));
      if (!options.headers) return data;
      const range = /^bytes=(\d+)-(\d+)$/.exec(options.headers.Range);
      return data.subarray(+range[1], +range[2] + 1);
    }
  };
  return { agent, manifest, events, bridge };
}

test('stages immutable version assets with verified hashes and bounded reads', async () => {
  const { agent, manifest, events, bridge } = fixture();
  await openArtifactPreview(agent, base, manifest, () => true, bridge);
  const id = events[0][1];
  assert.match(id, /^[\w-]{16}$/);
  assert.deepEqual(events, [
    ['begin', id, '应用预览', 'index.html'],
    ['put', 'index.html', 0, manifest.files[0].size],
    ['put', 'assets/demo app.js', 0, 262144],
    ['put', 'assets/demo app.js', 262144, 7856],
    ['open', id]
  ]);
});

test('cancels incomplete resources on corruption or navigation', async () => {
  for (const kind of ['corrupt', 'stale']) {
    const { agent, manifest, events, bridge } = fixture();
    if (kind === 'corrupt') manifest.files[0].sha256 = '1'.repeat(64);
    await assert.rejects(
      openArtifactPreview(
        agent,
        base,
        manifest,
        () => kind !== 'stale' || !events.some(([type]) => type === 'put'),
        bridge
      ),
      kind === 'corrupt' ? /校验/ : /取消/
    );
    assert.equal(events.at(-1)[0], 'cancel');
    assert.ok(!events.some(([type]) => type === 'open'));
  }
});

test('rejects undeclared sources and invalid file manifests before staging', async () => {
  for (const invalid of ['origin', 'unpinned', 'traversal', 'duplicate', 'mime']) {
    const { agent, manifest, events, bridge } = fixture();
    const source =
      invalid === 'origin'
        ? 'https://outside.invalid/file'
        : invalid === 'unpinned'
          ? base.replace('/1/', '/latest/')
          : base;
    if (invalid === 'traversal') manifest.files[1].path = '../demo.js';
    if (invalid === 'duplicate') manifest.files.push(manifest.files[1]);
    if (invalid === 'mime') manifest.files[0].mimeType = 'text/plain';
    await assert.rejects(openArtifactPreview(agent, source, manifest, () => true, bridge));
    assert.deepEqual(events, []);
  }
});
