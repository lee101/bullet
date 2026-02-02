#!/usr/bin/env node
// Generate pixel art sprites using Fal.ai
// Usage: FAL_KEY=xxx node scripts/generate-sprites.js
const fs = require('fs');
const path = require('path');

const FAL_KEY = process.env.FAL_KEY;
if (!FAL_KEY) {
  console.error('Set FAL_KEY env var');
  process.exit(1);
}

const ENEMIES = [
  { id: 'dragon-enemy', prompt: 'red dragon creature, menacing, fire breathing' },
  { id: 'dragon-boss', prompt: 'large red dragon boss, powerful, fire elemental, intimidating' },
  { id: 'harpy', prompt: 'harpy creature, bird woman, purple wings, aggressive' },
  { id: 'brute', prompt: 'large muscular brute, red skin, melee fighter, barbaric' },
  { id: 'ravager', prompt: 'ravager beast, dark red, savage claws, feral' },
  { id: 'berserker', prompt: 'berserker warrior, red armor, dual axes, enraged' },
  { id: 'juggernaut', prompt: 'massive juggernaut, dark armored giant, unstoppable' },
  { id: 'lurker', prompt: 'shadow lurker, dark creature, sneaky, ambush predator' },
  { id: 'bomber', prompt: 'goblin bomber, explosive, red hood, carrying bombs' },
  { id: 'splitter', prompt: 'slime creature, purple red, splits into smaller parts' },
  { id: 'shielder', prompt: 'armored shielder, red shield, defensive stance' },
  { id: 'healer', prompt: 'dark healer, red robes, sinister, healing magic aura' },
  { id: 'charger', prompt: 'charging bull beast, red eyes, horns, aggressive' },
  { id: 'phaser', prompt: 'phase creature, purple ghost, teleporting, ethereal' },
  { id: 'spinner', prompt: 'spinning blade creature, rotating attack, red metal' },
  { id: 'necro', prompt: 'necromancer enemy, dark robes, skull staff, undead magic' },
  { id: 'swarm-queen', prompt: 'insect swarm queen, dark red, spawns minions' },
  { id: 'mirror', prompt: 'mirror creature, reflective, purple crystalline' },
  { id: 'mage', prompt: 'enemy dark mage, red robes, fire magic, evil wizard' },
];

const ALLIES = [
  { id: 'soldier', prompt: 'friendly soldier, blue armor, sword and shield, heroic' },
  { id: 'archer', prompt: 'friendly archer, cyan cloak, bow and arrows, skilled' },
  { id: 'mage', prompt: 'friendly mage, teal robes, magic staff, wise' },
  { id: 'knight', prompt: 'friendly knight, blue plate armor, noble, protective' },
  { id: 'skeleton', prompt: 'friendly skeleton warrior, gray bones, allied undead' },
  { id: 'ghost', prompt: 'friendly ghost ally, purple spectral, ethereal helper' },
];

const MOUNTS = [
  { id: 'horse', prompt: 'brown horse mount, saddle, loyal steed' },
  { id: 'chariot', prompt: 'golden war chariot, wooden wheels, battle ready' },
  { id: 'dragon', prompt: 'rideable red dragon, large wings, flying mount' },
  { id: 'boat', prompt: 'wooden row boat, small vessel, water transport' },
];

const STYLE = 'top-down view, pixel art style, 32x32 sprite, game asset, transparent background, single character centered, chibi proportions';

async function generateSprite(item, category) {
  const prompt = `${item.prompt}, ${STYLE}`;

  console.log(`Generating ${category}/${item.id}...`);

  try {
    // Use Fal.ai flux-pro for generation
    const response = await fetch('https://queue.fal.run/fal-ai/flux-pro/v1.1', {
      method: 'POST',
      headers: {
        'Authorization': `Key ${FAL_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt,
        image_size: { width: 256, height: 256 },
        num_images: 1,
        enable_safety_checker: false,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Fal API error: ${response.status} ${text}`);
    }

    const result = await response.json();

    // Poll for result
    const requestId = result.request_id;
    let imageUrl = null;

    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 2000));

      const statusRes = await fetch(`https://queue.fal.run/fal-ai/flux-pro/v1.1/requests/${requestId}/status`, {
        headers: { 'Authorization': `Key ${FAL_KEY}` },
      });

      const status = await statusRes.json();

      if (status.status === 'COMPLETED') {
        const resultRes = await fetch(`https://queue.fal.run/fal-ai/flux-pro/v1.1/requests/${requestId}`, {
          headers: { 'Authorization': `Key ${FAL_KEY}` },
        });
        const finalResult = await resultRes.json();
        imageUrl = finalResult.images?.[0]?.url;
        break;
      } else if (status.status === 'FAILED') {
        throw new Error('Generation failed');
      }
    }

    if (!imageUrl) throw new Error('Timeout waiting for generation');

    // Download image
    const imgRes = await fetch(imageUrl);
    const buffer = Buffer.from(await imgRes.arrayBuffer());

    // Save to appropriate directory
    const outDir = path.join(__dirname, `../assets/pixel/characters/${category}`);
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    const outPath = path.join(outDir, `${item.id}.png`);
    fs.writeFileSync(outPath, buffer);
    console.log(`  Saved: ${outPath}`);

    return outPath;
  } catch (err) {
    console.error(`  Error: ${err.message}`);
    return null;
  }
}

async function removeBackground(imagePath) {
  console.log(`  Removing background...`);

  try {
    const imageBuffer = fs.readFileSync(imagePath);
    const base64 = imageBuffer.toString('base64');

    const response = await fetch('https://queue.fal.run/fal-ai/birefnet', {
      method: 'POST',
      headers: {
        'Authorization': `Key ${FAL_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: `data:image/png;base64,${base64}`,
      }),
    });

    if (!response.ok) throw new Error(`BG removal failed: ${response.status}`);

    const result = await response.json();
    const requestId = result.request_id;

    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1000));

      const statusRes = await fetch(`https://queue.fal.run/fal-ai/birefnet/requests/${requestId}/status`, {
        headers: { 'Authorization': `Key ${FAL_KEY}` },
      });
      const status = await statusRes.json();

      if (status.status === 'COMPLETED') {
        const resultRes = await fetch(`https://queue.fal.run/fal-ai/birefnet/requests/${requestId}`, {
          headers: { 'Authorization': `Key ${FAL_KEY}` },
        });
        const finalResult = await resultRes.json();
        const outputUrl = finalResult.image?.url;

        if (outputUrl) {
          const imgRes = await fetch(outputUrl);
          const buffer = Buffer.from(await imgRes.arrayBuffer());
          fs.writeFileSync(imagePath, buffer);
          console.log(`  Background removed`);
        }
        return;
      } else if (status.status === 'FAILED') {
        throw new Error('BG removal failed');
      }
    }
  } catch (err) {
    console.error(`  BG removal error: ${err.message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const only = args[0]; // enemies, allies, mounts, or specific id

  const tasks = [];

  if (!only || only === 'enemies') {
    for (const e of ENEMIES) {
      if (only && only !== 'enemies' && only !== e.id) continue;
      tasks.push({ item: e, category: 'enemies' });
    }
  }

  if (!only || only === 'allies') {
    for (const a of ALLIES) {
      if (only && only !== 'allies' && only !== a.id) continue;
      tasks.push({ item: a, category: 'allies' });
    }
  }

  if (!only || only === 'mounts') {
    for (const m of MOUNTS) {
      if (only && only !== 'mounts' && only !== m.id) continue;
      tasks.push({ item: m, category: 'mounts' });
    }
  }

  console.log(`Generating ${tasks.length} sprites...`);

  for (const { item, category } of tasks) {
    const imagePath = await generateSprite(item, category);
    if (imagePath) {
      await removeBackground(imagePath);
    }
    // Rate limit
    await new Promise(r => setTimeout(r, 500));
  }

  console.log('\nDone! Convert to webp:');
  console.log('for f in assets/pixel/characters/*/*.png; do cwebp -q 85 "$f" -o "${f%.png}.webp" && rm "$f"; done');
}

main().catch(console.error);
