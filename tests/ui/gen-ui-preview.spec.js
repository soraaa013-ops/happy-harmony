import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';

test('published Gen UI draws an image, chart and buttons with actions bound to its version and origin Agent', async ({
  page
}) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0woAAAAASUVORK5CYII=',
    'base64'
  );
  const document = {
    genuiRender: 1,
    root: 'root',
    elements: {
      root: {
        type: 'box',
        props: { role: 'card' },
        children: ['heading', 'img', 'stats', 'act', 'secret', 'unknown']
      },
      heading: { type: 'text', props: { spans: [{ text: 'Daily report', strong: true }] } },
      img: { type: 'image', props: { file: 'image.png', alt: 'One pixel' } },
      stats: {
        type: 'plot',
        props: {
          kind: 'line',
          x: ['A', 'B'],
          y: { min: 0, max: 2, ticks: [{ value: 0, label: '0' }] },
          series: [{ name: 'Demo', values: [0, 2], color: 1 }],
          summary: 'Daily count'
        }
      },
      act: {
        type: 'button',
        props: { label: 'Ask this Agent', action: { type: 'message', text: 'Discuss the report' } }
      },
      secret: {
        type: 'button',
        props: {
          label: 'Add demo key',
          action: {
            type: 'secret',
            secret: { id: 'demo', description: 'Demo use', variables: [{ name: 'TEST_KEY' }] }
          }
        }
      },
      unknown: { type: 'button', props: { label: 'Unavailable action', action: { type: 'future' } } }
    }
  };
  const blobs = { '.genui/render.json': Buffer.from(JSON.stringify(document)), 'image.png': png };
  const files = Object.entries(blobs).map(([path, bytes]) => ({
    path,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    mimeType: path.endsWith('.png') ? 'image/png' : 'application/json'
  }));
  const writes = [];
  await page.exposeFunction('previewFixture', async (path, opts) => {
    const base = '/v0/artifacts/report/versions/2/files/';
    if (path.startsWith(base)) return { bytes: Array.from(blobs[path.slice(base.length)]) };
    if (path === '/v0/agents/owner/bootstrap')
      return {
        agent: { id: 'owner' },
        mode: { providerId: 'test', modelId: 'test', effort: 'high', permissionMode: 'auto' }
      };
    if (path === '/v0/health') return { capabilities: { artifactSecretActions: true } };
    if (path === '/v0/secrets/demo') return { missing: true };
    if (path.endsWith('/actions') || path.endsWith('/send')) {
      writes.push([path, opts.body]);
      return {};
    }
    throw Error(path);
  });
  const fixture = await build({
    stdin: {
      contents: `
    import {openGenUiPreview} from './client/src/gen-ui-preview.js';
    window.preview=()=>openGenUiPreview({async request(path,opts){const val=await window.previewFixture(path,opts);if(val.missing)throw Object.assign(Error('Missing'),{status:404});return val.bytes?Uint8Array.from(val.bytes):val;}},
       '/v0/artifacts/report/versions/2/files',${JSON.stringify({ title: 'Demo', createdBy: { kind: 'agent', agentId: 'owner' }, files })});
  `,
      resolveDir: process.cwd()
    },
    bundle: true,
    write: false,
    target: 'es2020'
  });
  await page.route('**/genui-fixture', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<script src="/genui-fixture.js"></script>' })
  );
  await page.route('**/genui-fixture.js', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: fixture.outputFiles[0].text })
  );
  await page.goto('/genui-fixture');
  await page.evaluate(() => window.preview());
  const card = page.getByRole('dialog').last();
  await expect(card.getByText('Daily report')).toBeVisible();
  await expect(card.getByRole('img', { name: 'One pixel' })).toHaveJSProperty('naturalWidth', 1);
  await expect(card.getByRole('img', { name: 'Daily count' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Unavailable action' })).toBeDisabled();
  await card.getByRole('button', { name: 'Ask this Agent' }).click();
  await expect(card.getByText('消息已发送')).toBeVisible();
  await card.getByRole('button', { name: 'Add demo key' }).click();
  const form = page.getByRole('dialog').last();
  await form.getByLabel('TEST_KEY').fill('synthetic-fixture');
  await form.getByRole('button', { name: '保存并授权' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(writes[0][0]).toBe('/v0/agents/owner/send');
  expect(writes[0][1].text).toBe('Discuss the report');
  expect(writes[1][0]).toBe('/v0/artifacts/report/versions/2/actions');
  expect(writes[1][1].element).toBe('secret');
  expect(writes[1][1].secret.environment).toEqual({ TEST_KEY: 'synthetic-fixture' });
});
