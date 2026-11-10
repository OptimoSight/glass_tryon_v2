import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Renders small transparent PNG previews of 3D frames (used by the catalogue cards). */
export function makeThumbnailer(w = 360, h = 180) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(w, h, false); r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
  const cam = new THREE.PerspectiveCamera(16, w / h, 1, 400); cam.position.set(0, 0.4, 39); cam.lookAt(0, -0.2, 0);
  const key = new THREE.DirectionalLight('#fff', 1.4); key.position.set(-20, 30, 40); scene.add(key);
  return (group) => {
    const wrap = new THREE.Group(); wrap.add(group); wrap.rotation.set(0.1, -0.62, 0); wrap.position.set(-2.4, 0.3, -3.5); scene.add(wrap);
    r.render(scene, cam); const url = r.domElement.toDataURL('image/png'); scene.remove(wrap); return url;
  };
}
