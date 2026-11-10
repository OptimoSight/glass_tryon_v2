// Run once on a machine with normal internet:  npm run fetch-model
import { mkdirSync, writeFileSync } from 'node:fs';
const url = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
mkdirSync('public/models', { recursive: true });
const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
writeFileSync('public/models/face_landmarker.task', Buffer.from(await r.arrayBuffer()));
console.log('saved public/models/face_landmarker.task');
