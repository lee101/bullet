#!/usr/bin/env node
// Pre-bake terrain textures to static webp files
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('canvas');

const BIOME_PALETTES = {
  GRASS: { primary: '#3d6b2a', secondary: '#4a7d32', accent: '#5a9339', detail: '#2d5420' },
  FOREST: { primary: '#2a4a26', secondary: '#1e3a1a', accent: '#3d5a30', detail: '#162812' },
  MOUNTAIN: { primary: '#5a5a5a', secondary: '#6a6a6a', accent: '#4a4a4a', detail: '#7a7a7a' },
  SNOW: { primary: '#e8f0f8', secondary: '#d0e0f0', accent: '#f0f8ff', detail: '#b8d0e8' },
  SHORE: { primary: '#c4a86a', secondary: '#d4b87a', accent: '#b49858', detail: '#e4c88a' },
  RIVER: { primary: '#2a5a7a', secondary: '#3a6a8a', accent: '#1a4a6a', detail: '#4a7a9a' },
  SEA: { primary: '#1a3a5a', secondary: '#0a2a4a', accent: '#2a4a6a', detail: '#0a1a3a' },
  SWAMP: { primary: '#2a3a26', secondary: '#3a4a30', accent: '#1a2a1a', detail: '#4a5a40' },
  LOWLAND: { primary: '#6a5a4a', secondary: '#7a6a5a', accent: '#5a4a3a', detail: '#8a7a6a' },
  TOWN: { primary: '#5a5a5a', secondary: '#6a6a6a', accent: '#4a4a4a', detail: '#7a7060' },
};

class NoiseGenerator {
  constructor(seed = 12345) {
    this.perm = [];
    for (let i = 0; i < 256; i++) this.perm[i] = i;
    let s = seed;
    for (let i = 255; i > 0; i--) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const j = s % (i + 1);
      [this.perm[i], this.perm[j]] = [this.perm[j], this.perm[i]];
    }
    for (let i = 0; i < 256; i++) this.perm[256 + i] = this.perm[i];
  }

  fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  lerp(a, b, t) { return a + t * (b - a); }
  grad(hash, x, y) {
    const h = hash & 7;
    const u = h < 4 ? x : y;
    const v = h < 4 ? y : x;
    return ((h & 1) ? -u : u) + ((h & 2) ? -2 * v : 2 * v);
  }

  noise2D(x, y) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    const u = this.fade(x);
    const v = this.fade(y);
    const A = this.perm[X] + Y;
    const B = this.perm[X + 1] + Y;
    return this.lerp(
      this.lerp(this.grad(this.perm[A], x, y), this.grad(this.perm[B], x - 1, y), u),
      this.lerp(this.grad(this.perm[A + 1], x, y - 1), this.grad(this.perm[B + 1], x - 1, y - 1), u),
      v
    );
  }

  fbm(x, y, octaves = 4, lacunarity = 2, persistence = 0.5) {
    let value = 0, amplitude = 1, frequency = 1, maxValue = 0;
    for (let i = 0; i < octaves; i++) {
      value += amplitude * this.noise2D(x * frequency, y * frequency);
      maxValue += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }
    return value / maxValue;
  }

  ridged(x, y, octaves = 4) {
    let value = 0, amplitude = 1, frequency = 1, maxValue = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise2D(x * frequency, y * frequency));
      value += amplitude * n * n;
      maxValue += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return value / maxValue;
  }

  turbulence(x, y, octaves = 4) {
    let value = 0, amplitude = 1, frequency = 1, maxValue = 0;
    for (let i = 0; i < octaves; i++) {
      value += amplitude * Math.abs(this.noise2D(x * frequency, y * frequency));
      maxValue += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return value / maxValue;
  }
}

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) } : { r: 0, g: 0, b: 0 };
}

function blendColors(c1, c2, t) {
  return {
    r: Math.floor(c1.r + (c2.r - c1.r) * t),
    g: Math.floor(c1.g + (c2.g - c1.g) * t),
    b: Math.floor(c1.b + (c2.b - c1.b) * t)
  };
}

const noise = new NoiseGenerator(42);

function generateBiomePixels(biome, size) {
  const data = new Uint8ClampedArray(size * size * 4);
  const palette = BIOME_PALETTES[biome];
  const p = hexToRgb(palette.primary);
  const s = hexToRgb(palette.secondary);
  const a = hexToRgb(palette.accent);
  const d = hexToRgb(palette.detail);
  const scale = 8;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const tx = x / size * scale;
      const ty = y / size * scale;
      let color;

      switch (biome) {
        case 'GRASS': {
          const n1 = noise.fbm(tx, ty, 4, 2, 0.5) * 0.5 + 0.5;
          const n2 = noise.fbm(tx * 3, ty * 3, 2, 2, 0.5) * 0.5 + 0.5;
          color = blendColors(p, s, n1);
          if (n2 < 0.3) color = blendColors(color, d, 0.3);
          if (n2 > 0.7) color = blendColors(color, a, 0.2);
          const detail = noise.noise2D(tx * 20, ty * 20) * 0.5 + 0.5;
          color.r = Math.max(0, Math.min(255, color.r + (detail - 0.5) * 15));
          color.g = Math.max(0, Math.min(255, color.g + (detail - 0.5) * 20));
          color.b = Math.max(0, Math.min(255, color.b + (detail - 0.5) * 10));
          break;
        }
        case 'FOREST': {
          const n1 = noise.fbm(tx, ty, 5, 2, 0.6) * 0.5 + 0.5;
          const n2 = noise.turbulence(tx * 2, ty * 2, 3);
          color = blendColors(p, s, n1);
          if (n2 < 0.4) color = blendColors(color, d, 0.5);
          const spots = noise.noise2D(tx * 15, ty * 15);
          if (spots > 0.6) color = blendColors(color, a, 0.3);
          break;
        }
        case 'MOUNTAIN': {
          const n1 = noise.ridged(tx, ty, 4);
          const n2 = noise.fbm(tx * 2, ty * 2, 3, 2, 0.5) * 0.5 + 0.5;
          color = blendColors(p, s, n1);
          if (n2 < 0.25) color = blendColors(color, d, 0.6);
          if (n1 > 0.7) color = blendColors(color, a, 0.3);
          break;
        }
        case 'SNOW': {
          const n1 = noise.fbm(tx, ty, 3, 2, 0.4) * 0.5 + 0.5;
          const n2 = noise.noise2D(tx * 10, ty * 10) * 0.5 + 0.5;
          color = blendColors(p, s, n1 * 0.5);
          if (n1 < 0.4) color = blendColors(color, d, 0.2);
          if (n2 > 0.85) color = blendColors(color, a, 0.5);
          break;
        }
        case 'SHORE': {
          const n1 = noise.fbm(tx, ty, 4, 2, 0.5) * 0.5 + 0.5;
          const n2 = noise.noise2D(tx * 8, ty * 8) * 0.5 + 0.5;
          color = blendColors(p, s, n1);
          if (n2 < 0.3) color = blendColors(color, d, 0.3);
          if (n2 > 0.7) color = blendColors(color, a, 0.2);
          const pebbles = noise.noise2D(tx * 30, ty * 30);
          if (pebbles > 0.8) {
            color.r = Math.min(255, color.r + 20);
            color.g = Math.min(255, color.g + 15);
            color.b = Math.min(255, color.b + 10);
          }
          break;
        }
        case 'RIVER':
        case 'SEA': {
          const deep = biome === 'SEA';
          const n1 = noise.fbm(tx, ty, 3, 2, 0.5) * 0.5 + 0.5;
          const n2 = noise.noise2D(tx * 6, ty * 6) * 0.5 + 0.5;
          color = blendColors(p, s, n1 * 0.6);
          if (deep && n1 < 0.4) color = blendColors(color, d, 0.4);
          if (n2 > 0.75) color = blendColors(color, a, 0.3);
          const caustics = noise.noise2D(tx * 12, ty * 12);
          if (caustics > 0.7 && !deep) {
            color.r = Math.min(255, color.r + 15);
            color.g = Math.min(255, color.g + 20);
            color.b = Math.min(255, color.b + 25);
          }
          break;
        }
        case 'SWAMP': {
          const n1 = noise.turbulence(tx, ty, 4);
          const n2 = noise.fbm(tx * 2, ty * 2, 3, 2, 0.5) * 0.5 + 0.5;
          color = blendColors(p, s, n1);
          if (n2 < 0.35) color = blendColors(color, d, 0.5);
          if (n2 > 0.65) color.g = Math.min(255, color.g + 15);
          break;
        }
        case 'LOWLAND': {
          const n1 = noise.fbm(tx, ty, 4, 2, 0.5) * 0.5 + 0.5;
          const n2 = noise.noise2D(tx * 5, ty * 5) * 0.5 + 0.5;
          color = blendColors(p, s, n1);
          if (n2 < 0.3) color = blendColors(color, d, 0.4);
          if (n2 > 0.8) color.g = Math.min(255, color.g + 20);
          break;
        }
        case 'TOWN': {
          const stoneSize = size / 16;
          const stoneX = Math.floor(x / stoneSize);
          const stoneY = Math.floor(y / stoneSize);
          const offsetX = (stoneY % 2) * (stoneSize / 2);
          const localX = (x + offsetX) % stoneSize;
          const localY = y % stoneSize;
          const centerDist = Math.sqrt(Math.pow(localX - stoneSize / 2, 2) + Math.pow(localY - stoneSize / 2, 2)) / (stoneSize / 2);
          const stoneNoise = noise.noise2D(stoneX * 0.5, stoneY * 0.5) * 0.5 + 0.5;
          color = blendColors(p, s, stoneNoise);
          if (centerDist > 0.8) color = blendColors(color, d, 0.6);
          if (centerDist > 0.85 && stoneNoise > 0.6) color.g = Math.min(255, color.g + 25);
          break;
        }
        default:
          color = p;
      }

      data[idx] = color.r;
      data[idx + 1] = color.g;
      data[idx + 2] = color.b;
      data[idx + 3] = 255;
    }
  }

  // Blend edges for tiling
  const blendWidth = Math.floor(size * 0.1);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < blendWidth; x++) {
      const t = x / blendWidth;
      const leftIdx = (y * size + x) * 4;
      const rightIdx = (y * size + (size - blendWidth + x)) * 4;
      for (let c = 0; c < 3; c++) {
        const avg = (data[leftIdx + c] + data[rightIdx + c]) / 2;
        data[leftIdx + c] = Math.floor(data[leftIdx + c] * t + avg * (1 - t));
        data[rightIdx + c] = Math.floor(data[rightIdx + c] * (1 - t) + avg * t);
      }
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < blendWidth; y++) {
      const t = y / blendWidth;
      const topIdx = (y * size + x) * 4;
      const bottomIdx = ((size - blendWidth + y) * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const avg = (data[topIdx + c] + data[bottomIdx + c]) / 2;
        data[topIdx + c] = Math.floor(data[topIdx + c] * t + avg * (1 - t));
        data[bottomIdx + c] = Math.floor(data[bottomIdx + c] * (1 - t) + avg * t);
      }
    }
  }

  return data;
}

async function main() {
  const biomes = ['GRASS', 'FOREST', 'MOUNTAIN', 'SEA', 'RIVER', 'SNOW', 'SHORE', 'SWAMP', 'LOWLAND', 'TOWN'];
  const size = 64;
  const outDir = path.join(__dirname, '../public/assets/game/terrain');

  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  for (const biome of biomes) {
    const start = Date.now();
    const pixels = generateBiomePixels(biome, size);
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(size, size);
    imageData.data.set(pixels);
    ctx.putImageData(imageData, 0, 0);

    const filename = `${biome.toLowerCase()}.png`;
    const buffer = canvas.toBuffer('image/png');
    fs.writeFileSync(path.join(outDir, filename), buffer);
    console.log(`${biome}: ${Date.now() - start}ms`);
  }

  console.log('Done! Convert to webp with: for f in *.png; do cwebp -q 90 "$f" -o "${f%.png}.webp"; done');
}

main().catch(console.error);
