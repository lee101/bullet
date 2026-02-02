import { test, expect, Page } from '@playwright/test';

declare global {
  interface Window {
    __ENGINE__: {
      state: string;
      startWithCharacters: (selections: unknown[]) => void;
      players?: unknown[];
      getPlayerCount?: () => number;
      reset?: () => Promise<void>;
    };
    __TEST_HELPERS__: { startWithSelections: (chars: string[]) => void };
  }
}

const CHARACTER_IDS = ['samurai', 'witch', 'ninja', 'paladin'];
const INPUT_TYPES = ['KEYBOARD_WASD', 'KEYBOARD_ARROWS', 'GAMEPAD', 'GAMEPAD'];

async function startDirect(page: Page, playerCount: number) {
  const start = Date.now();
  await page.goto('/?perf=1');
  await page.waitForFunction(() => window.__ENGINE__, { timeout: 30000 });
  const engineReady = Date.now() - start;

  await page.evaluate(({ pc, chars, inputs }) => {
    const selections = [];
    for (let i = 0; i < pc; i++) {
      selections.push({
        slotIndex: i,
        characterId: chars[i] || chars[0],
        controllerId: i,
        inputType: inputs[i] || inputs[0]
      });
    }
    window.__ENGINE__.startWithCharacters(selections);
  }, { pc: playerCount, chars: CHARACTER_IDS, inputs: INPUT_TYPES });

  await page.waitForFunction((pc) => {
    const e = window.__ENGINE__;
    const count = e?.players?.length ?? (e?.getPlayerCount ? e.getPlayerCount() : 0);
    return e?.state === 'PLAYING' && count === pc;
  }, playerCount, { timeout: 10000 });

  const gameStarted = Date.now() - start;
  return { engineReady, gameStarted };
}

test.describe('Multiplayer Startup', () => {
  test('2-player game starts via test helpers', async ({ page }) => {
    const timings: Record<string, number> = {};
    const start = Date.now();

    await page.goto('/?perf=1');
    timings.pageLoad = Date.now() - start;

    // Wait for engine and test helpers
    await page.waitForFunction(() => window.__ENGINE__ && window.__TEST_HELPERS__, { timeout: 30000 });
    timings.engineReady = Date.now() - start;

    // Click Battle Duo for 2 players
    await page.getByRole('button', { name: 'Battle Duo' }).click();
    timings.menuClicked = Date.now() - start;

    // Wait for lobby
    await page.waitForTimeout(500);

    // Join P1 with Enter
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);

    // Join P2 using synthetic event
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', bubbles: true }));
    });
    await page.waitForTimeout(300);
    timings.lobbyJoined = Date.now() - start;

    // Proceed to character select
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    timings.charSelectStart = Date.now() - start;

    // Use test helpers to start game
    await page.evaluate(() => {
      window.__TEST_HELPERS__.startWithSelections(['samurai', 'witch']);
    });
    timings.gameStartRequested = Date.now() - start;

    // Wait for PLAYING state
    await page.waitForFunction(() => window.__ENGINE__?.state === 'PLAYING', { timeout: 10000 });
    timings.gamePlaying = Date.now() - start;

    console.log('Timing breakdown:', timings);

    expect(page.evaluate(() => window.__ENGINE__?.state)).resolves.toBe('PLAYING');
    expect(timings.gamePlaying).toBeLessThan(10000);
  });

  test('1-player game starts via test helpers', async ({ page }) => {
    const start = Date.now();

    await page.goto('/?perf=1');
    await page.waitForFunction(() => window.__ENGINE__ && window.__TEST_HELPERS__, { timeout: 30000 });

    await page.getByRole('button', { name: 'Solo Knight' }).click();
    await page.waitForTimeout(500);

    await page.keyboard.press('Enter'); // Join P1
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter'); // Proceed to char select
    await page.waitForTimeout(300);

    await page.evaluate(() => {
      window.__TEST_HELPERS__.startWithSelections(['samurai']);
    });

    await page.waitForFunction(() => window.__ENGINE__?.state === 'PLAYING', { timeout: 10000 });
    const elapsed = Date.now() - start;

    console.log(`1-player startup: ${elapsed}ms`);
    expect(elapsed).toBeLessThan(8000);
  });

  test('direct engine start is fast', async ({ page }) => {
    const { engineReady, gameStarted } = await startDirect(page, 2);
    console.log(`Engine ready: ${engineReady}ms, Game started: ${gameStarted}ms`);
    expect(gameStarted).toBeLessThan(5000);
  });

  test('4-player game starts via test helpers', async ({ page }) => {
    await page.goto('/?perf=1');
    await page.waitForFunction(() => window.__ENGINE__ && window.__TEST_HELPERS__, { timeout: 30000 });

    await page.evaluate(() => {
      window.__TEST_HELPERS__.startWithSelections(['samurai', 'witch', 'ninja', 'paladin']);
    });

    await page.waitForFunction(() => {
      const e = window.__ENGINE__;
      const count = e?.players?.length ?? (e?.getPlayerCount ? e.getPlayerCount() : 0);
      return e?.state === 'PLAYING' && count === 4;
    }, { timeout: 10000 });
  });

  test('3-player game starts via direct engine', async ({ page }) => {
    const { gameStarted } = await startDirect(page, 3);
    console.log(`3-player startup: ${gameStarted}ms`);
    expect(gameStarted).toBeLessThan(10000);
  });

  test('4-player game starts via direct engine', async ({ page }) => {
    const { gameStarted } = await startDirect(page, 4);
    console.log(`4-player startup: ${gameStarted}ms`);
    expect(gameStarted).toBeLessThan(10000);
  });

  test('restart returns to menu and can start again', async ({ page }) => {
    await page.goto('/?perf=1');
    await page.waitForFunction(() => window.__ENGINE__, { timeout: 30000 });

    await page.evaluate(() => {
      window.__ENGINE__.startWithCharacters([
        { slotIndex: 0, characterId: 'samurai', controllerId: 0, inputType: 'KEYBOARD_WASD' },
        { slotIndex: 1, characterId: 'witch', controllerId: 1, inputType: 'KEYBOARD_ARROWS' }
      ]);
    });

    await page.waitForFunction(() => window.__ENGINE__?.state === 'PLAYING', { timeout: 10000 });

    await page.evaluate(() => {
      const e = window.__ENGINE__;
      e.players?.forEach((p: any) => { p.hp = 0; });
      for (let i = 0; i < 10; i++) e.update();
    });

    await page.waitForFunction(() => window.__ENGINE__?.state === 'GAME_OVER', { timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Recall Souls' })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Recall Souls' }).click();

    await page.waitForFunction(() => window.__ENGINE__?.state === 'MENU', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Ethereal Storm' })).toBeVisible({ timeout: 10000 });

    await page.evaluate(() => {
      window.__ENGINE__.startWithCharacters([
        { slotIndex: 0, characterId: 'samurai', controllerId: 0, inputType: 'KEYBOARD_WASD' },
        { slotIndex: 1, characterId: 'witch', controllerId: 1, inputType: 'KEYBOARD_ARROWS' }
      ]);
    });

    await page.waitForFunction(() => {
      const e = window.__ENGINE__;
      const count = e?.players?.length ?? (e?.getPlayerCount ? e.getPlayerCount() : 0);
      return e?.state === 'PLAYING' && count === 2;
    }, { timeout: 10000 });
  });
});
