import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export function exportGLB(group) {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(group, (buf) => resolve(new Blob([buf], { type: 'model/gltf-binary' })), reject, { binary: true, onlyVisible: true });
  });
}
