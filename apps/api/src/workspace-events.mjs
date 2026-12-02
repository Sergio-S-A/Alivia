import { createHash } from 'node:crypto';

const invalidation = 'event: workspace\ndata: {}\n\n';
const fingerprints = new WeakMap();

export function workspaceFingerprint(entry) {
  if (!fingerprints.has(entry)) {
    const value = JSON.parse(entry.json);
    // Changes outside the authorized projection do not trigger a notification.
    delete value.workspace.revision;
    delete value.workspace.generatedAt;
    delete value.presentationNow;
    fingerprints.set(entry, createHash('sha256').update(JSON.stringify(value)).digest('base64url'));
  }
  return fingerprints.get(entry);
}

const scope = (user) => JSON.stringify([user.id, user.role, user.entityId]);

export function createWorkspaceEvents({ revision, snapshot, authenticate, activeSession }) {
  const groups = new Map(),
    byUser = new Map();
  let connections = 0,
    heartbeat = 0;

  function write(res, frame) {
    if (!res.destroyed && !res.writableEnded && !res.write(frame)) res.destroy();
  }

  function notifyAndClose(res) {
    if (!res.destroyed && !res.writableEnded) res.end(invalidation);
  }

  function tick() {
    if (!groups.size) return;
    const pulse = ++heartbeat % 7 === 0;
    let current;
    try {
      current = revision();
    } catch {
      for (const group of groups.values()) for (const { res } of group.clients) notifyAndClose(res);
      return;
    }
    for (const group of groups.values()) {
      const changed = group.revision !== current;
      let user;
      for (const { req, res } of group.clients) {
        if (res.destroyed || res.writableEnded) continue;
        if (!activeSession(req)) {
          notifyAndClose(res);
          continue;
        }
        if (changed || pulse) {
          let currentUser;
          try {
            currentUser = authenticate(req);
          } catch {
            notifyAndClose(res);
            continue;
          }
          if (!currentUser || scope(currentUser) !== group.scope) {
            notifyAndClose(res);
            continue;
          }
          user ??= currentUser;
        }
        if (pulse) write(res, ': heartbeat\n\n');
      }
      if (!changed || !user) continue;
      try {
        const fingerprint = snapshot(user, group.screen, current);
        group.revision = current;
        if (fingerprint === group.fingerprint) continue;
        group.fingerprint = fingerprint;
        for (const { res } of group.clients) write(res, invalidation);
      } catch {
        // A resource can disappear or stop matching the user's selected context.
        for (const { res } of group.clients) notifyAndClose(res);
      }
    }
  }

  const timer = setInterval(tick, 3000);
  timer.unref();

  function subscribe(req, res, user, screen) {
    const authority = scope(user),
      key = JSON.stringify([authority, screen.pathname, screen.search]);
    const count = byUser.get(user.id) ?? 0;
    let group = groups.get(key);
    if (connections >= 192 || count >= 4 || (!group && groups.size >= 48)) return false;
    if (!group) {
      const current = revision();
      group = {
        scope: authority,
        screen,
        revision: current,
        fingerprint: snapshot(user, screen, current),
        clients: new Set(),
      };
      groups.set(key, group);
    }
    const client = { req, res };
    group.clients.add(client);
    connections++;
    byUser.set(user.id, count + 1);
    res.once('close', () => {
      group.clients.delete(client);
      if (!group.clients.size) groups.delete(key);
      connections--;
      const left = byUser.get(user.id) - 1;
      if (left) byUser.set(user.id, left);
      else byUser.delete(user.id);
    });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
      Vary: 'Cookie',
    });
    write(res, ': connected\n\n');
    return true;
  }

  return {
    subscribe,
    close() {
      clearInterval(timer);
      for (const group of groups.values()) for (const { res } of group.clients) res.end();
    },
  };
}
