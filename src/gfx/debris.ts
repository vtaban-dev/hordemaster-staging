import * as THREE from 'three';
import { inkMaterial } from './ink';
import { Kit } from './kit';

const MAX = 72;
interface Bit { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: number; /** Its size against the plate everything is made from. */ s: THREE.Vector3; age: number; color: THREE.Color }
/** Solid pieces that fly off and stay on the floor for a while: armor plates, barrel staves, ice. One draw call. */
export class Debris {
  readonly mesh: THREE.InstancedMesh; private bits: Bit[] = [];
  constructor() {
    const k = new Kit(); k.box(0.3, 0.07, 0.22, { color: '#fff', gloss: 0.9 }, 0.03, 0.7);
    this.mesh = new THREE.InstancedMesh(k.build(), inkMaterial(false), MAX); this.mesh.setColorAt(0, new THREE.Color()); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.count = 0;
  }
  burst(at: { x: number; y: number; z: number }, n: number, colors: string[], speed: number, push = { x: 0, z: 0 }) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, k = speed * (0.4 + Math.random() * 0.8); if (this.bits.length >= MAX) this.bits.shift();
      this.bits.push({ p: new THREE.Vector3(at.x, at.y, at.z), v: new THREE.Vector3(Math.cos(a) * k + push.x * speed, speed * (0.5 + Math.random() * 0.7), Math.sin(a) * k + push.z * speed), r: new THREE.Euler(a, a * 2, 0), w: 6 + Math.random() * 12, s: new THREE.Vector3().setScalar(0.55 + Math.random() * 0.8), age: 0, color: new THREE.Color(colors[i % colors.length]) });
    }
  }
  /** One piece of a given size, in metres: a beam, a panel, half a roof. */
  piece(at: THREE.Vector3, v: THREE.Vector3, size: [number, number, number], color: string) {
    if (this.bits.length >= MAX) this.bits.shift();
    this.bits.push({ p: at.clone(), v: v.clone(), r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), w: (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 6), s: new THREE.Vector3(size[0] / 0.3, size[1] / 0.07, size[2] / 0.22), age: 0, color: new THREE.Color(color) });
  }
  update(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(); let n = 0;
    this.bits = this.bits.filter(b => (b.age += dt) < 6);
    for (const b of this.bits) {
      b.v.y -= 15 * dt; b.p.addScaledVector(b.v, dt); b.r.x += b.w * dt; b.r.z += b.w * 0.6 * dt;
      if (b.p.y < 0.05) { b.p.y = 0.05; b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; b.w *= 0.5; if (Math.abs(b.v.y) < 0.6) { b.v.set(0, 0, 0); b.w = 0; b.r.x = b.r.z = 0; } }
      m.compose(b.p, q.setFromEuler(b.r), s.copy(b.s).multiplyScalar(Math.min(1, (6 - b.age) * 2))); this.mesh.setMatrixAt(n, m); this.mesh.setColorAt(n++, b.color);
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true;
  }
}
