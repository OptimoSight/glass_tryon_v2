// Product catalogue. Procedural styles ship by default; real client frames are added as GLB entries
// (see README: "Adding a client's frames"). Lens: color = tint, opacity = darkness, mirror = 0..1.
const clear = { color: '#f2f6f8', opacity: 0.07 };
export const CATALOG = [
  { id: 'wayfarer', name: 'Metro Wayfarer', style: 'wayfarer', price: '$89', colors: [
    { id: 'black', name: 'Gloss Black', frame: { color: '#0e0e10' }, lens: clear },
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: { color: '#3a2a1a', opacity: 0.62 } },
    { id: 'crystal', name: 'Crystal', frame: { crystal: true, color: '#e6eef3' }, lens: clear },
    { id: 'navy', name: 'Deep Navy', frame: { color: '#14213d' }, lens: { color: '#1f2f45', opacity: 0.5 } },
  ] },
  { id: 'bold', name: 'Bold Wide-Arm', style: 'bold', price: '$119', colors: [
    { id: 'black', name: 'Gloss Black', frame: { color: '#0b0b0d' }, lens: clear },
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: { color: '#3a2a1a', opacity: 0.6 } },
    { id: 'navy', name: 'Deep Navy', frame: { color: '#14213d' }, lens: { color: '#1f2f45', opacity: 0.5 } },
    { id: 'crystal', name: 'Crystal', frame: { crystal: true, color: '#e6eef3' }, lens: clear },
  ] },
  { id: 'round', name: 'Lennon Round', style: 'round', price: '$109', colors: [
    { id: 'gold', name: 'Gold', frame: { color: '#d8b04a' }, lens: clear },
    { id: 'silver', name: 'Silver', frame: { color: '#c9ccd1', roughness: 0.14 }, lens: { color: '#7fa6c9', opacity: 0.82, mirror: 0.9 } },
    { id: 'black', name: 'Matte Black', kind: 'acetate', frame: { color: '#17171a' }, lens: clear },
    { id: 'rose', name: 'Rose Gold', frame: { color: '#c98b78' }, lens: { color: '#d8b3a3', opacity: 0.45 } },
  ] },
  { id: 'aviator', name: 'Captain Aviator', style: 'aviator', price: '$129', colors: [
    { id: 'gold-g15', name: 'Gold / G-15', frame: { color: '#d4af37' }, lens: { color: '#27382a', opacity: 0.78 } },
    { id: 'silver-mirror', name: 'Silver / Mirror', frame: { color: '#cfd2d6', roughness: 0.12 }, lens: { color: '#9fb4c4', opacity: 0.88, mirror: 1 } },
    { id: 'gunmetal', name: 'Gunmetal', frame: { color: '#4a4d54', roughness: 0.25 }, lens: { color: '#1a1a1c', opacity: 0.72 } },
  ] },
  { id: 'cateye', name: 'Vivienne Cat-Eye', style: 'cateye', price: '$99', colors: [
    { id: 'burgundy', name: 'Burgundy', frame: { color: '#5a1426' }, lens: clear },
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: { color: '#3a2a1a', opacity: 0.5 } },
    { id: 'black', name: 'Black', frame: { color: '#0e0e10' }, lens: { color: '#222', opacity: 0.6 } },
  ] },
  { id: 'rect', name: 'Slim Rectangle', style: 'rect', price: '$95', colors: [
    { id: 'gunmetal', name: 'Gunmetal', frame: { color: '#5a5e66', roughness: 0.22 }, lens: clear },
    { id: 'gold', name: 'Champagne', frame: { color: '#cdb27a' }, lens: clear },
    { id: 'black', name: 'Black', frame: { color: '#141416', roughness: 0.28 }, lens: clear },
  ] },
  { id: 'club', name: 'Club Browline', style: 'club', price: '$115', colors: [
    { id: 'black', name: 'Black', frame: { color: '#0c0c0e' }, lens: clear },
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: { color: '#3a2a1a', opacity: 0.55 } },
    { id: 'navy', name: 'Midnight', frame: { color: '#101c33' }, lens: clear },
  ] },
  { id: 'panto', name: 'Heritage Panto', style: 'panto', price: '$99', colors: [
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: clear },
    { id: 'olive', name: 'Olive', frame: { color: '#3f4a2c' }, lens: clear },
    { id: 'crystal', name: 'Crystal', frame: { crystal: true, color: '#e6eef3' }, lens: clear },
    { id: 'black', name: 'Black', frame: { color: '#101012' }, lens: clear },
  ] },
  { id: 'scholar', name: 'Scholar Round', style: 'scholar', price: '$95', colors: [
    { id: 'black', name: 'Black', frame: { color: '#101012' }, lens: clear },
    { id: 'havana', name: 'Havana', frame: { pattern: 'tortoise' }, lens: clear },
    { id: 'wine', name: 'Wine', frame: { color: '#4a1424' }, lens: clear },
    { id: 'sage', name: 'Sage', frame: { color: '#5d6b53' }, lens: clear },
  ] },
  { id: 'octagon', name: 'Geo Octagon', style: 'octagon', price: '$119', colors: [
    { id: 'gold', name: 'Gold', frame: { color: '#d8b04a' }, lens: clear },
    { id: 'rose', name: 'Rose Gold', frame: { color: '#c98b78' }, lens: { color: '#d8b3a3', opacity: 0.4 } },
    { id: 'gunmetal', name: 'Gunmetal', frame: { color: '#4a4d54', roughness: 0.22 }, lens: { color: '#1a1a1c', opacity: 0.6 } },
  ] },
  { id: 'diva', name: 'Diva Oversized', style: 'diva', price: '$125', colors: [
    { id: 'black', name: 'Black', frame: { color: '#0e0e10' }, lens: { color: '#222', opacity: 0.55 } },
    { id: 'tortoise', name: 'Tortoise', frame: { pattern: 'tortoise' }, lens: { color: '#3a2a1a', opacity: 0.55 } },
    { id: 'rose', name: 'Blush', frame: { color: '#c9a3a0' }, lens: { color: '#a8807c', opacity: 0.4 } },
    { id: 'crystal', name: 'Crystal', frame: { crystal: true, color: '#e6eef3' }, lens: { color: '#8aa0b2', opacity: 0.4 } },
  ] },
  { id: 'oval', name: 'Slim Oval', style: 'oval', price: '$105', colors: [
    { id: 'gold', name: 'Gold', frame: { color: '#d4af37' }, lens: clear },
    { id: 'silver', name: 'Silver', frame: { color: '#cfd2d6', roughness: 0.14 }, lens: clear },
    { id: 'black', name: 'Matte Black', frame: { color: '#1b1b1e', roughness: 0.35 }, lens: clear },
  ] },
  // Example of a client frame delivered as GLB (uncomment + drop the file in public/models/):
  // { id: 'client-001', name: 'Client Frame 001', glb: 'models/client-001.glb', price: '$120',
  //   fit: { y: 0, z: 0, scale: 1 }, colors: [{ id: 'default', name: 'Default', swatch: '#222' }] },
];

export function swatchOf(c) { return c.frame?.pattern === 'tortoise' ? 'linear-gradient(135deg,#c47a1e,#4a2008 55%,#d99a3c)' : (c.swatch || c.frame?.color || '#222'); }
