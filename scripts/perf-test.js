/**
 * E2E Performance Test for Ethereal Storm
 *
 * Run with: node scripts/perf-test.js
 * Requires: puppeteer (npm install puppeteer)
 *
 * This test:
 * 1. Launches the game in a browser
 * 2. Starts one or more player-count runs
 * 3. Simulates movement (full or smoke duration)
 * 4. Reports FPS statistics
 * 5. Fails if average FPS < 55 or min FPS < 30 on full runs
 */

import puppeteer from 'puppeteer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_DURATION_MS = 30000; // 30 seconds
const HEADLESS = process.env.PERF_HEADLESS !== 'false';
const DEFAULT_PLAYER_COUNT = parseInt(process.env.PERF_PLAYERS || '1', 10);
const RAW_PLAYER_COUNTS = process.env.PERF_PLAYER_COUNTS;
let PLAYER_COUNTS = RAW_PLAYER_COUNTS
  ? RAW_PLAYER_COUNTS.split(',').map(v => parseInt(v.trim(), 10)).filter(v => Number.isFinite(v))
  : [DEFAULT_PLAYER_COUNT];
PLAYER_COUNTS = Array.from(new Set(PLAYER_COUNTS)).filter(v => v >= 1 && v <= 4);
if (PLAYER_COUNTS.length === 0) PLAYER_COUNTS = [Math.min(Math.max(DEFAULT_PLAYER_COUNT || 1, 1), 4)];
const FULL_RUN_FOR_ALL = process.env.PERF_FULL_RUN_FOR_ALL === '1';
const SMOKE_DURATION_MS = parseInt(process.env.PERF_SMOKE_MS || '5000', 10);
// Lower thresholds for headless (no GPU) vs headed (real browser)
const MIN_AVG_FPS = HEADLESS ? 30 : 55;
const MIN_FPS_THRESHOLD = HEADLESS ? 20 : 30;
const MAX_STARTUP_MS = 5000; // Target: 5 seconds or less to start game
const PORT = process.env.PERF_TEST_PORT || process.env.PORT || 3001;
const BASE_URL = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const CHARACTERS = ['samurai', 'witch', 'ninja', 'paladin'];
const INPUT_TYPES = ['KEYBOARD_WASD', 'KEYBOARD_ARROWS', 'GAMEPAD', 'GAMEPAD'];

function buildSelections(playerCount) {
  const selections = [];
  for (let i = 0; i < playerCount; i++) {
    selections.push({
      slotIndex: i,
      characterId: CHARACTERS[i] || CHARACTERS[0],
      controllerId: i,
      inputType: INPUT_TYPES[i] || INPUT_TYPES[0]
    });
  }
  return selections;
}

async function startGame(page, playerCount) {
  const startTime = Date.now();
  const selections = buildSelections(playerCount);
  await page.evaluate(async (selectionsPayload) => {
    const engine = window.__ENGINE__;
    if (!engine) return;
    if (engine.state !== 'MENU') {
      await engine.reset();
    }
    window.__GAME_FPS_SAMPLES__ = [];
    window.__GAME_FPS__ = 0;
    engine.startWithCharacters(selectionsPayload);
  }, selections);

  await page.waitForFunction((pc) => {
    const e = window.__ENGINE__;
    if (!e) return false;
    const count = e.players ? e.players.length : (e.getPlayerCount ? e.getPlayerCount() : 0);
    return e.state === 'PLAYING' && count === pc;
  }, { timeout: 15000 }, playerCount);

  return Date.now() - startTime;
}

async function runMovementSimulation(page, durationMs) {
  let movementInterval;
  movementInterval = setInterval(async () => {
    const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    const randomKey = keys[Math.floor(Math.random() * keys.length)];
    await page.keyboard.down(randomKey);
    await sleep(100 + Math.random() * 200);
    await page.keyboard.up(randomKey);
  }, 300);
  await sleep(durationMs);
  clearInterval(movementInterval);
}

function summarizePerf(summary, top = 5) {
  if (!summary || !summary.items) return null;
  const byTotal = [...summary.items].sort((a, b) => b.total - a.total).slice(0, top);
  const byMax = [...summary.items].sort((a, b) => b.max - a.max).slice(0, top);
  return { byTotal, byMax };
}

async function runPerfTest() {
  console.log('Starting E2E Performance Test...\n');

  const browser = await puppeteer.launch({
    headless: HEADLESS,
    args: [
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
      '--enable-gpu-rasterization',
      '--enable-webgl',
      '--use-gl=angle',
      '--enable-accelerated-2d-canvas',
      '--ignore-gpu-blocklist',
      '--disable-software-rasterizer',
      '--no-sandbox'
    ]
  });

  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 1920, height: 1080 });
  const logs = [];
  const errors = [];
  const jscheckSamples = [];

  page.on('console', msg => {
    logs.push({
      type: msg.type(),
      text: msg.text(),
      location: msg.location(),
      timestamp: Date.now()
    });
  });
  page.on('pageerror', err => {
    errors.push({ message: err.message, stack: err.stack, timestamp: Date.now() });
  });
  page.on('error', err => {
    errors.push({ message: err.message, stack: err.stack, timestamp: Date.now() });
  });
  page.on('requestfailed', req => {
    logs.push({
      type: 'requestfailed',
      text: `${req.failure()?.errorText || 'requestfailed'} ${req.url()}`,
      timestamp: Date.now()
    });
  });

  // Navigate to the game and measure startup time
  console.log('Loading game...');
  const startupStart = Date.now();
  await page.goto(`${BASE_URL}?perf=1&perfLog=1`, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Wait for engine to be ready (pre-warmed)
  console.log('Waiting for engine pre-warm...');
  await page.waitForFunction(() => window.__ENGINE__, { timeout: 15000 });
  const engineReadyTime = Date.now() - startupStart;
  console.log(`Engine ready: ${engineReadyTime}ms`);

  console.log(`Player runs: ${PLAYER_COUNTS.join(', ')}`);
  let startupTime = null;
  let jscheckBusy = false;
  const jscheckTimer = setInterval(async () => {
    if (jscheckBusy) return;
    jscheckBusy = true;
    try {
      const sample = await page.evaluate(() => {
        const perf = window.__PERF__?.snapshot ? window.__PERF__.snapshot() : null;
        const webVitals = window.__WEB_VITALS__ || null;
        const longTasks = window.__LONGTASKS__ || [];
        const memory = performance.memory
          ? {
              usedJSHeapSize: performance.memory.usedJSHeapSize,
              totalJSHeapSize: performance.memory.totalJSHeapSize,
              jsHeapSizeLimit: performance.memory.jsHeapSizeLimit
            }
          : null;
        return { perf, webVitals, longTasks, memory };
      });
      jscheckSamples.push({ timestamp: Date.now(), ...sample });
    } catch (err) {
      logs.push({ type: 'jscheck-error', text: String(err), timestamp: Date.now() });
    } finally {
      jscheckBusy = false;
    }
  }, 5000);

  const runResults = [];
  let passed = true;

  for (let i = 0; i < PLAYER_COUNTS.length; i++) {
    const playerCount = PLAYER_COUNTS[i];
    const fullRun = FULL_RUN_FOR_ALL || i === 0;
    const durationMs = fullRun ? TEST_DURATION_MS : SMOKE_DURATION_MS;
    console.log(`Starting ${playerCount}-player game (${fullRun ? 'full' : 'smoke'} run)...`);

    const gameStartMs = await startGame(page, playerCount);
    if (startupTime === null) {
      startupTime = Date.now() - startupStart;
      console.log(`Total startup time: ${startupTime}ms (target: <${MAX_STARTUP_MS}ms)`);
    }
    console.log(`Game start time (${playerCount}p): ${gameStartMs}ms`);

    if (durationMs > 0) {
      console.log(`Running gameplay simulation for ${Math.round(durationMs / 1000)} seconds...`);
      await runMovementSimulation(page, durationMs);
    }

    const fpsData = await page.evaluate(() => {
      return {
        samples: window.__GAME_FPS_SAMPLES__ || [],
        current: window.__GAME_FPS__ || 0
      };
    });

    const samples = fpsData.samples || [];
    const avgFps = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
    const minFps = samples.length ? Math.min(...samples) : 0;
    const maxFps = samples.length ? Math.max(...samples) : 0;

    const runFailures = [];
    if (gameStartMs > MAX_STARTUP_MS) {
      runFailures.push(`startup ${gameStartMs}ms > ${MAX_STARTUP_MS}ms`);
    }
    if (fullRun) {
      if (samples.length === 0) {
        runFailures.push('no FPS samples collected');
      } else {
        if (avgFps < MIN_AVG_FPS) runFailures.push(`avg FPS ${avgFps.toFixed(1)} < ${MIN_AVG_FPS}`);
        if (minFps < MIN_FPS_THRESHOLD) runFailures.push(`min FPS ${minFps} < ${MIN_FPS_THRESHOLD}`);
      }
    }

    if (runFailures.length > 0) passed = false;

    runResults.push({
      playerCount,
      fullRun,
      durationMs,
      gameStartMs,
      fpsData,
      avgFps,
      minFps,
      maxFps,
      failures: runFailures
    });
  }

  clearInterval(jscheckTimer);

  const perfSnapshot = await page.evaluate(() => window.__PERF__?.snapshot ? window.__PERF__.snapshot() : null);
  const inPageLogs = await page.evaluate(() => window.__LOGS__ || []);
  const longTasks = await page.evaluate(() => window.__LONGTASKS__ || []);
  const webVitals = await page.evaluate(() => window.__WEB_VITALS__ || null);

  await browser.close();

  // Analyze results
  console.log('\n=== PERFORMANCE RESULTS ===\n');

  for (const run of runResults) {
    const mode = run.fullRun ? 'full' : 'smoke';
    console.log(`${run.playerCount}-player (${mode}) start: ${run.gameStartMs}ms`);
    if (run.fpsData.samples?.length) {
      console.log(`  Samples: ${run.fpsData.samples.length} | Avg: ${run.avgFps.toFixed(1)} | Min: ${run.minFps} | Max: ${run.maxFps}`);
    } else {
      console.log('  Samples: none');
    }
    if (run.failures.length) {
      console.log(`  FAIL: ${run.failures.join('; ')}`);
    } else {
      console.log('  PASS');
    }
  }

  console.log('\n=== PASS/FAIL CRITERIA ===\n');

  if (startupTime === null) {
    console.log('FAIL: Startup time not recorded');
    passed = false;
  } else if (startupTime > MAX_STARTUP_MS) {
    console.log(`FAIL: Startup time (${startupTime}ms) exceeds threshold (${MAX_STARTUP_MS}ms)`);
    passed = false;
  } else {
    console.log(`PASS: Startup time (${startupTime}ms) <= ${MAX_STARTUP_MS}ms`);
  }

  const perfAnalysis = perfSnapshot ? {
    engine: summarizePerf(perfSnapshot.engine),
    render: summarizePerf(perfSnapshot.render),
    asset: summarizePerf(perfSnapshot.asset),
    world: summarizePerf(perfSnapshot.world)
  } : null;

  const outDir = path.resolve(__dirname, '..', 'test-results');
  fs.mkdirSync(outDir, { recursive: true });
  const report = {
    startupTime,
    engineReadyTime,
    runs: runResults,
    perfSnapshot,
    perfAnalysis,
    jscheckSamples,
    logs,
    inPageLogs,
    longTasks,
    webVitals,
    errors
  };
  const reportPath = path.join(outDir, 'perf-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  if (perfAnalysis) {
    console.log('\n=== PERF ANALYSIS (Top by total / max) ===\n');
    console.log(JSON.stringify(perfAnalysis, null, 2));
    console.log(`\nSaved perf report to ${reportPath}`);
  }

  console.log('\n' + (passed ? 'TEST PASSED' : 'TEST FAILED'));
  process.exit(passed ? 0 : 1);
}

runPerfTest().catch(err => {
  console.error('Test error:', err);
  process.exit(1);
});
