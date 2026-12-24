// Isolated Profile probe only. Never registers an approval/question answerer.
export const name = 'dsh-glass-probe';
export const inject = ['sessions', 'sessionData'];
export function apply(ctx) {
  console.info('[dsh-glass-probe] loaded (observe only)');
  ctx.on('session/event', (session, event) => {
    // Never log event.data, conversation content, tool arguments or session id.
    console.info('[dsh-glass-probe] event', JSON.stringify({ type: event.type, seq: event.seq, hasSessionIdentity: typeof session.id === 'string', ...(event.type === 'todo/write' ? { todoCount: event.data.todos.length } : {}) }));
  }, { global: true });
  let timer;
  let data;
  let detach;
  let disposed = false;
  ctx.effect(() => () => {
    disposed = true;
    clearTimeout(timer);
    if (data) void Promise.resolve(data.close()).catch(() => {});
    detach?.();
    console.info('[dsh-glass-probe] disposed');
  });
  if (process.env.GLASS_PROBE_FIXTURE === '1') {
    timer = setTimeout(async () => {
      try {
        if (disposed) return;
        // Synthetic test data inside the isolated DSH_HOME only. No model/tools.
        data = await ctx.sessionData.create('glass-probe-fixture', { cwd: process.cwd() });
        if (disposed) { await data.close().catch(() => {}); return; }
        const session = ctx.sessions.prepare(data, { mode: 'create' });
        detach = ctx.sessions.enter(session);
        ctx.sessions.announce(session);
        session.append('turn/start', { turn: 1 });
        session.append('todo/write', { todos: [
          { content: 'Probe A', status: 'completed' },
          { content: 'Probe B', status: 'in_progress' },
          { content: 'Probe C', status: 'pending' },
        ] });
        session.append('todo/write', { todos: [
          { content: 'Probe A', status: 'completed' },
          { content: 'Probe C', status: 'in_progress' },
        ] });
        console.info('[dsh-glass-probe] fixture appended; not a model-driven Agent session');
      } catch (error) {
        console.error('[dsh-glass-probe] fixture failed:', error instanceof Error ? error.message : String(error));
      }
    }, 1200);
  }
}
