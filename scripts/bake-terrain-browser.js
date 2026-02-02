// Run this in browser console to generate terrain textures
// Copy-paste into dev tools while game is running
// Then right-click each canvas to "Save image as..."

(async function() {
  const { proceduralTerrain } = await import('/src/engine/ProceduralTerrain.ts');

  const biomes = ['GRASS', 'FOREST', 'MOUNTAIN', 'SEA', 'RIVER', 'SNOW', 'SHORE', 'SWAMP', 'LOWLAND', 'TOWN'];
  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;top:0;left:0;z-index:9999;background:#222;padding:20px;display:flex;flex-wrap:wrap;gap:10px';
  document.body.appendChild(container);

  for (const biome of biomes) {
    const canvas = proceduralTerrain.generateBiomeTexture(biome, 64);
    canvas.style.border = '1px solid #666';
    canvas.title = `${biome.toLowerCase()}.webp - Right click > Save image as`;
    const label = document.createElement('div');
    label.style.cssText = 'text-align:center;color:#fff;font-size:10px';
    label.innerHTML = `<div>${biome}</div>`;
    label.appendChild(canvas);
    container.appendChild(label);
  }

  console.log('Right-click each texture and save as webp to public/assets/game/terrain/');
})();
