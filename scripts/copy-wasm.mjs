// Self-host the MediaPipe WASM runtime (no third-party CDN at runtime).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
if (existsSync(src)) { mkdirSync('public/wasm', { recursive: true }); cpSync(src, 'public/wasm', { recursive: true }); console.log('wasm copied'); }
