// DSH starts the companion only after its runtime and authenticated Host are
// ready. Bootstrap work is cancellable and never replays a saved Host token.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRuntime, resolveInstalled, resolveAvailable } from './runtime.js';
import { createStartupStatus } from './startup-status.js';

export const name = 'dsh-status-bar-plugin';
export const inject = ['connection', 'webServer'];
const pluginRoot = fileURLToPath(new URL('../', import.meta.url));
function stamp(appDir) { try { return statSync(join(appDir, 'out', 'main', 'index.js')).mtimeMs; } catch { return 0; } }
function killChild(child) {
  if (child.exitCode !== null || child.signalCode || child.pid === undefined) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    killer.on('error', () => { try { child.kill(); } catch { /* Already gone. */ } });
  } else { try { child.kill(); } catch { /* Already gone. */ } }
}
function launchEnv() { const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; return env; }
// DSH 0.3.0-rc.5+ contributes tokenized entry URLs through this event instead
// of exposing connection.authenticatedUrl(). Older Hosts keep working below.
function authenticatedLink(ctx) {
  if (typeof ctx.connection?.authenticatedUrl === 'function') return ctx.connection.authenticatedUrl(ctx.webServer.getOrigin());
  const origin = ctx.webServer.getOrigin();
  let base = origin;
  try { base = ctx.get?.('webApp')?.getAdvertisedUrl?.() ?? origin; } catch { /* Use the listener origin. */ }
  const entries = [];
  ctx.emit(ctx.webServer, 'webserver/entry-url', base, entries);
  const root = new URL(base);
  const match = entries.find(candidate => {
    try {
      const url = new URL(candidate.url);
      return url.origin === root.origin && url.pathname === root.pathname &&
        url.searchParams.getAll('token').length === 1 && Boolean(url.searchParams.get('token'));
    } catch { return false; }
  });
  return match?.url;
}
export function apply(ctx, config = {}) {
  const children = new Set();
  const hostInstance = randomUUID();
  let timer; let watcher; let controller; let feedback;
  let attempts = 0; let bundleStamp = 0; let preparing = false; let spawning = false;
  let disposed = false; let paused = false; let failed = false;
  let commandAvailable = false;
  let target = resolveAvailable(config, pluginRoot);
  function stopClock() { clearInterval(timer); timer = undefined; }
  function closeStatus() { feedback?.close(); feedback = undefined; }
  function update(state) {
    if (disposed || paused) return;
    feedback ??= createStartupStatus(config, { retry, cancel }); feedback.update(state);
  }
  function fail(message) {
    if (disposed || paused) return;
    failed = true; stopClock();
    update({ phase: 'failed', message, received: 0, total: 0 });
  }
  function cancel() {
    if (disposed || paused) return;
    paused = true; controller?.abort(); stopClock(); closeStatus();
  }
  function retry() {
    if (disposed || preparing || spawning || children.size) return;
    failed = paused = false; attempts = 0;
    target = resolveAvailable(config, pluginRoot) ?? target;
    if (target) startClock(); else prepare();
  }
  function prepare() {
    if (preparing || target || disposed || paused || failed) return;
    preparing = true; const current = new AbortController(); controller = current;
    update({ phase: 'downloading', received: 0, total: 0, message: '首次启动需要准备桌面运行时，完成后自动打开悬浮窗。' });
    void ensureRuntime(config, pluginRoot, { signal: current.signal, onProgress: update }).then(next => {
      if (disposed || paused || current.signal.aborted || controller !== current) return;
      target = resolveInstalled({ ...config, appDir: next.appDir }, pluginRoot) ?? next; bundleStamp = stamp(target.appDir);
      update({ phase: 'launching', message: '运行时已就绪，正在连接 DSH 并打开悬浮窗。' });
      startClock();
    }, error => {
      if (!current.signal.aborted && !disposed && !paused) fail(error instanceof Error ? error.message : '运行时准备失败，请点击重试。');
    }).finally(() => { if (controller === current) { preparing = false; controller = undefined; } });
  }
  function startClock() {
    if (timer || disposed || paused || failed) return;
    timer = setInterval(tryLaunch, 250);
  }
  function startCompanion(link) {
    const args = [target.appDir, `--dsh-link=${link}`, `--launcher-pid=${process.pid}`, `--dsh-instance=${hostInstance}`];
    if (commandAvailable) args.push('--status-bar-command');
    const child = spawn(target.electron, args, { cwd: target.appDir, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: launchEnv() });
    children.add(child);
    child.on('message', message => {
      if (disposed || paused || !child.connected || message?.type !== 'dsh-status-bar:refresh-link' ||
        typeof message.id !== 'string' || !/^[0-9a-f-]{36}$/.test(message.id)) return;
      let fresh;
      try { fresh = authenticatedLink(ctx); } catch { /* Host is shutting down or not ready. */ }
      child.send({ type: 'dsh-status-bar:link', id: message.id, link: fresh }, () => {});
    });
    child.once('spawn', () => { if (disposed || paused) killChild(child); });
    child.once('error', () => children.delete(child));
    child.once('exit', () => children.delete(child));
    child.unref();
    child.channel?.unref();
    return child;
  }
  function spawnTracked(link) {
    spawning = true; stopClock();
    let spawned;
    try {
      spawned = startCompanion(link);
    } catch { spawning = false; fail('无法启动桌面运行时，请检查系统权限后重试。'); return; }
    spawned.once('error', error => {
      spawning = false;
      const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'unknown';
      fail(`桌面运行时未能启动（${code}），请检查运行时文件与权限后重试。`);
    });
    spawned.once('spawn', () => {
      spawning = false;
      if (disposed || paused) return;
      bundleStamp = stamp(target.appDir); closeStatus();
      console.info('[dsh-status-bar] Glass desktop companion launched (authenticated link redacted)');
    });
    spawned.once('exit', (code, signal) => {
      spawning = false;
      if (!disposed && !paused && !timer && !children.size && (code !== 0 || signal)) fail('悬浮窗进程意外退出。点击重试可重新启动；若仍失败，请重新安装运行时。');
    });
  }
  function tryLaunch() {
    if (disposed || paused || failed || spawning || children.size) return;
    if (!target) { prepare(); return; }
    if (++attempts > 600) { fail('DSH 本地服务尚未就绪，悬浮窗未启动。待 DSH 加载完成后点击重试。'); return; }
    let link;
    try { link = authenticatedLink(ctx); } catch { return; }
    if (typeof link !== 'string' || !/^https?:\/\//.test(link)) return;
    spawnTracked(link);
  }
  function wake(link) {
    return new Promise((resolve, reject) => {
      const spawned = startCompanion(link);
      spawned.once('spawn', () => resolve());
      spawned.once('error', reject);
    });
  }
  // The command is the recovery entry for a hidden window and for a companion
  // the user quit earlier. A running instance receives the second-instance
  // hand-off and shows itself; a missing one is launched with a fresh link.
  async function showCompanion() {
    if (disposed) return { kind: 'error', text: '插件已停用，请重启 DSH。' };
    failed = paused = false; attempts = 0;
    if (!target) {
      if (!preparing) prepare();
      return { kind: 'success', text: '正在准备桌面运行时，完成后会自动打开悬浮窗。' };
    }
    let link;
    try { link = authenticatedLink(ctx); } catch { link = undefined; }
    if (typeof link !== 'string' || !/^https?:\/\//.test(link)) return { kind: 'error', text: 'DSH 本地服务尚未就绪，请稍后再试。' };
    if (children.size) {
      try { await wake(link); return { kind: 'success', text: '已请求显示悬浮窗。' }; }
      catch { return { kind: 'error', text: '无法显示悬浮窗，请稍后重试。' }; }
    }
    if (spawning) return { kind: 'success', text: '正在打开悬浮窗。' };
    spawnTracked(link);
    return { kind: 'success', text: '正在打开悬浮窗。' };
  }
  function registerCommand() {
    if (typeof ctx.inject !== 'function') return;
    ctx.inject(['commands'], commandCtx => {
      const register = () => {
        if (disposed) return;
        const unregister = commandCtx.commands.register({
          name: 'status-bar',
          description: '显示或重新启动 DSH Status Bar 悬浮窗',
          recordInput: false,
          handler: showCompanion,
        });
        commandAvailable = true;
        return () => { commandAvailable = false; if (typeof unregister === 'function') unregister(); };
      };
      if (typeof commandCtx.effect === 'function') commandCtx.effect(register);
      else if (typeof ctx.effect === 'function') ctx.effect(register);
      else register();
    });
  }
  function stopChildren() {
    for (const child of children) killChild(child);
    children.clear();
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => () => {
    disposed = true; controller?.abort(); stopClock(); clearInterval(watcher); watcher = undefined;
    closeStatus(); stopChildren();
  });
  registerCommand();
  if (config.autoLaunch === false) return;
  if (target) startClock(); else prepare();
  if (config.autoReload !== false) {
    watcher = setInterval(() => {
      if (!target || !children.size || spawning || disposed || paused) return;
      const nextStamp = stamp(target.appDir);
      if (!nextStamp || !bundleStamp || nextStamp === bundleStamp) return;
      bundleStamp = nextStamp; stopChildren(); attempts = 0; startClock();
    }, 1500); watcher.unref();
  }
}
