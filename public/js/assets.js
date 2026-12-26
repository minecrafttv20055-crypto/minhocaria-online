// Arte pintada própria (gerada e otimizada em WebP): fundos por tema e
// atlas de props/texturas. Carrega em paralelo; até ficar pronto o jogo usa
// o desenho procedural de reserva e repinta os caches quando chega.
// Coordenadas geradas por tools/process-art.py (atlas.json); sprites isolados
// por componente, com erosão/feather/despill — sem borda de fundo residual.
const SPRITES = {
  'tex-cliff': [10, 10, 252, 252], 'tex-earth': [282, 10, 252, 252],
  'tex-ice': [554, 10, 252, 252], palm: [846, 10, 212, 252],
  tree: [18, 282, 236, 252], pine: [331, 282, 153, 252],
  ruin: [554, 311, 252, 223], bus: [826, 365, 252, 169],
  palace: [26, 554, 219, 252], tank: [282, 687, 252, 119],
  car: [554, 704, 252, 102], flowers: [828, 554, 247, 252],
};
const imgs = {};
let ready = false;
const waiters = [];
function load(name, file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { imgs[name] = img; resolve(true); };
    img.onerror = () => resolve(false);
    img.src = new URL('../art/' + file, import.meta.url).href;
  });
}
export const assetsPromise = Promise.all([
  load('atlas', 'atlas.webp'),
  load('bg-tropical', 'bg-tropical.webp'),
  load('bg-rural', 'bg-rural.webp'),
  load('bg-neve', 'bg-neve.webp'),
]).then(() => {
  ready = !!imgs.atlas;
  for (const fn of waiters.splice(0)) { try { fn(); } catch (e) {} }
  return ready;
});
export function assetsReady(fn) {
  if (ready) { fn(); return; }
  if (fn) waiters.push(fn);
  return ready;
}
export function bgImage(theme) { return imgs['bg-' + theme] || null; }
// Desenha sprite do atlas com a base em (cx, baseY), largura w (altura pela proporção).
export function drawSprite(ctx, name, cx, baseY, w, flip) {
  const img = imgs.atlas, s = SPRITES[name];
  if (!img || !s) return false;
  const h = w * s[3] / s[2];
  ctx.save();
  if (flip) { ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.translate(-cx, 0); }
  ctx.drawImage(img, s[0], s[1], s[2], s[3], cx - w / 2, baseY - h, w, h);
  ctx.restore();
  return true;
}
// Desenha uma região fracionária do sprite (ex.: tanque sem o canhão fixo,
// p/ o canhão giratório desenhado por cima seguir a mira).
export function drawSpriteRegion(ctx, name, cx, baseY, w, fx0, fy0, fx1, fy1) {
  const img = imgs.atlas, s = SPRITES[name];
  if (!img || !s) return false;
  const h = w * s[3] / s[2];
  ctx.drawImage(img, s[0] + s[2] * fx0, s[1] + s[3] * fy0, s[2] * (fx1 - fx0), s[3] * (fy1 - fy0),
                cx - w / 2 + w * fx0, baseY - h + h * fy0, w * (fx1 - fx0), h * (fy1 - fy0));
  return true;
}
// Textura pintada em ladrilhos alinhados ao mundo (para o cache de terreno).
export function paintTextureTiles(ctx, theme, x, y, w, h, tile) {
  const img = imgs.atlas;
  const s = SPRITES[theme === 'neve' ? 'tex-ice' : theme === 'rural' ? 'tex-earth' : 'tex-cliff'];
  if (!img || !s) return false;
  const x0 = Math.floor(x / tile) * tile, y0 = Math.floor(y / tile) * tile;
  for (let ty = y0; ty < y + h; ty += tile)
    for (let tx = x0; tx < x + w; tx += tile)
      ctx.drawImage(img, s[0], s[1], s[2], s[3], tx, ty, tile + 1, tile + 1);
  return true;
}
