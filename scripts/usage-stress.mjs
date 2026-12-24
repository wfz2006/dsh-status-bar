// Real-usage stress: the app talks to a FakeHost over the same authenticated
// HTTP/WS contract as DSH, while many sessions stream tools, todos, notes,
// assistant chunks, approvals and questions; the user keeps changing views.
// Run: node scripts/usage-stress.mjs   (tune with STRESS_* env variables)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from '@playwright/test';
import { FakeHost } from '../tests/helpers/dsh-host.ts';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
process.chdir(repo);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const round1 = value => Math.round(value * 10) / 10;

const CFG = {
  sessions: Number(process.env.STRESS_SESSIONS ?? 90),
  busy: Number(process.env.STRESS_BUSY ?? 8),
  reviewers: 2,
  steadyMs: Number(process.env.STRESS_STEADY_MS ?? 20000),
  burstEvents: Number(process.env.STRESS_BURST_EVENTS ?? 4000),
  queueApprovals: Number(process.env.STRESS_QUEUE_APPROVALS ?? 20),
};
const output = resolve(process.env.GLASS_STRESS_REPORT ?? 'reports/usage-stress');
await mkdir(output, { recursive: true });

const report = { startedAt: new Date().toISOString(), config: CFG, phases: {}, metrics: {}, errors: { page: [], console: [], mainStderr: [] }, outcome: 'RUNNING' };

function summarize(values) {
  if (!values.length) return { count: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = q => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return { count: sorted.length, avg: round1(sorted.reduce((a, b) => a + b, 0) / sorted.length), p50: round1(at(0.5)), p95: round1(at(0.95)), max: round1(sorted.at(-1)) };
}

const TITLES = [
  '重构支付网关的幂等重试逻辑并补充回归测试',
  '把设置页的开关状态保存到本地偏好',
  '修复长标题在窄窗口下的换行与截断',
  '接入新的通知音效并核对资源占用',
  '排查详情列表在极长命令下的滚动性能',
  '整理鲸鱼水池三种排版的键盘可达性',
  '核对审批队列在并发请求下的回执顺序',
  '检查断线重连后的会话选择与草稿恢复',
  '优化大量会话列表轮询时的内存占用',
  '补齐 Windows 高 DPI 下的窗口边界回归',
];
const seedTodos = index => [
  { content: `核对任务 ${index} 的输入与约束`, status: 'completed' },
  { content: `实现任务 ${index} 的核心改动`, status: 'in_progress' },
  { content: `为任务 ${index} 补充自动化验证`, status: 'pending' },
];
const stepTodos = (sessionId, step) => [
  { content: `${sessionId} 检查输入`, status: 'completed' },
  { content: `${sessionId} 运行验证 #${step}`, status: step % 2 ? 'in_progress' : 'completed' },
  { content: `${sessionId} 汇总结果`, status: 'pending' },
];

const host = new FakeHost();
const busyIds = Array.from({ length: CFG.busy }, (_, i) => `work-${String(i + 1).padStart(2, '0')}`);
const reviewIds = ['review-01', 'review-02'].slice(0, CFG.reviewers);
const liveIds = [...busyIds, ...reviewIds];
const coldCount = Math.max(0, CFG.sessions - liveIds.length);
const coldIds = Array.from({ length: coldCount }, (_, i) => `cold-${String(i + 1).padStart(2, '0')}`);
host.sessions = [
  ...liveIds.map((sessionId, i) => ({ sessionId, cwd: `D:\\work\\${sessionId}`, running: true, agentAvailable: true,
    title: TITLES[i % TITLES.length], todos: seedTodos(i + 1),
    stats: { tokenUsage: { uncachedInputTokens: 2000 + i * 511, cacheReadTokens: 400000 + i * 1000, cacheWriteTokens: 0, outputTokens: 8000 + i * 130 },
      contextPressure: { projectedTokens: 40000 + i * 1200, contextWindow: 1048576 } } })),
  ...coldIds.map((sessionId, i) => ({ sessionId, cwd: `D:\\work\\${sessionId}`, running: false, agentAvailable: false,
    title: `${TITLES[(i + 5) % TITLES.length]}（归档）`, todos: seedTodos(i + 50) })),
];
const seedTodosById = new Map(host.sessions.map(seed => [seed.sessionId, seed.todos]));
const seqById = new Map();
const nextSeq = id => { const next = (seqById.get(id) ?? 0) + 1; seqById.set(id, next); return next; };

let app;
let page;

async function getState() { return page.evaluate(() => window.glass.getState()); }
async function getSource() { return page.evaluate(() => window.glass.getSourceState()); }
async function waitFor(check, timeoutMs, label, intervalMs = 25) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}`);
    await sleep(intervalMs);
  }
}
async function memorySnapshot() {
  const processes = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().map(item => ({ type: item.type, pid: item.pid,
    workingSetKB: item.memory.workingSetSize, peakWorkingSetKB: item.memory.peakWorkingSetSize, privateKB: item.memory.privateBytes })));
  const byType = {}; let totalKB = 0; let peakKB = 0;
  for (const item of processes) { byType[item.type] = (byType[item.type] ?? 0) + item.workingSetKB; totalKB += item.workingSetKB; peakKB += item.peakWorkingSetKB; }
  let heap = null;
  try { heap = await page.evaluate(() => performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1) } : null); } catch { /* heap metric unavailable */ }
  return { processes: processes.length, totalWorkingSetMB: +(totalKB / 1024).toFixed(1), totalPeakWorkingSetMB: +(peakKB / 1024).toFixed(1),
    byTypeMB: Object.fromEntries(Object.entries(byType).map(([kind, value]) => [kind, +(value / 1024).toFixed(1)])), rendererHeap: heap };
}
async function stateLatency(samples) {
  const times = [];
  for (let i = 0; i < samples; i++) {
    const started = performance.now();
    await page.evaluate(() => window.glass.getState().then(state => Object.keys(state.sessions).length));
    times.push(performance.now() - started);
  }
  return summarize(times);
}
async function settleView() {
  await waitFor(async () => (await page.evaluate(() => window.glass.getWindowState())).morphing === null, 5000, 'window morph settled');
  await sleep(250);
}

let approvalCounter = 0;
const approvalOutcomes = [];
async function respondToApproval(sessionId, callId, tag) {
  const approval = await waitFor(async () => {
    const state = await getState();
    return state.approvals.find(item => item.sessionId === sessionId && item.callId === callId && item.status === 'pending' && item.actionable);
  }, 15000, `approval actionable ${tag}`);
  const outcome = approvalCounter++ % 2 === 0 ? 'allowed-once' : 'rejected';
  const identity = { runtimeId: approval.runtimeId, sourceEpoch: approval.sourceEpoch, sessionId: approval.sessionId, requestId: approval.requestId };
  await page.evaluate(([target, decision]) => window.glass.respondApproval(target, decision), [identity, outcome]);
  await waitFor(async () => {
    const state = await getState();
    const item = state.approvals.find(entry => entry.sessionId === sessionId && entry.requestId === approval.requestId);
    return item && item.status === outcome;
  }, 5000, `approval ${tag} settled as ${outcome}`);
  approvalOutcomes.push({ tag, outcome, requestId: approval.requestId });
}

const questionRecords = [];
async function askWaterfallQuestion(sessionId, callId) {
  host.waterfall({ eventId: `qevt-${callId}`, agentId: sessionId, event: 'user-questions/request', request: {
    questions: [{ id: 'q1', question: '要继续执行下一步吗？', options: [{ label: '继续' }, { label: '停止' }] }], wait: { callId } } });
  const requestId = `question:${callId}`;
  const question = await waitFor(async () => {
    const state = await getState();
    return state.questions.find(q => q.sessionId === sessionId && q.requestId === requestId && q.status === 'pending' && q.actionable);
  }, 10000, `question actionable ${callId}`);
  const answer = questionRecords.length % 2 === 0 ? '继续' : '停止';
  const identity = { runtimeId: question.runtimeId, sourceEpoch: question.sourceEpoch, sessionId: question.sessionId, requestId: question.requestId };
  await page.evaluate(([target, value]) => window.glass.respondQuestion(target, [{ questionId: 'q1', values: [value] }]), [identity, answer]);
  await waitFor(async () => {
    const state = await getState();
    const item = state.questions.find(entry => entry.sessionId === sessionId && entry.requestId === requestId);
    return item && item.status === 'answered';
  }, 8000, `question answered ${callId}`);
  questionRecords.push({ kind: 'waterfall', callId, answer });
}
async function askProjectionQuestion(sessionId, callId) {
  const requestId = `question:${callId}`;
  host.control({ type: 'projection', sessionId, key: 'userQuestions', value: { active: [{
    callId, questions: [{ id: 'q1', question: '仍在等待结果，要继续等待吗？', options: [{ label: '继续' }] }] }], settled: [] } });
  const question = await waitFor(async () => {
    const state = await getState();
    return state.questions.find(q => q.sessionId === sessionId && q.requestId === requestId && q.status === 'pending' && q.actionable);
  }, 8000, `continued question actionable ${callId}`);
  const identity = { runtimeId: question.runtimeId, sourceEpoch: question.sourceEpoch, sessionId: question.sessionId, requestId: question.requestId };
  await page.evaluate(target => window.glass.respondQuestion(target, [{ questionId: 'q1', values: ['继续'] }]), identity);
  await waitFor(async () => {
    const state = await getState();
    const item = state.questions.find(entry => entry.sessionId === sessionId && entry.requestId === requestId);
    return item && item.status === 'answered';
  }, 8000, `continued question answered ${callId}`);
  host.control({ type: 'projection', sessionId, key: 'userQuestions', value: { active: [], settled: [{ callId }] } });
  questionRecords.push({ kind: 'continued', callId });
}

const expectedTodos = new Map();
async function busyLoop(sessionId, index, deadline) {
  let turn = 0;
  let step = 0;
  while (Date.now() < deadline) {
    turn += 1;
    host.audit(sessionId, { type: 'turn/start', seq: nextSeq(sessionId), data: { turn } });
    for (let s = 0; s < 3; s++) {
      step += 1;
      const callId = `call-${sessionId}-${step}`;
      host.audit(sessionId, { type: 'tool/call', seq: nextSeq(sessionId), data: { callId, name: 'bash', arguments: JSON.stringify({ command: `npm test -- --shard ${step}` }) } });
      host.audit(sessionId, { type: 'todo/write', seq: nextSeq(sessionId), data: { todos: stepTodos(sessionId, step) } });
      if (s === 0 && (turn + index) % 3 === 0) {
        host.waterfall({ eventId: `wrev-${sessionId}-${turn}`, agentId: sessionId, event: 'approval/request', request: {
          toolName: 'bash', callId, reason: `需要确认：运行测试 #${step}`, displayReason: `需要确认：运行测试 #${step}` } });
        await respondToApproval(sessionId, callId, `${sessionId}-turn-${turn}`);
      }
      host.audit(sessionId, { type: 'tool/result', seq: nextSeq(sessionId), data: { message: { role: 'tool', toolCallId: callId, isError: false, content: [{ type: 'text', text: 'ok' }] } } });
      if (step % 2 === 0) {
        const attemptId = `att-${sessionId}-${step}`;
        host.assistant(sessionId, { revision: 1, type: 'start', attemptId, turn, step, startedAfterSeq: nextSeq(sessionId) });
        host.assistant(sessionId, { revision: 2, type: 'chunk', attemptId, index: 0, chunk: { type: 'text-delta', index: 0, text: `正在整理第 ${step} 步的结果` } });
        host.assistant(sessionId, { revision: 3, type: 'chunk', attemptId, index: 1, chunk: { type: 'reasoning-delta', index: 1, text: '核对测试输出与预期' } });
        host.assistant(sessionId, { revision: 4, type: 'end', attemptId });
      }
      host.audit(sessionId, { type: 'assistant/message', seq: nextSeq(sessionId), data: { turn, step, message: { content: [{ type: 'text', text: `第 ${step} 步完成：本地测试通过，继续下一步。` }] } } });
      await sleep(90 + (index % 3) * 30);
    }
    const finalTodos = [{ content: `${sessionId} 本轮收尾检查`, status: 'completed' }, { content: `${sessionId} 归档验证结果`, status: 'completed' }];
    host.audit(sessionId, { type: 'todo/write', seq: nextSeq(sessionId), data: { todos: finalTodos } });
    expectedTodos.set(sessionId, finalTodos);
    host.audit(sessionId, { type: 'turn/end', seq: nextSeq(sessionId), data: { reason: { kind: 'completed' } } });
    await sleep(120 + (index % 2) * 60);
  }
}
async function reviewerLoop(sessionId, index, deadline) {
  let round = 0;
  while (Date.now() < deadline) {
    round += 1;
    const callId = `review-${sessionId}-${round}`;
    host.audit(sessionId, { type: 'tool/call', seq: nextSeq(sessionId), data: { callId, name: 'bash', arguments: JSON.stringify({ command: `npm run review -- --case ${round}` }) } });
    host.waterfall({ eventId: `rev-${sessionId}-${round}`, agentId: sessionId, event: 'approval/request', request: {
      toolName: 'bash', callId, reason: `需要确认：运行审查脚本 #${round}`, displayReason: `需要确认：运行审查脚本 #${round}` } });
    await respondToApproval(sessionId, callId, `review-${sessionId}-${round}`);
    host.audit(sessionId, { type: 'tool/result', seq: nextSeq(sessionId), data: { message: { role: 'tool', toolCallId: callId, isError: false, content: [{ type: 'text', text: 'review ok' }] } } });
    if (round % 2 === 0) await askWaterfallQuestion(sessionId, `q-${sessionId}-${round}`);
    else await askProjectionQuestion(sessionId, `cont-${sessionId}-${round}`);
    await sleep(350 + index * 250);
  }
}

const uiLatencies = [];
const uiErrors = [];
let uiActions = 0;
let uiStop = false;
async function uiLoop(deadline) {
  const sequence = ['overview', 'details', 'collapse'];
  let cursor = 0;
  while (!uiStop && Date.now() < deadline) {
    const action = sequence[cursor++ % sequence.length];
    try {
      const started = performance.now();
      await page.evaluate(name => window.glass.windowAction(name), action);
      uiLatencies.push(performance.now() - started);
      uiActions += 1;
      if (uiActions % 5 === 0) await page.evaluate(id => window.glass.selectSession(id), liveIds[(uiActions / 5) % liveIds.length]);
    } catch (error) { uiErrors.push(String(error).slice(0, 200)); }
    await sleep(500);
  }
}

try {
  await host.start();

  const profile = await mkdtemp(join(tmpdir(), 'glass-stress-'));
  await writeFile(join(profile, 'glass-ui.json'), JSON.stringify({ version: 2, announcements: ['whale-pool-v1'], settings: { sound: false } }));
  const appDir = resolve('apps/desktop');
  const env = { ...process.env, GLASS_USER_DATA_DIR: profile, GLASS_SMOKE: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: createRequire(resolve(appDir, 'package.json'))('electron'), args: [appDir, `--dsh-link=${host.link()}`], env });
  app.process().stderr?.on('data', chunk => { const text = String(chunk).trim(); if (text && /error|exception/i.test(text) && !/Debugger|DEP0190/.test(text)) report.errors.mainStderr.push(text.slice(0, 300)); });
  page = await app.firstWindow();
  page.on('pageerror', error => report.errors.page.push(String(error).slice(0, 300)));
  page.on('console', message => { if (message.type() === 'error') report.errors.console.push(message.text().slice(0, 300)); });
  await page.locator('main').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => window.glass.getSourceState().then(state => state.mode === 'dsh' && state.connection === 'connected'), null, { timeout: 20000 });
  await waitFor(async () => Object.keys((await getState()).sessions).length === CFG.sessions, 15000, 'initial sessions');

  report.metrics.baseline = { memory: await memorySnapshot(), ipc: await stateLatency(20) };
  console.log('baseline', JSON.stringify(report.metrics.baseline));

  // 1. steady load
  const steadyStart = Date.now();
  const steadyDeadline = steadyStart + CFG.steadyMs;
  uiStop = false;
  const loops = [...busyIds.map((id, i) => busyLoop(id, i, steadyDeadline)), ...reviewIds.map((id, i) => reviewerLoop(id, i, steadyDeadline))];
  const uiRun = uiLoop(steadyDeadline);
  await Promise.all(loops);
  uiStop = true;
  await uiRun;
  await waitFor(async () => {
    const state = await getState();
    return busyIds.every(id => { const session = state.sessions[id]; const expected = expectedTodos.get(id); return session && expected && JSON.stringify(session.todos) === JSON.stringify(expected) && session.agentStatus === 'idle'; });
  }, 15000, 'steady state sync');
  const steadyState = await getState();
  assert.equal(steadyState.approvals.filter(item => item.status === 'pending').length, 0, 'all steady approvals settled');
  assert.equal(steadyState.questions.filter(item => item.status === 'pending').length, 0, 'all steady questions settled');
  assert.equal(uiErrors.length, 0, 'UI actions during steady load succeed: ' + uiErrors[0]);
  report.phases.steady = {
    durationMs: Date.now() - steadyStart,
    approvalsAnswered: approvalOutcomes.length,
    allowedOnce: approvalOutcomes.filter(item => item.outcome === 'allowed-once').length,
    rejected: approvalOutcomes.filter(item => item.outcome === 'rejected').length,
    questionsAnswered: questionRecords.length,
    waterfallQuestions: questionRecords.filter(item => item.kind === 'waterfall').length,
    continuedQuestions: questionRecords.filter(item => item.kind === 'continued').length,
    notesCapped: Object.values(steadyState.sessions).every(session => (session.notes ?? []).length <= 60),
    activitiesCapped: Object.values(steadyState.sessions).every(session => (session.activities ?? []).length <= 100),
  };
  report.metrics.afterSteady = { memory: await memorySnapshot(), ipc: await stateLatency(15), uiActions, uiLatencyMs: summarize(uiLatencies) };
  await page.evaluate(() => window.glass.windowAction('details'));
  await settleView();
  await page.screenshot({ path: join(output, 'steady-expanded.png') });
  console.log('steady', JSON.stringify(report.phases.steady));

  // 2. peak approval queue
  for (let i = 0; i < CFG.queueApprovals; i++) {
    const sessionId = reviewIds[i % reviewIds.length];
    const callId = `queue-call-${i}`;
    host.audit(sessionId, { type: 'tool/call', seq: nextSeq(sessionId), data: { callId, name: 'bash', arguments: JSON.stringify({ command: `npm run queue-check -- ${i}` }) } });
    host.waterfall({ eventId: `queue-evt-${i}`, agentId: sessionId, event: 'approval/request', request: {
      toolName: 'bash', callId, reason: `批量待确认 · 第 ${i + 1} 项`, displayReason: `批量待确认 · 第 ${i + 1} 项` } });
  }
  await waitFor(async () => {
    const state = await getState();
    return state.approvals.filter(item => item.status === 'pending' && item.actionable && item.requestId.startsWith('audit:asked:queue-evt-')).length >= CFG.queueApprovals;
  }, 15000, 'peak approval queue');
  await page.evaluate(id => window.glass.selectSession(id), reviewIds[0]);
  await waitFor(async () => (await getState()).selectedSession === reviewIds[0], 5000, 'review session selected');
  const openStarted = performance.now();
  await page.evaluate(() => window.glass.windowAction('approval'));
  await page.locator('.approval-footer').waitFor({ state: 'visible', timeout: 5000 });
  const approvalViewMs = round1(performance.now() - openStarted);
  await settleView();
  const footerGeometry = await page.evaluate(() => {
    const view = document.querySelector('.approval-view')?.getBoundingClientRect();
    const buttons = document.querySelector('.decision-buttons')?.getBoundingClientRect();
    return view && buttons ? { viewBottom: Math.round(view.bottom), buttonsBottom: Math.round(buttons.bottom) } : null;
  });
  assert.ok(footerGeometry && footerGeometry.buttonsBottom <= footerGeometry.viewBottom - 3, 'decision buttons stay inside the approval view under queue + receipts');
  await page.screenshot({ path: join(output, 'peak-approval-queue.png') });
  const queueState = await getState();
  const pendingQueue = queueState.approvals.filter(item => item.status === 'pending' && item.actionable && item.requestId.startsWith('audit:asked:queue-evt-'));
  report.phases.peakQueue = { created: pendingQueue.length, approvalViewMs };
  const half = pendingQueue.slice(0, Math.floor(pendingQueue.length / 2));
  for (const [index, approval] of half.entries()) {
    const identity = { runtimeId: approval.runtimeId, sourceEpoch: approval.sourceEpoch, sessionId: approval.sessionId, requestId: approval.requestId };
    await page.evaluate(([target, outcome]) => window.glass.respondApproval(target, outcome), [identity, index % 2 ? 'rejected' : 'allowed-once']);
  }
  await waitFor(async () => {
    const state = await getState();
    return state.approvals.filter(item => item.status === 'pending' && item.requestId.startsWith('audit:asked:queue-evt-')).length === pendingQueue.length - half.length;
  }, 8000, 'half of the approval queue settled');
  console.log('peakQueue', JSON.stringify(report.phases.peakQueue));

  // 3. burst: 4000 durable events as fast as the socket accepts them
  await page.evaluate(() => {
    window.__stressRaf = [];
    let last = performance.now();
    let running = true;
    window.__stressRafStop = () => { running = false; };
    const tick = now => { window.__stressRaf.push(now - last); last = now; if (running) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const perSession = Math.floor(CFG.burstEvents / busyIds.length);
  const burst = [];
  const burstFinalTodos = new Map();
  const burstFinalNote = new Map();
  for (const sessionId of busyIds) {
    let pendingCall = null;
    for (let k = 1; k <= perSession - 2; k++) {
      const bucket = k % 10;
      if (bucket === 5 || bucket === 9) {
        pendingCall = `bc-${sessionId}-${k}`;
        burst.push({ id: sessionId, event: { type: 'tool/call', seq: nextSeq(sessionId), data: { callId: pendingCall, name: 'bash', arguments: JSON.stringify({ command: `echo burst ${k}` }) } } });
      } else if (bucket === 6) {
        burst.push({ id: sessionId, event: { type: 'tool/result', seq: nextSeq(sessionId), data: { message: { role: 'tool', toolCallId: pendingCall, isError: false, content: [{ type: 'text', text: 'ok' }] } } } });
      } else if (bucket === 4 || bucket === 8) {
        burst.push({ id: sessionId, event: { type: 'todo/write', seq: nextSeq(sessionId), data: { todos: [{ content: `${sessionId} 扫描 ${k}`, status: 'completed' }, { content: `${sessionId} 校验 ${k}`, status: 'in_progress' }] } } });
      } else if (bucket === 3) {
        burst.push({ id: sessionId, event: { type: 'user/message', seq: nextSeq(sessionId), data: { message: { content: [{ type: 'text', text: `压测追问 #${k}` }] } } } });
      } else {
        const tail = bucket === 7 ? '，' + '核对结果 '.repeat(12) : '';
        burst.push({ id: sessionId, event: { type: 'assistant/message', seq: nextSeq(sessionId), data: { turn: 1, step: k, message: { content: [{ type: 'text', text: `压测输出 #${k}：${sessionId} 处理完成${tail}` }] } } } });
      }
    }
    const finalTodos = [{ content: `${sessionId} 压测完成 A`, status: 'completed' }, { content: `${sessionId} 压测完成 B`, status: 'completed' }];
    const finalNote = `burst-final-${sessionId}`;
    burstFinalTodos.set(sessionId, finalTodos);
    burstFinalNote.set(sessionId, finalNote);
    burst.push({ id: sessionId, event: { type: 'todo/write', seq: nextSeq(sessionId), data: { todos: finalTodos } } });
    burst.push({ id: sessionId, event: { type: 'assistant/message', seq: nextSeq(sessionId), data: { turn: 2, step: perSession, message: { content: [{ type: 'text', text: finalNote }] } } } });
  }
  const burstStart = Date.now();
  for (const item of burst) host.audit(item.id, item.event);
  const sendMs = Date.now() - burstStart;
  let syncedAt = 0;
  await waitFor(async () => {
    const state = await getState();
    const done = busyIds.every(id => {
      const session = state.sessions[id];
      return session && JSON.stringify(session.todos) === JSON.stringify(burstFinalTodos.get(id)) && session.notes?.[0]?.text === burstFinalNote.get(id);
    });
    if (done) syncedAt = Date.now();
    return done;
  }, 40000, 'burst state sync', 30);
  const syncMs = syncedAt - burstStart;
  const raf = await page.evaluate(() => { window.__stressRafStop(); return window.__stressRaf.slice(2); });
  const burstState = await getState();
  assert.equal(Object.keys(burstState.sessions).length, CFG.sessions, 'no sessions lost after burst');
  for (const id of busyIds) {
    const session = burstState.sessions[id];
    assert.ok((session.notes ?? []).length <= 60, 'notes stay capped after burst');
    assert.ok((session.activities ?? []).length <= 100, 'activities stay capped after burst');
  }
  await page.evaluate(() => window.glass.windowAction('details'));
  await settleView();
  await page.screenshot({ path: join(output, 'peak-burst-expanded.png') });
  report.phases.burst = { events: burst.length, sendMs, syncMs, throughputPerSec: Math.round(burst.length / Math.max(syncMs, 1) * 1000),
    rafIntervalsMs: summarize(raf), stateAfterBurstLatency: await stateLatency(15) };
  report.metrics.afterBurst = { memory: await memorySnapshot() };
  console.log('burst', JSON.stringify({ ...report.phases.burst, rafIntervalsMs: summarize(raf) }));

  // 4. reconnect while traffic is flowing
  for (let k = 0; k < 120; k++) {
    const id = busyIds[k % busyIds.length];
    host.audit(id, { type: 'assistant/message', seq: nextSeq(id), data: { turn: 3, step: k, message: { content: [{ type: 'text', text: `断线前流量 #${k}` }] } } });
  }
  await sleep(30);
  const disconnectStarted = Date.now();
  await page.evaluate(() => window.glass.disconnectDSH());
  await waitFor(async () => { const source = await getSource(); return source.mode === 'dsh' && source.connection === 'disconnected'; }, 5000, 'disconnected');
  const clearedState = await getState();
  assert.equal(Object.keys(clearedState.sessions).length, 0, 'disconnect clears sessions');
  const clearedMs = Date.now() - disconnectStarted;
  const link = host.issueLink();
  const reconnectStarted = Date.now();
  await page.evaluate(url => window.glass.connectDSH(url), link);
  await waitFor(async () => { const source = await getSource(); return source.mode === 'dsh' && source.connection === 'connected'; }, 15000, 'reconnected');
  await waitFor(async () => Object.keys((await getState()).sessions).length === CFG.sessions, 10000, 'sessions after reconnect');
  const reconnectMs = Date.now() - reconnectStarted;
  const afterReconnect = await getState();
  for (const id of [busyIds[0], busyIds[1]]) {
    const actual = (afterReconnect.sessions[id].todos ?? []).map(todo => `${todo.status}:${todo.content}`);
    const expected = (seedTodosById.get(id) ?? []).map(todo => `${todo.status}:${todo.content}`);
    assert.deepEqual(actual, expected, 'todo baseline restored from control baseline after reconnect');
  }
  report.phases.reconnect = { clearedMs, reconnectMs, sessionsAfter: Object.keys(afterReconnect.sessions).length, baselineRestored: true };
  console.log('reconnect', JSON.stringify(report.phases.reconnect));

  // 5. cooldown and memory comparison
  await sleep(1500);
  const cooldown1 = { memory: await memorySnapshot(), ipc: await stateLatency(20) };
  await sleep(2500);
  const cooldown2 = { memory: await memorySnapshot(), ipc: await stateLatency(20) };
  report.metrics.cooldown = { first: cooldown1, second: cooldown2 };
  await page.evaluate(() => window.glass.windowAction('overview'));
  await settleView();
  await page.screenshot({ path: join(output, 'final-peek.png') });

  const growthMB = round1(cooldown2.memory.totalWorkingSetMB - report.metrics.baseline.memory.totalWorkingSetMB);
  report.metrics.workingSetGrowthMB = growthMB;
  report.metrics.stableAfterCooldownMB = round1(cooldown2.memory.totalWorkingSetMB - cooldown1.memory.totalWorkingSetMB);
  assert.equal(report.errors.page.length, 0, 'renderer page errors: ' + report.errors.page[0]);
  report.outcome = 'PASS';
  console.log('PASS', JSON.stringify({ growthMB, stableMB: report.metrics.stableAfterCooldownMB, baseline: report.metrics.baseline.memory.totalWorkingSetMB, final: cooldown2.memory.totalWorkingSetMB }));
} catch (error) {
  report.outcome = 'FAIL';
  report.error = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error('FAIL', report.error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'result.json'), JSON.stringify(report, null, 2));
  try { await app?.close(); } catch { /* already closed */ }
  try { await host.stop(); } catch { /* already stopped */ }
}
