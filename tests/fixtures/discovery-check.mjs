import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

export async function checkDiscovery(read, agentId, messageId, marker) {
  let hit, feed;
  for (let attempt = 0; attempt < 80; attempt++) {
    const search = await read('/v0/search', { q: marker, limit: 50 });
    hit = search.results.find((item) => item.agentId === agentId && item.messageId === messageId);
    feed = await read('/v0/feed?limit=40&view=main');
    if (hit && feed.items.some((item) => !item.seenAt)) break;
    await pause(200);
  }
  assert.equal(hit?.type, 'message');
  assert.ok(hit.snippet.includes(marker));
  const entry = feed.items.find((item) => !item.seenAt);
  assert.ok(entry, '测试 Agent 的作品应产生未读活动');
  const { clusters } = await read('/v0/feed/clusters');
  const cluster = clusters.find((c) => c.kind === 'task');
  assert.ok(cluster);
  const peek = await read('/v0/feed/clusters/' + encodeURIComponent(cluster.cluster) + '?limit=20');
  assert.ok(peek.entries.length);
  if (feed.unreadByView) {
    const team = await read('/v0/feed?limit=40&view=team');
    assert.deepEqual(team.items, []);
  }
  const seen = await read('/v0/feed/seen', { subjects: [{ ...entry.subject, through: entry.cursor }] });
  assert.equal(seen.items.length, 1);
  assert.equal(seen.unread, feed.unread - 1);
  const all = await read('/v0/feed/read-all', {
    ...(feed.unreadByView ? { view: 'main' } : {}),
    through: feed.items[0].cursor
  });
  assert.equal(all.unread, 0);

  const { config } = await read('/v0/config');
  assert.ok(config.providers.codex);
  const { providers } = await read('/v0/usage');
  const status = providers.find((p) => p.providerId === 'codex');
  assert.ok(status);
  let signInStatus = 'usage';
  try {
    const { providerSignIn } = await read('/v0/providers/codex/sign-in');
    assert.ok(providerSignIn.credential);
    signInStatus = providerSignIn.credential.source;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  console.log(JSON.stringify({
    matchedMessage: hit.messageId === messageId, clusterCount: clusters.length,
    unreadBefore: feed.unread, unreadAfter: seen.unread, supportsTeamView: Boolean(feed.unreadByView),
    codexSignIn: status.signIn, signInStatus
  }));
}
