/**
 * Profile game startup through full UI flow
 * Captures Chrome DevTools CPU profile and converts to analyzable format
 */

import puppeteer from 'puppeteer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const PLAYER_COUNT = parseInt(process.env.PLAYERS || '2', 10);
const BASE_URL = `http://localhost:${PORT}`;
const delay = ms => new Promise(r => setTimeout(r, ms));

async function profileStartup() {
  console.log(`Profiling ${PLAYER_COUNT}-player startup flow...`);

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--enable-precise-memory-info', '--enable-gpu-rasterization']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });

  // Start CPU profiling
  const client = await page.target().createCDPSession();
  await client.send('Profiler.enable');
  await client.send('Profiler.start');

  const startTime = Date.now();
  const timings = {};

  // Navigate to game
  console.log('Loading page...');
  timings.pageLoadStart = Date.now() - startTime;
  await page.goto(`${BASE_URL}/?perf=1&quality=low`, { waitUntil: 'domcontentloaded' });
  timings.domContentLoaded = Date.now() - startTime;

  // Wait for engine with debug
  console.log('Waiting for engine...');
  page.on('console', msg => console.log('PAGE:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

  try {
    await page.waitForFunction(() => window.__ENGINE__, { timeout: 30000 });
    timings.engineReady = Date.now() - startTime;
  } catch (e) {
    console.log('Engine timeout, checking page state...');
    const state = await page.evaluate(() => ({
      hasEngine: !!window.__ENGINE__,
      url: window.location.href,
      bodyLen: document.body.innerHTML.length
    }));
    console.log('Page state:', state);
    throw e;
  }

  // Click appropriate player mode button
  const buttonLabels = {
    1: 'Solo Knight',
    2: 'Battle Duo',
    3: 'Trinity',
    4: 'Full Squad'
  };
  const targetLabel = buttonLabels[PLAYER_COUNT] || 'Solo Knight';
  console.log(`Starting ${PLAYER_COUNT}-player game via UI (clicking "${targetLabel}")...`);
  await page.evaluate((label) => {
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      if (btn.textContent.includes(label)) {
        btn.click();
        break;
      }
    }
  }, targetLabel);
  timings.menuClicked = Date.now() - startTime;

  // Focus the page to ensure keyboard events work
  await page.bringToFront();
  await page.click('body');
  await delay(200);

  // Join lobby - P1 uses Enter, P2 uses Slash
  await delay(500);
  console.log('Joining P1...');
  await page.keyboard.press('Enter'); // P1 joins
  await delay(300);

  // Log DOM state after P1 join
  const afterP1 = await page.evaluate(() => {
    return {
      state: window.__ENGINE__?.state,
      bodyText: document.body.innerText.substring(0, 200)
    };
  });
  console.log('After P1 join:', afterP1.state, 'Body:', afterP1.bodyText.replace(/\n/g, ' ').substring(0, 100));

  if (PLAYER_COUNT >= 2) {
    console.log('Joining P2 with synthetic / key...');
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', bubbles: true }));
    });
    await delay(300);

    // Log after P2 join attempt
    const afterP2 = await page.evaluate(() => {
      return {
        state: window.__ENGINE__?.state,
        bodyText: document.body.innerText.substring(0, 400)
      };
    });
    console.log('After P2 join attempt:', afterP2.bodyText.replace(/\n/g, ' ').substring(0, 200));
  }
  timings.lobbyJoined = Date.now() - startTime;

  // Check if we need to proceed to character select
  const stateAfterLobby = await page.evaluate(() => window.__ENGINE__?.state);
  console.log('State after lobby:', stateAfterLobby);

  // Proceed to character select
  await page.keyboard.press('Enter');
  await delay(500);
  timings.characterSelectStart = Date.now() - startTime;

  // Use test helpers to start game directly from character select
  console.log('Using test helpers to start game with characters...');
  const characters = PLAYER_COUNT === 1 ? ['samurai'] : ['samurai', 'witch'];
  await page.evaluate((chars) => {
    if (window.__TEST_HELPERS__?.startWithSelections) {
      window.__TEST_HELPERS__.startWithSelections(chars);
    } else {
      console.error('Test helpers not available');
    }
  }, characters);
  timings.charactersConfirmed = Date.now() - startTime;

  // Wait for PLAYING state
  console.log('Waiting for game to start...');

  // Debug: Log game state periodically
  const debugInterval = setInterval(async () => {
    try {
      const state = await page.evaluate(() => {
        const e = window.__ENGINE__;
        return { state: e?.state, slots: e?.lobbySlots?.map(s => ({ joined: s.joined, inputType: s.inputType, ready: s.ready })) };
      });
      console.log('Game state:', JSON.stringify(state));
    } catch (e) {}
  }, 2000);

  try {
    await page.waitForFunction(() => {
      const e = window.__ENGINE__;
      return e && e.state === 'PLAYING';
    }, { timeout: 60000 });
    timings.gameStarted = Date.now() - startTime;
  } catch (err) {
    console.log('Timeout waiting for PLAYING state');
    timings.timeout = Date.now() - startTime;
  }
  clearInterval(debugInterval);

  // Stop profiling
  const { profile } = await client.send('Profiler.stop');

  // Get performance entries from page
  const perfEntries = await page.evaluate(() => {
    const entries = performance.getEntriesByType('measure');
    const resources = performance.getEntriesByType('resource').slice(0, 50);
    return {
      measures: entries.map(e => ({ name: e.name, duration: e.duration, startTime: e.startTime })),
      resources: resources.map(e => ({ name: e.name, duration: e.duration, startTime: e.startTime })),
      perf: window.__PERF__?.snapshot?.() || null
    };
  });

  await browser.close();

  // Save raw profile
  const outDir = path.resolve(__dirname, '..', 'test-results');
  fs.mkdirSync(outDir, { recursive: true });

  const profilePath = path.join(outDir, `startup-profile-${PLAYER_COUNT}p.cpuprofile`);
  fs.writeFileSync(profilePath, JSON.stringify(profile, null, 2));
  console.log(`\nSaved CPU profile to: ${profilePath}`);
  console.log('Open in Chrome DevTools: chrome://inspect -> Open dedicated DevTools for Node');

  // Analyze profile and create markdown report
  const report = analyzeProfile(profile, timings, perfEntries);
  const reportPath = path.join(outDir, `startup-analysis-${PLAYER_COUNT}p.md`);
  fs.writeFileSync(reportPath, report);
  console.log(`Saved analysis to: ${reportPath}`);

  // Print summary
  console.log('\n=== TIMING BREAKDOWN ===\n');
  let prev = 0;
  for (const [key, time] of Object.entries(timings)) {
    const delta = time - prev;
    console.log(`${key}: ${time}ms (+${delta}ms)`);
    prev = time;
  }

  return { timings, profile, perfEntries };
}

function analyzeProfile(profile, timings, perfEntries) {
  const nodes = profile.nodes || [];
  const samples = profile.samples || [];
  const timeDeltas = profile.timeDeltas || [];

  // Build function time map
  const funcTimes = new Map();
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  for (let i = 0; i < samples.length; i++) {
    const nodeId = samples[i];
    const delta = timeDeltas[i] || 0;
    const node = nodeMap.get(nodeId);
    if (!node) continue;

    const funcName = node.callFrame?.functionName || '(anonymous)';
    const url = node.callFrame?.url || '';
    const key = `${funcName}|${url}`;

    funcTimes.set(key, (funcTimes.get(key) || 0) + delta);
  }

  // Sort by time
  const sorted = [...funcTimes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50);

  const totalTime = timeDeltas.reduce((a, b) => a + b, 0);

  // Generate markdown
  let md = `# Startup Profile Analysis (${Object.keys(timings).includes('gameStarted') ? timings.gameStarted : timings.timeout}ms total)\n\n`;

  md += `## Timing Breakdown\n\n`;
  md += `| Phase | Time (ms) | Delta |\n`;
  md += `|-------|-----------|-------|\n`;
  let prev = 0;
  for (const [key, time] of Object.entries(timings)) {
    md += `| ${key} | ${time} | +${time - prev} |\n`;
    prev = time;
  }

  md += `\n## Top 50 Functions by CPU Time\n\n`;
  md += `| Function | File | Time (μs) | % |\n`;
  md += `|----------|------|-----------|---|\n`;

  for (const [key, time] of sorted) {
    const [func, url] = key.split('|');
    const file = url.split('/').pop() || '-';
    const pct = ((time / totalTime) * 100).toFixed(1);
    const bar = '█'.repeat(Math.min(20, Math.round(parseFloat(pct) / 5)));
    md += `| ${func.slice(0, 40)} | ${file.slice(0, 30)} | ${time} | ${pct}% ${bar} |\n`;
  }

  if (perfEntries.perf) {
    md += `\n## Engine Performance Snapshot\n\n`;
    md += '```json\n' + JSON.stringify(perfEntries.perf, null, 2).slice(0, 3000) + '\n```\n';
  }

  md += `\n## Recommendations\n\n`;

  // Find bottlenecks
  const top5 = sorted.slice(0, 5);
  for (const [key, time] of top5) {
    const [func] = key.split('|');
    const pct = ((time / totalTime) * 100).toFixed(1);
    if (parseFloat(pct) > 5) {
      md += `- **${func}** takes ${pct}% of startup time - consider optimizing or deferring\n`;
    }
  }

  return md;
}

profileStartup().catch(err => {
  console.error('Profile error:', err);
  process.exit(1);
});
