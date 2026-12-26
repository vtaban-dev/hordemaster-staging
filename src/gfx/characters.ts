import type { BossBody, BossDef } from '../rules/bosses';
import { dye, outfit } from './outfit';
import { markOf, MAX_PART_LEVEL, PART_SLOTS, type Look, type PartSlot } from '../rules/armor';
import * as THREE from 'three';
import type { FlyRole, Role } from '../rules/data';
import { boot, both, H, hand, INK, kits, muscleArm, trousers, type Dims, type Parts } from './body';
import { chairman, doorman, half, ohm, shortFuse, twoForOne } from './horde';
import { dealer, jackpot, landlord, reels, roulette, tanker } from './house';
import { inkMaterial, type InkMaterial } from './ink';
import { Kit, thrifty } from './kit';
import { weaponMesh, weaponModel } from './weapons';

/**
 * Jointed figures built from painted parts, facing +Z (so their right hand is at -X).
 * Legs walk and arms reach for the weapon with two-bone IK; there are no animation files.
 */
export type Figure = 'hero' | Exclude<Role, 'Boss' | FlyRole> | BossBody;

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), v4 = new THREE.Vector3(), foot = new THREE.Vector3(), m2 = new THREE.Matrix4(), e1 = new THREE.Euler();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4();

/** Closes the right half of an outline (top to bottom) into a symmetric one. */
const sym = (half: [number, number][]): [number, number][] => [...half, ...half.map(([x, y]): [number, number] => [-x, y]).reverse()];

/* The horde master: the 2013 suit made new. Hard-edged steel in overlapping layers over a black-green muscle suit, copper between the layers. Limbs are built for the left side and mirrored. */
interface Style { plate: string; steel: string; deep: string; trim: string; spot: string; glow: string; shape: 'plain' | 'med' | 'tech' | 'heavy' | 'fin' }
/** One look for each suit in the sheet: its paint, and what sticks out of it. */
const SUITS: Record<string, Style> = {
  BalancedProtection_Mk1: { plate: '#6f8bb5', steel: '#3f5478', deep: '#2c3a56', trim: '#c4702a', spot: '#ffb000', glow: '#45d8ff', shape: 'plain' },
  Restoration_Mk1: { plate: '#d3dcda', steel: '#4f8078', deep: '#2b4a48', trim: '#2fae6c', spot: '#8dffb0', glow: '#5dff9a', shape: 'med' },
  Techno_Mk1: { plate: '#7463c4', steel: '#43397e', deep: '#2b2553', trim: '#d052e8', spot: '#ff9bf5', glow: '#ff6bf0', shape: 'tech' },
  ElementalProtection_Mk1: { plate: '#3a93a0', steel: '#2a5665', deep: '#1c3a46', trim: '#d9b45c', spot: '#ffe08a', glow: '#7df0ff', shape: 'heavy' },
  KineticProtection_Mk1: { plate: '#8c9158', steel: '#565b3a', deep: '#383b28', trim: '#d9861e', spot: '#ffd23c', glow: '#ffbe3c', shape: 'heavy' },
  KineticAttack_Mk1: { plate: '#b52f3a', steel: '#54303b', deep: '#301e28', trim: '#d8d0c4', spot: '#ffd23c', glow: '#ff5a4a', shape: 'fin' },
  ElementalAttack_Mk1: { plate: '#3a4158', steel: '#262c3e', deep: '#191d2b', trim: '#ff6a1e', spot: '#ffb02e', glow: '#ff8a2a', shape: 'fin' },
};
/** Paint gets richer with every level: brighter plates, and trim that turns from copper to gold. */
function painted(s: Style, level: number): Style {
  const t = (level - 1) / (MAX_PART_LEVEL - 1), mix = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k * t).getHexString()}`, rich = new THREE.Color(s.plate).offsetHSL(0, 0.18 * t, 0.05 * t);
  return { ...s, plate: `#${rich.getHexString()}`, trim: mix(s.trim, '#ffc23a', 0.75) };
}
/** What a suit adds to the common frame: its own silhouette first, then more metal with every mark. */
function dress(p: Parts, { plate, steel, deep, trim, glow, shape }: Style, level: number) {
  const mark = markOf(level), { hips: h, chest: c, head: f, armL: l, legU: t, legL: g, pad } = p, on = { gloss: 0.85 }, lit = (k = 1.7) => ({ color: glow, glow: k });
  const spike = (k: Kit, from: [number, number, number], to: [number, number, number], r: number, color: string) => k.pipe(from, to, r, { color, ...on }, 0.002, 6);
  if (shape === 'heavy') {
    f.shell(sym([[0.05, 0.245], [0.15, 0.225], [0.165, 0.185], [0.05, 0.196]]), 0.03, { color: steel, rim: trim, R: 0.112, q: 1.2 }); f.shell(sym([[0.05, 0.04], [0.09, 0.03], [0.075, -0.025], [0.03, -0.035]]), 0.03, { color: plate, rim: trim, R: 0.108, q: 1.2 });
    both(s => { c.shell([[0.05, 0.67], [0.16, 0.71], [0.27, 0.66], [0.3, 0.54], [0.08, 0.54], [0.05, 0.58]], 0.034, { color: plate, rim: trim, R: 0.19, rot: [0, Math.PI, 0], scale: [s, 1, 1] }); c.shell([[0.1, 0.645], [0.2, 0.655], [0.2, 0.632], [0.1, 0.622]], 0.006, { color: deep, R: 0.223, rot: [0, Math.PI, 0], scale: [s, 1, 1] }); }); both(s => c.shell([[-0.06, 0.65], [0.05, 0.62], [0.07, 0.53], [-0.07, 0.53]], 0.03, { color: steel, rim: trim, R: 0.19, rot: [0, s * 1.25, 0], scale: [s, 1, 1] }));
    pad.box(0.28, 0.07, 0.33, { color: plate, ...on, at: [0.05, 0.165, 0], rot: [0, 0, -0.25] }, 0.03, 0.8); pad.box(0.2, 0.02, 0.34, { color: trim, ...on, at: [0.055, 0.14, 0], rot: [0, 0, -0.25] }, 0.008); pad.box(0.05, 0.19, 0.29, { color: steel, ...on, at: [0.225, 0.0, 0], rot: [0, 0, 0.14] }, 0.02, [1, 0.8]);
    l.shell([[-0.1, 0.06], [0.1, 0.06], [0.13, -0.08], [0.05, -0.24], [-0.05, -0.24], [-0.13, -0.08]], 0.03, { color: steel, rim: trim, R: 0.145, flare: -0.05, rot: [0, H + 0.4, 0] });
    t.shell([[-0.1, -0.05], [0.1, -0.05], [0.12, -0.2], [0.05, -0.31], [-0.05, -0.31], [-0.12, -0.2]], 0.03, { color: plate, rim: trim, R: 0.175, rot: [0, 1.5, 0] }); g.box(0.13, 0.05, 0.09, { color: steel, ...on, at: [0, 0.075, 0.165], rot: [-0.35, 0, 0] }, 0.018, 0.8);
  }
  if (shape === 'fin') {
    f.box(0.02, 0.11, 0.25, { color: trim, ...on, at: [0, 0.285, -0.055], rot: [-0.35, 0, 0] }, 0.008, [0.6, 0.45]); both(s => spike(f, [s * 0.115, 0.17, -0.02], [s * 0.165, 0.29, -0.19], 0.024, steel));
    both(s => { spike(c, [s * 0.2, 0.5, -0.24], [s * 0.3, 0.72, -0.4], 0.04, trim); c.shell([[0.06, 0.37], [0.24, 0.42], [0.23, 0.395], [0.07, 0.34]], 0.008, { ...lit(1.4), R: 0.316, q: 0.82, scale: [s, 1, 1] }); });
    for (const [x, z, k] of [[0.02, -0.09, 0.9], [0.09, 0, 1.15], [0.02, 0.09, 0.9]]) spike(pad, [x, 0.1, z], [x + 0.12 * k, 0.1 + 0.17 * k, z * 1.7 - 0.05], 0.04, trim);
    l.box(0.022, 0.25, 0.1, { color: trim, ...on, at: [0.135, -0.08, -0.075], rot: [0.32, 0.5, 0] }, 0.009, [0.7, 0.35]); spike(g, [0, 0.03, 0.14], [0, 0.17, 0.27], 0.045, trim); g.box(0.02, 0.2, 0.08, { color: trim, ...on, at: [0, -0.15, -0.135], rot: [-0.25, 0, 0] }, 0.008, [0.7, 0.35]);
  }
  if (shape === 'tech') {
    both(s => { f.cyl(0.042, 0.04, { color: deep, at: [s * 0.13, 0.13, -0.01], rot: [0, 0, H] }, 8); f.cyl(0.026, 0.046, { ...lit(), at: [s * 0.131, 0.13, -0.01], rot: [0, 0, H] }, 8); }); f.pipe([0.135, 0.15, -0.03], [0.15, 0.36, -0.09], 0.009, { color: deep }, 0.005, 5); f.ball(0.013, { ...lit(2), at: [0.15, 0.365, -0.092] }, 6, 5);
    c.geo(new THREE.TorusGeometry(0.075, 0.016, 6, 8), { color: trim, ...on, at: [0, 0.36, 0.262], rot: [-0.06, 0, 0] }, true); c.cyl(0.055, 0.03, { ...lit(1.8), at: [0, 0.36, 0.258], rot: [H - 0.06, 0, 0] }, 8); both(s => { c.box(0.07, 0.24, 0.05, { color: deep, ...on, at: [s * 0.23, 0.5, -0.32], rot: [-0.25, 0, s * -0.35] }, 0.016, 0.7); c.box(0.02, 0.17, 0.055, { ...lit(1.5), at: [s * 0.232, 0.51, -0.325], rot: [-0.25, 0, s * -0.35] }, 0.006); });
    pad.cyl(0.075, 0.05, { color: deep, ...on, at: [0.09, 0.135, 0], rot: [0, 0, -0.45] }, 8); pad.cyl(0.05, 0.06, { ...lit(), at: [0.092, 0.14, 0], rot: [0, 0, -0.45] }, 8);
    for (const y of [-0.05, -0.12, -0.19]) l.tube([[y, 0.128 + y * 0.12, 0.13 + y * 0.12], [y + 0.02, 0.128 + y * 0.12, 0.13 + y * 0.12]], lit(1.3), 10, false);
    t.shell([[-0.02, -0.08], [0.02, -0.08], [0.015, -0.31], [-0.015, -0.31]], 0.012, { ...lit(1.4), R: 0.17, rot: [0, 1.05, 0] }); g.shell([[-0.018, -0.06], [0.018, -0.06], [0.012, -0.28], [-0.012, -0.28]], 0.01, { ...lit(1.4), R: 0.14, flare: -0.12, rot: [0, 1.2, 0] });
  }
  if (shape === 'med') {
    both(s => { f.cyl(0.05, 0.035, { color: trim, ...on, at: [s * 0.13, 0.12, -0.015], rot: [0, 0, H] }, 10); f.box(0.05, 0.05, 0.014, { ...lit(1.3), at: [s * 0.14, 0.12, -0.015], rot: [0, H, 0] }, 0.012); });
    both(s => { c.tube([[-0.15, 0.03, 0.03], [-0.12, 0.052, 0.052], [0.12, 0.052, 0.052], [0.15, 0.03, 0.03]], { ...lit(0.9), at: [s * 0.24, 0.4, -0.29], rot: [0.05, 0, s * 0.2] }, 10); for (const y of [-0.1, 0.1]) c.cyl(0.06, 0.035, { color: deep, ...on, at: [s * (0.24 - y * 0.2), 0.4 + y, -0.29], rot: [0.05, 0, s * 0.2] }, 10); });
    pad.box(0.06, 0.035, 0.17, { ...lit(1.2), at: [0.085, 0.142, 0], rot: [0, 0, -0.4] }, 0.01); pad.box(0.15, 0.03, 0.06, { ...lit(1.2), at: [0.085, 0.143, 0], rot: [0, 0, -0.4] }, 0.01);
    l.cyl(0.032, 0.17, { ...lit(1), at: [0.135, -0.09, -0.04], rot: [0, 0, 0.1] }, 8); for (const y of [-0.17, -0.01]) l.cyl(0.04, 0.03, { color: deep, ...on, at: [0.135 - y * 0.05, y, -0.04] }, 8);
    t.tube([[-0.29, 0.02, 0.02], [-0.27, 0.036, 0.036], [-0.12, 0.036, 0.036], [-0.1, 0.02, 0.02]], { ...lit(0.9), at: [0.19, 0, -0.02] }, 8); t.box(0.06, 0.04, 0.1, { color: trim, ...on, at: [0.18, -0.19, -0.02] }, 0.012); g.box(0.09, 0.035, 0.03, { ...lit(1.2), at: [0, 0.03, 0.165] }, 0.01);
  }
  // the levels between the marks: each one bolts something new onto all four pieces
  if (level > 1) { // metal bands
    both(s => { f.shell([[-0.05, 0.1], [0.045, 0.112], [0.045, 0.082], [-0.04, 0.066]], 0.014, { color: trim, ...on, R: 0.128, q: 1.15, rot: [0, s * 1.75, 0], scale: [s, 1, 1] }); c.shell([[0.05, 0.5], [0.22, 0.49], [0.24, 0.462], [0.05, 0.47]], 0.016, { color: trim, ...on, R: 0.302, q: 0.84, prof: [[0.27, 0.036], [0.42, 0.04], [0.54, -0.035]], rot: [0, Math.PI, 0], scale: [s, 1, 1] }); c.shell([[0.12, 0.145], [0.25, 0.185], [0.25, 0.155], [0.12, 0.112]], 0.014, { color: trim, ...on, R: 0.24, q: 0.86, flare: -0.18, scale: [s, 1, 1] }); });
    l.tube([[-0.225, 0.112, 0.114], [-0.185, 0.12, 0.122]], { color: trim, ...on }, 8, false); t.tube([[-0.125, 0.176, 0.176], [-0.085, 0.18, 0.18]], { color: trim, ...on }, 12, false);
  }
  if (level > 2) { // running lights
    both(s => { f.box(0.014, 0.02, 0.08, { ...lit(1.6), at: [s * 0.118, 0.165, -0.03] }, 0.004); c.box(0.03, 0.09, 0.03, { ...lit(1.6), at: [s * 0.3, 0.2, 0.09], rot: [0, 0, s * -0.12] }, 0.008); c.cyl(0.03, 0.02, { ...lit(1.8), at: [s * 0.215, 0.4, -0.292], rot: [H, 0, 0] }, 8); });
    pad.box(0.1, 0.03, 0.045, { ...lit(1.6), at: [0.17, 0.115, 0], rot: [0, 0, -0.6] }, 0.01); t.box(0.03, 0.13, 0.045, { ...lit(1.4), at: [0.168, -0.2, 0.05], rot: [0, -0.3, 0.05] }, 0.01);
  }
  if (level > 3) { // bolted armor
    f.shell(sym([[0.042, 0.045], [0.085, 0.04], [0.075, -0.02], [0.03, -0.035]]), 0.018, { color: steel, rim: trim, R: 0.113, q: 1.2 }); c.shell(sym([[0.06, 0.15], [0.105, 0.11], [0.09, 0.0], [0.045, -0.03]]), 0.024, { color: steel, rim: trim, R: 0.24, q: 0.84, flare: -0.1 });
    pad.box(0.05, 0.17, 0.27, { color: steel, ...on, at: [0.215, 0.0, 0], rot: [0, 0, 0.16] }, 0.018, [1, 0.82]); pad.box(0.054, 0.025, 0.275, { color: trim, ...on, at: [0.222, -0.05, 0], rot: [0, 0, 0.16] }, 0.008); t.shell([[-0.08, -0.13], [0.07, -0.11], [0.09, -0.21], [0.04, -0.29], [-0.05, -0.29], [-0.08, -0.2]], 0.022, { color: plate, rim: trim, R: 0.176, rot: [0, 0.35, 0] });
    both(s => f.shell([[0.05, 0.07], [0.115, 0.085], [0.12, 0.02], [0.08, -0.03], [0.05, -0.02]], 0.02, { color: steel, rim: trim, R: 0.142, rot: [0, Math.PI, 0], scale: [s, 1, 1] })); both(s => { c.shell([[-0.09, 0.3], [0.09, 0.3], [0.08, 0.14], [-0.02, 0.08], [-0.08, 0.14]], 0.03, { color: plate, rim: trim, R: 0.285, q: 0.86, flare: -0.15, rot: [0, s * H, 0], scale: [s, 1, 1] }); h.box(0.06, 0.13, 0.12, { color: steel, ...on, at: [s * 0.275, 0.03, 0.02], rot: [0, 0, s * 0.2] }, 0.02, 0.85); });
    l.shell(sym([[0.05, 0.09], [0.085, 0.03], [0.05, -0.05]]), 0.032, { color: plate, rim: trim, R: 0.115, rot: [0, Math.PI, 0] }); g.shell([[-0.06, -0.04], [0.06, -0.02], [0.07, -0.16], [0.02, -0.3], [-0.04, -0.29], [-0.07, -0.15]], 0.026, { color: plate, rim: trim, R: 0.142, flare: -0.13, rot: [0, 1.6, 0] });
  }
  if (level > 5) { // broad blades, swept back
    const blade = (k: Kit, w: number, hi: number, d: number, at: [number, number, number], rot: [number, number, number]) => { k.box(w, hi, d, { color: steel, ...on, at, rot }, w * 0.35, [0.7, 0.4]); k.box(w * 1.25, hi * 0.16, d * 1.06, { color: trim, ...on, at: [at[0], at[1] - hi * 0.12, at[2]], rot }, w * 0.3, 0.94); };
    both(s => { blade(f, 0.032, 0.15, 0.13, [s * 0.128, 0.235, -0.07], [-0.75, 0, s * -0.12]); blade(c, 0.05, 0.3, 0.15, [s * 0.235, 0.56, -0.34], [-0.55, 0, s * -0.4]); });
    blade(pad, 0.06, 0.2, 0.24, [0.13, 0.2, -0.02], [-0.12, 0, -0.62]); blade(l, 0.032, 0.24, 0.13, [0.15, -0.03, -0.06], [-0.3, 0.45, -0.08]); g.box(0.1, 0.13, 0.05, { color: trim, ...on, at: [0, 0.12, 0.168], rot: [0.32, 0, 0] }, 0.015, [0.45, 0.6]);
  }
  if (level > 6) { // power lines
    f.box(0.025, 0.13, 0.02, { ...lit(1.8), at: [0, 0.15, -0.168], rot: [-0.12, 0, 0] }, 0.006); both(s => { c.shell([[0.09, 0.44], [0.115, 0.44], [0.2, 0.27], [0.18, 0.25]], 0.01, { ...lit(1.7), R: 0.3, q: 0.84, prof: [[0.18, 0], [0.27, 0.036], [0.42, 0.04], [0.54, -0.035]], rot: [0, Math.PI, 0], scale: [s, 1, 1] }); c.shell([[0.055, 0.14], [0.07, 0.14], [0.05, 0.0], [0.038, 0.0]], 0.01, { ...lit(1.6), R: 0.245, q: 0.84, flare: -0.1, scale: [s, 1, 1] }); });
    for (const y of [-0.02, -0.07, -0.12]) l.box(0.02, 0.018, 0.1, { ...lit(1.6), at: [0.122 + y * 0.1, y, 0.03] }, 0.005); g.shell(sym([[0.055, -0.13], [0.068, -0.13], [0.05, -0.33], [0.04, -0.33]]), 0.01, { ...lit(1.5), R: 0.143, flare: -0.125 }); t.shell([[-0.1, -0.11], [-0.075, -0.11], [-0.06, -0.3], [-0.08, -0.3]], 0.01, { ...lit(1.5), R: 0.172, rot: [0, 0.35, 0] });
  }
  if (level > 7) { // the heavy outer layer
    f.box(0.03, 0.09, 0.26, { color: trim, ...on, at: [0, 0.3, -0.04], rot: [-0.25, 0, 0] }, 0.01, [0.6, 0.55]); both(s => { c.shell([[0.055, 0.66], [0.2, 0.7], [0.29, 0.64], [0.28, 0.54], [0.09, 0.54], [0.055, 0.58]], 0.03, { color: plate, rim: trim, R: 0.2, rot: [0, Math.PI, 0], scale: [s, 1, 1] }); c.shell([[0.11, 0.655], [0.2, 0.675], [0.2, 0.655], [0.11, 0.635]], 0.006, { color: deep, R: 0.229, rot: [0, Math.PI, 0], scale: [s, 1, 1] }); }); both(s => { c.shell([[0.03, 0.44], [0.2, 0.44], [0.24, 0.37], [0.13, 0.33], [0.05, 0.35]], 0.022, { color: plate, rim: trim, R: 0.325, q: 0.82, prof: [[0.3, 0.026], [0.42, 0.032], [0.515, -0.045]], scale: [s, 1, 1] }); h.shell([[-0.09, 0.02], [0.08, 0.02], [0.1, -0.12], [0.03, -0.27], [-0.05, -0.27], [-0.1, -0.12]], 0.024, { color: plate, rim: trim, R: 0.3, q: 0.9, flare: 0.3, rot: [0, s * H, 0], scale: [s, 1, 1] }); });
    pad.box(0.3, 0.05, 0.3, { color: plate, ...on, at: [0.07, 0.185, 0], rot: [0, 0, -0.3] }, 0.022, 0.75); pad.box(0.31, 0.018, 0.31, { color: trim, ...on, at: [0.065, 0.158, 0], rot: [0, 0, -0.3] }, 0.008, 0.95); l.shell([[-0.1, 0.0], [0.08, 0.02], [0.11, -0.08], [0.05, -0.21], [-0.05, -0.21], [-0.1, -0.1]], 0.024, { color: plate, rim: trim, R: 0.155, flare: -0.12, rot: [0, H + 0.5, 0] });
    t.shell([[-0.09, -0.12], [0.09, -0.12], [0.1, -0.24], [0.04, -0.33], [-0.05, -0.33], [-0.1, -0.22]], 0.026, { color: plate, rim: trim, R: 0.185, rot: [0, 1.45, 0] }); g.box(0.022, 0.2, 0.1, { color: trim, ...on, at: [0.165, -0.2, -0.05], rot: [0.25, 0.4, 0] }, 0.009, [0.7, 0.4]);
  }
  if (mark > 1) {
    f.shell(sym([[0.022, 0.285], [0.034, 0.23], [0.026, 0.19]]), 0.022, { color: steel, rim: trim, R: 0.122, q: 1.2, prof: [[0.166, 0.006], [0.205, 0], [0.285, -0.03]] });
    both(s => { c.shell([[0.06, 0.5], [0.23, 0.49], [0.28, 0.42], [0.1, 0.42]], 0.022, { color: steel, rim: trim, R: 0.305, q: 0.82, prof: [[0.3, 0.026], [0.42, 0.028], [0.515, -0.045]], scale: [s, 1, 1] }); h.shell([[-0.07, 0.03], [0.06, 0.03], [0.07, -0.05], [0.0, -0.11], [-0.07, -0.05]], 0.02, { color: steel, rim: trim, R: 0.285, q: 0.9, flare: 0.32, rot: [0, s * H, 0], scale: [s, 1, 1] }); });
    pad.shell([[-0.1, 0.12], [0.02, 0.16], [0.02, -0.16], [-0.1, -0.12]], 0.022, { color: steel, rim: trim, R: 0.188, q: 1.04, prof: [[-0.18, -0.085], [-0.135, -0.022], [-0.07, 0], [0.07, 0], [0.135, -0.022], [0.18, -0.085]], rot: [-H, 0, 0], at: [0, -0.012, 0] });
    l.shell([[-0.1, 0.07], [0.09, 0.07], [0.1, 0.01], [-0.1, 0.0]], 0.02, { color: steel, rim: trim, R: 0.142, rot: [0, H + 0.4, 0] });
    t.shell(sym([[0.07, -0.33], [0.08, -0.38], [0.05, -0.43]]), 0.022, { color: steel, rim: trim, R: 0.135, rot: [0, 0.1, 0] }); g.shell(sym([[0.05, 0.12], [0.06, 0.05], [0.03, 0.0]]), 0.018, { color: steel, rim: trim, R: 0.158, prof: [[-0.1, 0.012], [0.02, 0.02], [0.155, -0.01]] });
  }
  if (mark > 2) {
    f.shell(sym([[0.007, 0.28], [0.011, 0.23], [0.007, 0.196]]), 0.008, { ...lit(1.8), R: 0.144, q: 1.2, prof: [[0.166, 0.006], [0.205, 0], [0.285, -0.03]] }); both(s => f.shell([[-0.03, 0.2], [0.05, 0.215], [0.055, 0.19], [-0.03, 0.18]], 0.01, { ...lit(1.2), R: 0.118, q: 1.1, rot: [0, s * 1.6, 0], scale: [s, 1, 1] }));
    both(s => c.shell([[0.11, 0.468], [0.23, 0.458], [0.24, 0.443], [0.11, 0.45]], 0.007, { ...lit(1.7), R: 0.33, q: 0.82, prof: [[0.3, 0.026], [0.42, 0.028], [0.515, -0.045]], scale: [s, 1, 1] }));
    pad.shell([[-0.055, 0.12], [-0.03, 0.13], [-0.03, -0.13], [-0.055, -0.12]], 0.008, { ...lit(1.7), R: 0.212, q: 1.04, prof: [[-0.135, -0.022], [-0.07, 0], [0.07, 0], [0.135, -0.022]], rot: [-H, 0, 0], at: [0, -0.012, 0] }); pad.box(0.05, 0.12, 0.2, { color: plate, ...on, at: [-0.13, 0.13, 0], rot: [0, 0, 0.3] }, 0.018, [0.8, 0.7]);
    l.shell([[-0.06, 0.045], [0.06, 0.045], [0.06, 0.03], [-0.06, 0.03]], 0.007, { ...lit(1.7), R: 0.163, rot: [0, H + 0.4, 0] }); t.shell(sym([[0.035, -0.365], [0.03, -0.385]]), 0.007, { ...lit(1.6), R: 0.158, rot: [0, 0.1, 0] }); g.shell(sym([[0.012, 0.09], [0.018, 0.055], [0.008, 0.025]]), 0.008, { ...lit(1.8), R: 0.177, prof: [[-0.1, 0.012], [0.02, 0.02], [0.155, -0.01]] });
  }
}

function hero(style = SUITS.BalancedProtection_Mk1, level = 1): [Dims, Parts] {
  const p = kits(), { plate, steel, deep, trim: copper, spot: yellow, glow: cyan } = style, suit = '#1d2f30', rib = '#2f4746', dark = '#14171f';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g, pad } = p;
  // the plates are drawn heavy, then the whole suit is drawn in to an athletic build
  h.push([0, 0, 0], [0, 0, 0], [0.81, 1, 0.83]); c.push([0, 0, 0], [0, 0, 0], [0.8, 1, 0.79]); pad.push([-0.01, -0.008, 0], [0, 0, 0], [0.62, 0.68, 0.66]); u.push([0, 0, 0], [0, 0, 0], [0.72, 1, 0.72]); l.push([0, 0, 0], [0, 0, 0], [0.7, 1, 0.7]); t.push([0, 0, 0], [0, 0, 0], [0.73, 1, 0.75]); g.push([0, 0, 0], [0, 0, 0], [0.68, 1, 0.74]);
  // girdle and hanging hip plates
  h.tube([[-0.18, 0.15, 0.14], [-0.06, 0.2, 0.165], [0.06, 0.19, 0.155], [0.14, 0.175, 0.145]], { color: suit, gloss: 0.5 }, 18);
  for (const r of [0, Math.PI]) h.shell(sym([[0.1, 0.125], [0.2, 0.135], [0.31, 0.12], [0.31, 0.03], [0.17, 0.02], [0.08, -0.025]]), 0.032, { color: plate, rim: deep, R: 0.2, q: 0.84, rot: [0, r, 0] });
  h.shell(sym([[0.045, 0.115], [0.062, 0.07], [0.035, 0.0]]), 0.026, { color: copper, R: 0.232, q: 0.84 }); h.shell(sym([[0.02, 0.09], [0.028, 0.068], [0.014, 0.035]]), 0.01, { color: yellow, glow: 1.5, R: 0.258, q: 0.84 });
  h.shell(sym([[0.075, 0.0], [0.085, -0.06], [0.04, -0.19]]), 0.028, { color: steel, rim: dark, R: 0.19, q: 0.86, flare: 0.1 }); h.shell(sym([[0.11, 0.0], [0.12, -0.09], [0.06, -0.17]]), 0.03, { color: steel, rim: dark, R: 0.2, q: 0.86, flare: 0.1, rot: [0, Math.PI, 0] });
  both(s => {
    h.shell([[-0.12, 0.05], [0.11, 0.05], [0.14, -0.08], [0.08, -0.22], [-0.05, -0.24], [-0.13, -0.12]], 0.03, { color: steel, rim: dark, R: 0.225, q: 0.9, flare: 0.32, rot: [0, s * H, 0], scale: [s, 1, 1] });
    h.shell([[-0.095, 0.045], [0.085, 0.045], [0.105, -0.05], [0.05, -0.13], [-0.045, -0.14], [-0.1, -0.06]], 0.03, { color: plate, R: 0.25, q: 0.9, flare: 0.32, rot: [0, s * H, 0], scale: [s, 1, 1] });
    h.box(0.1, 0.11, 0.075, { color: deep, at: [s * 0.12, 0.0, -0.205] }, 0.02); h.box(0.104, 0.035, 0.08, { color: copper, at: [s * 0.12, 0.04, -0.206] }, 0.01);
  });
  h.shell(sym([[0.05, 0.128], [0.062, 0.075], [0.04, 0.012]]), 0.016, { color: steel, rim: copper, R: 0.23, q: 0.84, rot: [0, Math.PI, 0] }); h.shell(sym([[0.018, 0.095], [0.022, 0.072], [0.012, 0.045]]), 0.006, { color: dark, R: 0.246, q: 0.84, rot: [0, Math.PI, 0] });
  h.shell(sym([[0.072, -0.02], [0.08, -0.085], [0.042, -0.142]]), 0.014, { color: plate, rim: copper, R: 0.228, q: 0.86, flare: 0.1, rot: [0, Math.PI, 0] }); both(s => { h.box(0.03, 0.045, 0.012, { color: steel, gloss: 0.8, at: [s * 0.12, 0.018, -0.248] }, 0.005); h.shell([[0.205, 0.115], [0.225, 0.115], [0.225, 0.03], [0.205, 0.03]], 0.006, { color: dark, R: 0.231, q: 0.84, rot: [0, Math.PI, 0], scale: [s, 1, 1] }); });
  // trunk: a thick waist under a wide chest
  c.tube([[-0.06, 0.196, 0.164], [0.05, 0.2, 0.164], [0.18, 0.234, 0.176], [0.34, 0.262, 0.18], [0.45, 0.24, 0.16], [0.55, 0.12, 0.11]], { color: suit, gloss: 0.5 }, 20);
  c.shell(sym([[0.068, 0.055], [0.113, 0.03], [0.085, -0.03], [0.05, -0.05]]), 0.03, { color: steel, rim: dark, R: 0.2, q: 0.84 }); c.shell(sym([[0.112, 0.165], [0.15, 0.13], [0.118, 0.06], [0.068, 0.07]]), 0.034, { color: plate, rim: dark, R: 0.21, q: 0.84, flare: -0.12 });
  for (const r of [0, Math.PI]) both(s => c.shell([[0.14, 0.03], [0.178, 0.15], [0.28, 0.2], [0.305, 0.06], [0.265, -0.04], [0.115, -0.045]], 0.026, { color: r ? steel : plate, rim: dark, R: 0.21, q: 0.86, flare: -0.18, rot: [0, r, 0], scale: [s, 1, 1] }));
  // breastplate: copper underlay, two heavy pectoral plates, collar blocks
  c.shell(sym([[0.29, 0.44], [0.32, 0.27], [0.2, 0.175], [0.05, 0.16]]), 0.024, { color: copper, rim: dark, R: 0.25, q: 0.8, prof: [[0.16, -0.012], [0.24, 0.018], [0.4, 0.01]] });
  both(s => {
    c.shell([[0.014, 0.4], [0.31, 0.42], [0.32, 0.31], [0.25, 0.225], [0.11, 0.195], [0.014, 0.235]], 0.036, { color: steel, rim: dark, bevel: 0.014, R: 0.255, q: 0.82, prof: [[0.19, -0.012], [0.265, 0.024], [0.42, 0.03]], scale: [s, 1, 1] });
    c.shell([[0.014, 0.475], [0.1, 0.515], [0.21, 0.505], [0.305, 0.44], [0.322, 0.36], [0.27, 0.315], [0.15, 0.3], [0.075, 0.335], [0.014, 0.33]], 0.044, { color: plate, rim: dark, bevel: 0.016, R: 0.268, q: 0.82, prof: [[0.3, 0.026], [0.42, 0.032], [0.515, -0.045]], scale: [s, 1, 1] });
    c.shell([[0.115, 0.29], [0.215, 0.305], [0.2, 0.285], [0.12, 0.27]], 0.01, { color: dark, R: 0.291, q: 0.82, prof: [[0.265, 0.024], [0.42, 0.03]], scale: [s, 1, 1] }); c.shell([[0.13, 0.255], [0.205, 0.27], [0.19, 0.25], [0.135, 0.237]], 0.01, { color: dark, R: 0.289, q: 0.82, prof: [[0.19, -0.012], [0.265, 0.024], [0.42, 0.03]], scale: [s, 1, 1] });
    c.shell([[0.2, 0.455], [0.235, 0.435], [0.215, 0.345], [0.18, 0.335]], 0.008, { color: s > 0 ? yellow : copper, R: 0.311, q: 0.82, prof: [[0.3, 0.026], [0.42, 0.032], [0.515, -0.045]], scale: [s, 1, 1] });
    c.box(0.13, 0.085, 0.17, { color: steel, gloss: 0.8, at: [s * 0.135, 0.545, 0.045], rot: [0.5, s * 0.2, s * -0.2] }, 0.028, [0.86, 0.8]); c.box(0.085, 0.03, 0.1, { color: plate, gloss: 0.8, at: [s * 0.135, 0.592, 0.066], rot: [0.5, s * 0.2, s * -0.2] }, 0.012);
  });
  c.shell(sym([[0.05, 0.5], [0.075, 0.44], [0.05, 0.33], [0.062, 0.27], [0.03, 0.19]]), 0.034, { color: steel, rim: copper, bevel: 0.013, R: 0.292, q: 0.82, prof: [[0.19, -0.02], [0.27, 0.022], [0.42, 0.028], [0.5, -0.025]] });
  c.shell(sym([[0.013, 0.42], [0.02, 0.37], [0.009, 0.3]]), 0.01, { color: cyan, glow: 1.9, R: 0.325, q: 0.82, prof: [[0.27, 0.022], [0.42, 0.028]] });
  // back, the side the player looks at: blades, segmented spine, power pack with twin exhausts
  c.shell(sym([[0.18, 0.54], [0.31, 0.46], [0.33, 0.3], [0.22, 0.17], [0.07, 0.13]]), 0.024, { color: copper, rim: dark, R: 0.25, q: 0.8, prof: [[0.16, -0.008], [0.26, 0.02], [0.42, 0.012], [0.54, -0.05]], rot: [0, Math.PI, 0] });
  both(s => {
    c.shell([[0.05, 0.52], [0.17, 0.53], [0.3, 0.45], [0.32, 0.33], [0.2, 0.215], [0.05, 0.19]], 0.042, { color: plate, bevel: 0.016, R: 0.255, q: 0.82, prof: [[0.18, 0], [0.27, 0.036], [0.42, 0.04], [0.54, -0.035]], rot: [0, Math.PI, 0], scale: [s, 1, 1] });
    c.tube([[-0.13, 0.03, 0.03], [-0.11, 0.05, 0.05], [0.06, 0.054, 0.054], [0.1, 0.034, 0.034]], { color: deep, gloss: 0.9, at: [s * 0.112, 0.32, -0.318], rot: [0.08, 0, s * 0.1] }, 8, false); c.cyl(0.034, 0.02, { color: '#ff8a28', glow: 2, at: [s * 0.125, 0.19, -0.309], rot: [0.08, 0, s * 0.1] }, 8);
    for (const y of [0.29, 0.36]) c.cyl(0.058, 0.02, { color: copper, at: [s * (0.117 - (y - 0.29) * 0.1), y, -0.318], rot: [0.08, 0, s * 0.1] }, 8);
  });
  both(s => {
    const on = { q: 0.82, prof: [[0.18, 0], [0.27, 0.036], [0.42, 0.04], [0.54, -0.035]] as [number, number][], rot: [0, Math.PI, 0] as [number, number, number], scale: [s, 1, 1] as [number, number, number] };
    c.shell([[0.195, 0.475], [0.27, 0.435], [0.29, 0.35], [0.225, 0.272], [0.195, 0.285]], 0.012, { ...on, color: steel, rim: copper, R: 0.295 }); for (let i = 0; i < 4; i++) c.shell([[0.208, 0.425 - i * 0.032], [0.266 - i * 0.004, 0.41 - i * 0.032], [0.266 - i * 0.004, 0.398 - i * 0.032], [0.208, 0.413 - i * 0.032]], 0.005, { ...on, color: dark, R: 0.306 });
    c.shell([[0.105, 0.512], [0.165, 0.515], [0.185, 0.492], [0.105, 0.486]], 0.012, { ...on, color: deep, rim: dark, R: 0.295 });
    c.cyl(0.024, 0.03, { color: copper, at: [s * 0.1, 0.436, -0.309], rot: [0.08, 0, s * 0.1] }, 8); c.pipe([s * 0.1, 0.45, -0.308], [s * 0.088, 0.535, -0.255], 0.015, { color: dark, gloss: 0.7 }, 0.015, 7); c.pipe([s * 0.088, 0.535, -0.255], [s * 0.08, 0.575, -0.165], 0.015, { color: dark, gloss: 0.7 }, 0.015, 7);
    c.pipe([s * 0.06, 0.2, -0.3], [s * 0.1, 0.1, -0.2], 0.014, { color: dark, gloss: 0.7 }, 0.014, 7); c.pipe([s * 0.1, 0.1, -0.2], [s * 0.1, 0.0, -0.18], 0.014, { color: dark, gloss: 0.7 }, 0.014, 7);
    for (let i = 0; i < 3; i++) c.shell([[0.05, 0.125 - i * 0.05], [0.15, 0.15 - i * 0.05], [0.15, 0.125 - i * 0.05], [0.05, 0.1 - i * 0.05]], 0.014, { color: rib, R: 0.204, q: 0.84, rot: [0, Math.PI, 0], scale: [s, 1, 1] });
    for (const y of [0.385, 0.49]) c.cyl(0.011, 0.012, { color: copper, at: [s * 0.052, y, -0.378 + (y - 0.385) * 0.12], rot: [H, 0, 0] }, 6);
  });
  c.box(0.17, 0.34, 0.15, { color: steel, gloss: 0.8, at: [0, 0.35, -0.29], rot: [0.08, 0, 0] }, 0.04, [1.2, 0.8]); c.box(0.13, 0.13, 0.05, { color: plate, gloss: 0.8, at: [0, 0.43, -0.352], rot: [0.12, 0, 0] }, 0.022, 1.15); c.box(0.085, 0.022, 0.03, { color: yellow, at: [0, 0.445, -0.372], rot: [0.12, 0, 0] }, 0.006);
  for (let i = 0; i < 3; i++) c.box(0.075 - i * 0.008, 0.02, 0.03, { color: cyan, glow: 1.5, at: [0, 0.335 - i * 0.038, -0.362 + i * 0.002], rot: [0.08, 0, 0] }, 0.005); for (let i = 0; i < 4; i++) c.box(0.09, 0.042, 0.06, { color: i % 2 ? deep : steel, gloss: 0.8, at: [0, 0.15 - i * 0.052, -0.186 + i * 0.004] }, 0.014);
  // yoke: ties the shoulders to the neck
  both(s => { c.box(0.24, 0.1, 0.21, { color: steel, gloss: 0.8, at: [s * 0.225, 0.5, -0.03], rot: [0, 0, s * -0.3] }, 0.034, [0.85, 0.7]); c.box(0.13, 0.03, 0.12, { color: copper, gloss: 0.8, at: [s * 0.215, 0.555, -0.035], rot: [0, 0, s * -0.3] }, 0.01); });
  // collar
  c.tube([[0.5, 0.16, 0.14, 0, -0.005], [0.565, 0.135, 0.125, 0, -0.005], [0.6, 0.128, 0.12, 0, -0.01]], { color: deep, gloss: 0.8 }, 10, false); const rear: [number, number, number] = [0, Math.PI, 0];
  c.shell(sym([[0.115, 0.65], [0.2, 0.595], [0.2, 0.53]]), 0.014, { color: dark, R: 0.128, rot: rear }); for (let i = 0; i < 3; i++) c.shell(sym([[0.03, 0.642 - i * 0.038], [0.034, 0.612 - i * 0.038]]), 0.024, { color: i % 2 ? deep : steel, rim: dark, R: 0.136, rot: rear });
  both(s => { c.shell([[0.044, 0.662], [0.118, 0.65], [0.196, 0.592], [0.196, 0.535], [0.044, 0.535]], 0.024, { color: plate, rim: copper, R: 0.138, rot: rear, scale: [s, 1, 1] }); c.shell([[0.07, 0.625], [0.118, 0.615], [0.118, 0.6], [0.07, 0.61]], 0.005, { color: dark, R: 0.161, rot: rear, scale: [s, 1, 1] }); });
  c.tube([[0.5, 0.082, 0.085], [0.6, 0.07, 0.075, 0, 0.0], [0.67, 0.068, 0.072, 0, 0.008]], { color: suit, gloss: 0.5 }, 14);
  helmet(f, plate, steel, dark, copper);
  // shoulders: big stacked plates that curl over and down the arm
  const over: [number, number, number] = [-H, 0, 0];
  pad.shell([[0.1, 0.15], [0.3, 0.14], [0.36, 0.06], [0.36, -0.06], [0.3, -0.14], [0.1, -0.15]], 0.026, { color: steel, rim: dark, R: 0.14, q: 1, prof: [[-0.18, -0.085], [-0.135, -0.022], [-0.07, 0], [0.07, 0], [0.135, -0.022], [0.18, -0.085]], rot: over, at: [0.004, -0.055, 0] });
  pad.shell([[-0.15, 0.1], [-0.07, 0.17], [0.12, 0.178], [0.225, 0.14], [0.262, 0.05], [0.262, -0.05], [0.225, -0.14], [0.12, -0.178], [-0.07, -0.17], [-0.15, -0.1]], 0.045, { color: plate, rim: copper, bevel: 0.017, R: 0.142, q: 1.04, prof: [[-0.18, -0.085], [-0.135, -0.022], [-0.07, 0], [0.07, 0], [0.135, -0.022], [0.18, -0.085]], rot: over, at: [0, -0.012, 0] });
  pad.shell([[-0.02, 0.075], [0.1, 0.09], [0.165, 0.05], [0.165, -0.05], [0.1, -0.09], [-0.02, -0.075]], 0.016, { color: copper, rim: dark, R: 0.185, q: 1.03, prof: [[-0.18, -0.085], [-0.135, -0.022], [-0.07, 0], [0.07, 0], [0.135, -0.022], [0.18, -0.085]], rot: over, at: [0, -0.012, 0] }); pad.shell([[0.19, 0.045], [0.222, 0.03], [0.222, -0.03], [0.19, -0.045]], 0.01, { color: yellow, R: 0.186, q: 1.03, rot: over, at: [0, -0.012, 0] });
  pad.box(0.06, 0.09, 0.2, { color: deep, gloss: 0.8, at: [-0.12, 0.05, 0], rot: [0, 0, 0.5] }, 0.022);
  // arms: muscle suit, plated outside, gauntlets heavier than the arm
  u.bulge([0, 0.07, 0], [0, -0.22, 0], 0.112, { color: suit, gloss: 0.5 }, 1.05); u.bulge([0, -0.05, 0.03], [0, -0.33, 0.015], 0.086, { color: suit, gloss: 0.5 }, 1.1); u.bulge([0, -0.04, -0.045], [0, -0.3, -0.02], 0.076, { color: rib, gloss: 0.5 }, 1);
  u.shell([[-0.09, -0.08], [0.09, -0.08], [0.1, -0.2], [0.04, -0.275], [-0.05, -0.27], [-0.1, -0.19]], 0.026, { color: plate, rim: dark, R: 0.096, rot: [0, H, 0] });
  l.bulge([0, 0.06, 0], [0, -0.3, 0], 0.08, { color: suit, gloss: 0.5 }); l.tube([[-0.265, 0.066, 0.068], [-0.23, 0.076, 0.08], [-0.05, 0.098, 0.1], [-0.02, 0.09, 0.092]], { color: steel, gloss: 0.8 }, 8, false);
  l.shell([[-0.12, 0.03], [-0.03, 0.075], [0.06, 0.07], [0.13, 0.0], [0.12, -0.14], [0.07, -0.25], [-0.06, -0.25], [-0.12, -0.13]], 0.032, { color: plate, rim: dark, R: 0.098, flare: -0.12, bevel: 0.014, rot: [0, H + 0.5, 0] });
  l.shell([[-0.06, -0.02], [0.04, 0.0], [0.065, -0.06], [0.05, -0.17], [-0.04, -0.17], [-0.065, -0.1]], 0.014, { color: steel, rim: copper, R: 0.128, flare: -0.12, rot: [0, H + 0.5, 0] }); l.shell([[-0.012, -0.035], [0.014, -0.03], [0.012, -0.14], [-0.01, -0.14]], 0.008, { color: cyan, glow: 1.6, R: 0.142, flare: -0.12, rot: [0, H + 0.5, 0] });
  l.shell([[-0.07, -0.05], [0.07, -0.05], [0.06, -0.2], [-0.06, -0.2]], 0.02, { color: deep, R: 0.09, flare: -0.12, rot: [0, -0.6, 0] }); hand(p, -0.305, 1, deep, plate, false, true);
  // thighs
  t.bulge([0, 0.08, 0], [0, -0.47, 0], 0.145, { color: suit, gloss: 0.5 }, 1.05, 0.6); t.bulge([0.02, -0.05, 0.06], [0.0, -0.42, 0.04], 0.095, { color: rib, gloss: 0.5 }, 0.9, 0.6);
  t.shell([[-0.09, -0.07], [0.06, -0.03], [0.13, -0.08], [0.13, -0.24], [0.07, -0.34], [-0.06, -0.34], [-0.11, -0.22]], 0.034, { color: plate, rim: dark, R: 0.138, bevel: 0.014, rot: [0, 0.35, 0] }); t.shell([[-0.045, -0.12], [0.06, -0.1], [0.075, -0.2], [0.03, -0.27], [-0.04, -0.27], [-0.06, -0.19]], 0.014, { color: steel, rim: copper, R: 0.17, rot: [0, 0.35, 0] });
  t.shell([[-0.08, -0.1], [0.08, -0.1], [0.07, -0.3], [-0.06, -0.33]], 0.026, { color: steel, rim: dark, R: 0.138, rot: [0, 1.75, 0] }); t.shell([[-0.3, -0.355], [0.3, -0.355], [0.3, -0.385], [-0.3, -0.385]], 0.014, { color: copper, R: 0.115 });
  t.shell(sym([[0.05, -0.12], [0.072, -0.19], [0.045, -0.31]]), 0.022, { color: steel, rim: copper, R: 0.142, rot: [0, Math.PI, 0] }); for (const y of [-0.155, -0.265]) t.shell(sym([[0.17, y], [0.17, y - 0.026]]), 0.014, { color: dark, R: 0.142, rot: [0, Math.PI, 0] });
  u.shell(sym([[0.035, -0.12], [0.05, -0.17], [0.03, -0.25]]), 0.018, { color: steel, rim: copper, R: 0.1, rot: [0, Math.PI, 0] });
  // knees come to a point, shins are one long keel, boots are plated
  g.bulge([0, 0.05, 0], [0, -0.42, -0.02], 0.1, { color: suit, gloss: 0.5 }, 1.15, 0.36); g.tube([[-0.45, 0.062, 0.07, 0, -0.008], [-0.3, 0.064, 0.074, 0, -0.012]], { color: suit, gloss: 0.5 }, 12);
  g.shell(sym([[0.075, -0.06], [0.118, -0.13], [0.105, -0.3], [0.085, -0.4], [0.05, -0.425]]), 0.028, { color: plate, rim: dark, R: 0.114, flare: -0.125, bevel: 0.012, prof: [[-0.425, 0.008], [-0.34, -0.004], [-0.14, 0.024], [-0.06, 0.01]] });
  g.shell(sym([[0.03, -0.1], [0.038, -0.16], [0.022, -0.33], [0.012, -0.385]]), 0.012, { color: steel, rim: copper, R: 0.141, flare: -0.125, prof: [[-0.425, 0.008], [-0.34, -0.004], [-0.14, 0.024], [-0.06, 0.01]] });
  g.shell(sym([[0.03, 0.155], [0.075, 0.085], [0.095, 0.0], [0.05, -0.1]]), 0.04, { color: plate, rim: copper, R: 0.11, bevel: 0.016, prof: [[-0.1, 0.012], [0.02, 0.034], [0.155, 0.004]] });
  g.shell([[-0.09, 0.02], [0.02, 0.09], [0.07, 0.02], [0.07, -0.16], [0.025, -0.3], [-0.035, -0.31], [-0.085, -0.17]], 0.02, { color: steel, rim: dark, R: 0.114, flare: -0.13, prof: [[-0.31, -0.006], [-0.16, 0.006], [0.09, 0.034]], rot: [0, 1.75, 0] });
  g.shell(sym([[0.07, -0.05], [0.1, -0.13], [0.07, -0.27], [0.035, -0.35]]), 0.022, { color: steel, rim: dark, R: 0.114, flare: -0.13, prof: [[-0.35, -0.006], [-0.14, 0.02], [-0.05, 0.004]], rot: [0, Math.PI, 0] });
  g.shell(sym([[0.035, -0.09], [0.055, -0.14], [0.036, -0.25], [0.016, -0.3]]), 0.012, { color: plate, rim: copper, R: 0.134, flare: -0.13, prof: [[-0.35, -0.006], [-0.14, 0.02], [-0.05, 0.004]], rot: [0, Math.PI, 0] });
  const ankle = 0.44, b = p.foot = new Kit(); b.push([0, ankle + 0.538 * 0.06, 0], [0, 0, 0], [0.8, 1.06, 0.8]); greave(b, plate, steel, dark, copper);
  dress(p, style, level);
  return [{ hip: 1.02, hipW: 0.115, legU: 0.48, legL: 0.53, chest: 0.14, shoulderW: 0.282, shoulderY: 0.47, armU: 0.31, armL: 0.32, neck: 0.62, scale: 1, hunch: 0.12, hold: [-0.17, 0.27, 0.42], ankle, sole: 1.1 }, p];
}

/** Armored boot. One last gives the shape of the foot; the upper, the sole and every plate are cut from it, so the layers always hug each other. */
function greave(k: Kit, plate: string, steel: string, dark: string, copper: string) {
  // heel to toe: z, half width, top, half width of the top, shift to the inside
  const last = [[-0.135, 0.044, -0.462, 0.024, 0], [-0.112, 0.06, -0.428, 0.036, 0], [-0.045, 0.068, -0.405, 0.05, 0], [0.035, 0.068, -0.412, 0.046, 0], [0.085, 0.074, -0.43, 0.042, -0.002], [0.14, 0.083, -0.449, 0.046, -0.004], [0.195, 0.086, -0.456, 0.052, -0.007], [0.235, 0.078, -0.465, 0.05, -0.01], [0.262, 0.06, -0.482, 0.04, -0.012]];
  const at = (z: number) => { let i = 1; while (i < last.length - 1 && z > last[i][0]) i++; const a = last[i - 1], b = last[i], t = THREE.MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1); return a.map((v, n) => v + (b[n] - v) * t); };
  const ring = (z: number, out: number, low: number, lean: number): [number, number, number][] => {
    const [, w0, top, t0, ox] = at(z), w = w0 + out, t = t0 + out * 0.5, h = top + out, H = h - low;
    const half = [[w * 0.95, low], [w, low + H * 0.32], [w * 0.62 + t * 0.38, low + H * 0.74], [t, h]];
    return [...half, ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => [x + ox, y, z - lean * (y - low)]);
  };
  const cut = (z0: number, z1: number) => [z0, ...last.map(v => v[0]).filter(z => z > z0 + 0.004 && z < z1 - 0.004), z1];
  // a plate over the last: chamfered at both ends, with a rim showing under it
  const cover = (z0: number, z1: number, out: number, low: number, lean: number, color: string, rim: string, back = 0.006, front = 0.006) => {
    const e = 0.007, body = (a: number, b: number, o: number) => [ring(a, o - e, low, lean), ...cut(a + e, b - e).map(z => ring(z, o, low, lean)), ring(b, o - e, low, lean)];
    k.loft(body(z0 - back, z1 + front, out - 0.005), { color: rim }); k.loft(body(z0, z1, out), { color, gloss: 0.85 });
  };
  k.loft(cut(-0.135, 0.262).map(z => ring(z, 0, -0.51, 0)), { color: dark, gloss: 0.5 });
  // sole: a heel block, a raised arch and a toe that lifts off the ground
  const tread = [[-0.145, 0.04, -0.53], [-0.118, 0.066, -0.538], [-0.045, 0.071, -0.538], [-0.03, 0.066, -0.522], [0.05, 0.068, -0.522], [0.07, 0.081, -0.538], [0.2, 0.094, -0.538], [0.25, 0.084, -0.532], [0.282, 0.06, -0.522]];
  const slab = (grow: number, lo: (b: number) => number, hi: number) => tread.map(([z, w, b]): [number, number, number][] => { const x = at(z)[4], q = w + grow; return [[q + x, lo(b), z], [q + x, hi, z], [-q + x, hi, z], [-q + x, lo(b), z]]; });
  k.loft(slab(0.002, b => b, -0.503), { color: INK }); k.loft(slab(0.006, () => -0.514, -0.5), { color: steel });
  // heel cup, two lames over the instep, toe cap
  cover(-0.147, -0.062, 0.011, -0.501, 0.25, plate, copper, -0.004);
  cover(0.03, 0.098, 0.009, -0.485, 0.55, steel, dark); cover(0.085, 0.15, 0.011, -0.49, 0.5, steel, dark); cover(0.158, 0.276, 0.013, -0.501, 0.3, plate, copper, 0.014, -0.004);
  // ankle: a cuff and a guard on each side
  k.shell([[-0.27, -0.392], [0.27, -0.392], [0.27, -0.422], [-0.27, -0.422]], 0.014, { color: copper, R: 0.078, q: 1.08 });
  for (const s of [-1, 1]) k.shell(sym([[0.022, -0.385], [0.044, -0.41], [0.04, -0.455], [0.016, -0.488]]), 0.018, { color: steel, rim: dark, R: 0.07, rot: [0, s * Math.PI / 2, 0], at: [0, 0, -0.012] });
}

/** Closed helmet: an angular shell with one dark glass visor under a hard brow. Nothing on it glows. */
function helmet(k: Kit, plate: string, steel: string, dark: string, copper: string) {
  const q = 1.2, turn = Math.PI;
  k.tube([[0.0, 0.07, 0.078, 0, 0.012], [0.05, 0.088, 0.104, 0, 0.004], [0.12, 0.096, 0.116], [0.18, 0.096, 0.116]], { color: dark, gloss: 0.8 }, 12, false);
  k.tube([[0.15, 0.104, 0.125, 0, -0.004], [0.2, 0.102, 0.124, 0, -0.006], [0.24, 0.086, 0.106, 0, -0.01], [0.268, 0.056, 0.074, 0, -0.016], [0.276, 0.026, 0.04, 0, -0.02]], { color: plate, gloss: 0.8 }, 12, false);
  k.shell(sym([[0.05, 0.19], [0.12, 0.185], [0.128, 0.135], [0.07, 0.105], [0.026, 0.092]]), 0.008, { color: '#122a4a', gloss: 1, R: 0.098, q });
  k.shell(sym([[0.03, 0.262], [0.075, 0.24], [0.135, 0.205], [0.15, 0.158], [0.09, 0.166], [0.03, 0.174]]), 0.017, { color: plate, rim: dark, R: 0.099, q, prof: [[0.166, 0.006], [0.205, 0], [0.262, -0.026]] });
  k.shell(sym([[0.011, 0.272], [0.016, 0.22], [0.009, 0.182]]), 0.007, { color: copper, R: 0.117, q, prof: [[0.166, 0.006], [0.205, 0], [0.272, -0.03]] });
  k.shell(sym([[0.018, 0.085], [0.03, 0.05], [0.022, -0.004]]), 0.022, { color: steel, rim: dark, R: 0.094, q, prof: [[0, -0.004], [0.05, 0.006], [0.085, 0]] });
  for (let i = 0; i < 3; i++) k.shell(sym([[0.013 - i * 0.002, 0.066 - i * 0.017], [0.013 - i * 0.002, 0.059 - i * 0.017]]), 0.004, { color: dark, R: 0.119 - i * 0.002, q });
  both(s => {
    k.shell([[0.034, 0.088], [0.078, 0.1], [0.138, 0.133], [0.162, 0.1], [0.145, 0.035], [0.085, -0.008], [0.03, -0.002]], 0.018, { color: plate, rim: dark, R: 0.096, q, prof: [[-0.008, -0.014], [0.045, 0.002], [0.133, 0]], scale: [s, 1, 1] });
    k.shell([[-0.04, 0.17], [0.03, 0.175], [0.045, 0.12], [0.02, 0.06], [-0.03, 0.065], [-0.045, 0.11]], 0.014, { color: steel, rim: dark, R: 0.112, q: 1.05, rot: [0, s * 1.75, 0], scale: [s, 1, 1] });
    k.shell([[-0.016, 0.142], [0.014, 0.142], [0.018, 0.1], [-0.014, 0.1]], 0.006, { color: copper, R: 0.127, q: 1.05, rot: [0, s * 1.75, 0], scale: [s, 1, 1] });
  });
// the back of the head, which the player sees all raid: split plates over a dark core, a ridge, vents and a nape guard
  const back: [number, number, number] = [0, turn, 0], crown: [number, number][] = [[0.17, 0.012], [0.205, 0.008], [0.272, -0.02]];
  k.shell(sym([[0.1, 0.176], [0.138, 0.12], [0.116, 0.03], [0.06, 0.004]]), 0.008, { color: dark, R: 0.099, q, rot: back });
  k.shell(sym([[0.018, 0.27], [0.024, 0.22], [0.019, 0.172]]), 0.016, { color: steel, rim: dark, R: 0.101, q, prof: crown, rot: back }); k.shell(sym([[0.007, 0.262], [0.01, 0.22], [0.007, 0.184]]), 0.006, { color: copper, R: 0.117, q, prof: crown, rot: back });
  k.shell(sym([[0.027, 0.162], [0.034, 0.13], [0.022, 0.1]]), 0.024, { color: steel, rim: copper, R: 0.104, q, rot: back }); k.shell(sym([[0.011, 0.146], [0.014, 0.13], [0.009, 0.115]]), 0.005, { color: dark, R: 0.128, q, rot: back });
  for (let n = 0; n < 3; n++) k.shell(sym([[0.022 - n * 0.002, 0.09 - n * 0.021], [0.022 - n * 0.002, 0.077 - n * 0.021]]), 0.015, { color: steel, R: 0.104, q, rot: back });
  k.shell(sym([[0.05, 0.022], [0.066, 0.01], [0.045, -0.014]]), 0.024, { color: copper, rim: dark, R: 0.1, q, rot: back });
  both(s => {
    k.shell([[0.03, 0.252], [0.066, 0.24], [0.122, 0.205], [0.134, 0.18], [0.03, 0.18]], 0.012, { color: plate, rim: dark, R: 0.101, q, prof: crown, rot: back, scale: [s, 1, 1] });
    k.shell([[0.04, 0.166], [0.094, 0.166], [0.134, 0.122], [0.116, 0.046], [0.066, 0.02], [0.032, 0.03], [0.032, 0.094]], 0.019, { color: plate, rim: dark, R: 0.104, q, rot: back, scale: [s, 1, 1] });
    for (let n = 0; n < 3; n++) k.shell([[0.056, 0.136 - n * 0.024], [0.1 - n * 0.004, 0.126 - n * 0.024], [0.1 - n * 0.004, 0.116 - n * 0.024], [0.056, 0.126 - n * 0.024]], 0.004, { color: dark, R: 0.123, q, rot: back, scale: [s, 1, 1] });
  });
}

function grunt(): [Dims, Parts] {
  const p = kits(), skin = '#7fb069', lite = '#a6cf83', deep = '#3f6b4c', cloth = '#2b2e40', rust = '#f2601d', metal = '#59627a', bone = '#e6dbb8', strap = '#2a2430';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g } = p;
  h.tube([[-0.15, 0.13, 0.12], [0, 0.17, 0.14], [0.1, 0.145, 0.12]], { color: cloth }); h.box(0.37, 0.085, 0.31, { color: strap, at: [0, 0.05, 0] }, 0.025); h.plate(0.13, 0.13, 0.05, { color: metal, inner: rust, at: [0, 0.05, 0.16] }); h.box(0.2, 0.3, 0.04, { color: '#b83a1a', at: [0.02, -0.15, 0.15], rot: [-0.12, 0, 0.06] }, 0.012, 1.25); h.box(0.22, 0.26, 0.04, { color: '#8f2c18', at: [0, -0.13, -0.15], rot: [0.1, 0, -0.05] }, 0.012, 1.2); both(s => { h.box(0.09, 0.12, 0.13, { color: strap, at: [s * 0.2, -0.02, 0.02], rot: [0, 0, s * 0.12] }, 0.025); h.cone(0.022, 0.09, { color: bone, at: [s * 0.2, -0.12, 0.03], rot: [Math.PI, 0, 0] }, 5); });
  // ripped torso
  c.tube([[-0.05, 0.13, 0.105], [0.08, 0.14, 0.115], [0.24, 0.215, 0.14], [0.38, 0.235, 0.14], [0.48, 0.12, 0.1]], { color: skin }, 12);
  for (let i = 0; i < 3; i++) both(s => c.bulge([s * 0.012, 0.0 + i * 0.062, 0.1 + i * 0.01], [s * 0.095, 0.005 + i * 0.066, 0.085 + i * 0.012], 0.034, { color: lite }, 0.75, 0.5)); both(s => { c.bulge([s * 0.02, 0.315, 0.125], [s * 0.21, 0.375, 0.07], 0.078, { color: skin }, 0.8, 0.45); c.bulge([s * 0.05, 0.48, -0.03], [s * 0.21, 0.42, -0.02], 0.062, { color: skin }); c.bulge([s * 0.16, 0.08, 0.02], [s * 0.21, 0.33, -0.02], 0.07, { color: deep }); for (let i = 0; i < 3; i++) c.box(0.07, 0.014, 0.02, { color: deep, at: [s * 0.15, 0.13 + i * 0.04, 0.115 + i * 0.004], rot: [0, s * 0.6, s * -0.35] }, 0.004); });
  c.box(0.022, 0.12, 0.012, { color: '#7a1f1c', at: [-0.1, 0.28, 0.162], rot: [0, 0, 0.6] }, 0.003); for (let i = 0; i < 4; i++) c.box(0.035, 0.008, 0.014, { color: INK, at: [-0.125 + i * 0.018, 0.245 + i * 0.023, 0.163], rot: [0, 0, -0.9] }, 0.002);
  c.box(0.055, 0.6, 0.03, { color: strap, at: [0.01, 0.24, 0.142], rot: [-0.08, 0, 0.72] }, 0.01); c.plate(0.12, 0.12, 0.05, { color: rust, inner: metal, at: [0.06, 0.3, 0.17], rot: [0, 0, 0.4] }); c.box(0.32, 0.28, 0.13, { color: rust, panel: 0.8, at: [0, 0.31, -0.15] }, 0.04, 0.9); c.cyl(0.055, 0.26, { color: metal, at: [-0.09, 0.32, -0.24] }, 9); c.cyl(0.055, 0.26, { color: '#ffb21a', at: [0.06, 0.32, -0.24] }, 9); c.pipe([0.06, 0.46, -0.23], [0.1, 0.55, 0.05], 0.024, { color: INK }); c.pipe([-0.09, 0.46, -0.23], [-0.1, 0.55, 0.05], 0.024, { color: strap }); c.tube([[0.42, 0.095, 0.09], [0.56, 0.07, 0.075, 0, 0.03]], { color: deep }, 9);
  // head: iron jaw, tusks, plated skull
  f.tube([[0, 0.06, 0.07, 0, 0.03], [0.06, 0.095, 0.1, 0, 0.015], [0.15, 0.104, 0.115], [0.22, 0.09, 0.105], [0.265, 0.045, 0.06]], { color: skin }, 12); f.box(0.215, 0.12, 0.15, { color: metal, panel: 0.6, at: [0, 0.025, 0.065], rot: [0.16, 0, 0] }, 0.035, 1.12); f.box(0.18, 0.02, 0.14, { color: INK, at: [0, 0.086, 0.08], rot: [0.16, 0, 0] }, 0.005); for (let i = -3; i <= 3; i++) f.cone(0.014, i % 3 ? 0.045 : 0.075, { color: bone, at: [i * 0.027, 0.1, 0.138 - Math.abs(i) * 0.008] }, 5); for (let i = -2; i <= 2; i++) f.box(0.012, 0.06, 0.012, { color: INK, at: [i * 0.035, 0.025, 0.146] }, 0.003);
  both(s => { f.box(0.055, 0.035, 0.03, { color: INK, at: [s * 0.044, 0.15, 0.1], rot: [0, 0, s * 0.25] }, 0.008); f.ball(0.019, { color: '#ffdf3a', glow: 2.6, at: [s * 0.042, 0.147, 0.112] }, 8, 6); f.box(0.08, 0.026, 0.045, { color: deep, at: [s * 0.045, 0.178, 0.104], rot: [0, 0, s * 0.32] }, 0.008); f.cyl(0.035, 0.05, { color: rust, at: [s * 0.112, 0.04, 0.03], rot: [0, 0, H] }, 9); f.box(0.02, 0.07, 0.045, { color: skin, at: [s * 0.11, 0.14, -0.01], rot: [0, 0, s * -0.3] }, 0.008); });
  f.tube([[0.175, 0.113, 0.126], [0.235, 0.1, 0.112], [0.285, 0.05, 0.06]], { color: rust, panel: 0.5 }, 8, false); f.box(0.035, 0.06, 0.24, { color: metal, at: [0, 0.27, -0.005] }, 0.012, 0.7); for (let i = 0; i < 3; i++) f.cone(0.018, 0.07, { color: bone, at: [0, 0.32 - i * 0.012, 0.05 - i * 0.065], rot: [-i * 0.4, 0, 0] }, 5);
  muscleArm(u, l, 0.29, 0.31, 0.078, skin, deep); p.pad.box(0.21, 0.11, 0.23, { color: metal, panel: 0.7, at: [0, 0.075, 0] }, 0.05, 0.7); p.pad.box(0.225, 0.03, 0.245, { color: rust, at: [0, 0.02, 0] }, 0.012); for (const z of [-0.05, 0.05]) p.pad.cone(0.026, 0.11, { color: bone, at: [0, 0.175, z], rot: [z * 4, 0, 0] }, 6); u.box(0.165, 0.03, 0.17, { color: strap, at: [0, -0.21, 0.02] }, 0.01);
  l.box(0.155, 0.15, 0.165, { color: rust, panel: 0.6, at: [0, -0.19, 0] }, 0.04, 1.1); for (const y of [-0.14, -0.23]) l.box(0.165, 0.025, 0.175, { color: strap, at: [0, y, 0] }, 0.008); l.cone(0.02, 0.09, { color: bone, at: [0, -0.18, -0.11], rot: [-1.6, 0, 0] }, 5); hand(p, -0.305, 1, '#3c3a33', metal);
  trousers(t, 0.122, 0.43, '#1a1c2b', strap, metal); t.bulge([0, 0.08, 0], [0, -0.43, 0], 0.122, { color: cloth }, 1.05, 0.6); t.plate(0.15, 0.17, 0.05, { color: rust, inner: metal, at: [0, -0.2, 0.115] }); t.box(0.23, 0.03, 0.235, { color: strap, at: [0, -0.31, 0] }, 0.01);
  g.bulge([0, 0.04, 0], [0, -0.38, -0.01], 0.088, { color: cloth }, 1.1, 0.7); g.plate(0.14, 0.13, 0.08, { color: metal, inner: rust, at: [0, 0.01, 0.075] }, 0.85); g.tube([[-0.4, 0.075, 0.08], [-0.16, 0.098, 0.105]], { color: '#23222e' }, 9); for (let i = 0; i < 3; i++) g.box(0.2, 0.022, 0.215, { color: '#59627a', at: [0, -0.2 - i * 0.065, 0], rot: [i % 2 ? 0.1 : -0.1, 0, 0] }, 0.008); boot(p, -0.405, 1, '#23222e', metal);
  return [{ hip: 0.92, hipW: 0.12, legU: 0.43, legL: 0.48, chest: 0.11, shoulderW: 0.29, shoulderY: 0.41, armU: 0.29, armL: 0.31, neck: 0.53, scale: 0.98, hunch: 0.32, hold: [-0.14, 0.22, 0.34] }, p];
}

function raider(): [Dims, Parts] {
  const p = kits(), skin = '#d98a7a', lite = '#f0ab96', deep = '#94434a', pants = '#2d2b48', metal = '#77829c', yellow = '#ffbe1a', strap = '#36261c', glass = '#2b6fe0';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g } = p;
  h.tube([[-0.2, 0.22, 0.2], [0, 0.32, 0.29], [0.12, 0.3, 0.27]], { color: pants }); h.box(0.66, 0.11, 0.58, { color: strap, at: [0, 0.09, 0] }, 0.04); h.plate(0.2, 0.17, 0.06, { color: yellow, inner: INK, at: [0, 0.09, 0.3] }); both(s => { h.box(0.13, 0.17, 0.13, { color: '#3a3040', at: [s * 0.29, 0.02, 0.13] }, 0.035); h.cyl(0.035, 0.13, { color: '#f2601d', at: [s * 0.16, 0.07, 0.31] }, 8); h.cyl(0.02, 0.04, { color: metal, at: [s * 0.16, 0.15, 0.31] }, 6); });
  c.tube([[-0.05, 0.28, 0.26, 0, 0.03], [0.08, 0.345, 0.34, 0, 0.07], [0.24, 0.365, 0.34, 0, 0.05], [0.42, 0.38, 0.27], [0.56, 0.25, 0.19], [0.62, 0.13, 0.13]], { color: skin }, 16); c.bulge([0, 0.02, 0.33], [0, 0.22, 0.36], 0.2, { color: lite }, 0.5); c.ball(0.018, { color: deep, at: [0, 0.08, 0.425] }, 6, 5);
  c.pipe([-0.17, 0.2, 0.385], [-0.05, 0.02, 0.425], 0.008, { color: deep }); for (let i = 0; i < 5; i++) c.box(0.05, 0.009, 0.012, { color: INK, at: [-0.155 + i * 0.025, 0.178 - i * 0.036, 0.396 + i * 0.007], rot: [0, -0.3, 0.6] }, 0.002);
  both(s => { for (let i = 0; i < 3; i++) c.pipe([s * 0.29, 0.2 - i * 0.075, 0.24], [s * 0.35, 0.17 - i * 0.075, 0.06], 0.009, { color: deep }, 0.003, 6); for (let i = 0; i < 3; i++) c.box(0.012, 0.03, 0.12, { color: INK, at: [s * (0.362 - i * 0.004), 0.3 - i * 0.045, -0.02], rot: [s * 0.5, 0, 0] }, 0.003); });
  both(s => { c.bulge([s * 0.04, 0.42, 0.24], [s * 0.34, 0.47, 0.13], 0.13, { color: lite }, 0.75); c.bulge([s * 0.08, 0.62, -0.03], [s * 0.36, 0.53, -0.02], 0.1, { color: skin }); c.pipe([s * 0.21, 0.6, 0.12], [s * 0.24, 0.02, 0.33], 0.04, { color: strap }); c.box(0.09, 0.09, 0.04, { color: yellow, at: [s * 0.235, 0.23, 0.36], rot: [-0.1, 0, 0] }, 0.02); });
  c.plate(0.44, 0.24, 0.12, { color: metal, inner: '#4a546e', panel: 0.6, at: [0, 0.43, 0.27], rot: [-0.24, 0, 0] }, 0.85); c.cyl(0.075, 0.06, { color: INK, at: [0, 0.43, 0.345], rot: [H - 0.24, 0, 0] }, 12); c.cyl(0.055, 0.075, { color: '#4dff2e', glow: 1.9, at: [0, 0.43, 0.35], rot: [H - 0.24, 0, 0] }, 12);
  both(s => { c.cyl(0.115, 0.52, { color: yellow, panel: 0.5, at: [s * 0.15, 0.34, -0.37] }, 12); c.ball(0.115, { color: yellow, at: [s * 0.15, 0.6, -0.37] }, 12, 8); c.cyl(0.05, 0.12, { color: metal, at: [s * 0.15, 0.72, -0.37] }, 8); for (const y of [0.18, 0.45]) c.cyl(0.123, 0.05, { color: INK, at: [s * 0.15, y, -0.37] }, 12); for (let i = 0; i < 3; i++) c.box(0.05, 0.025, 0.02, { color: INK, at: [s * 0.15 + (i - 1) * 0.05, 0.3, -0.485], rot: [0, 0, 0.7] }, 0.004); c.pipe([s * 0.15, 0.75, -0.37], [s * 0.25, 0.82, -0.12], 0.035, { color: INK }); c.pipe([s * 0.25, 0.82, -0.12], [s * 0.17, 0.68, 0.12], 0.035, { color: INK }); }); c.box(0.46, 0.36, 0.12, { color: strap, at: [0, 0.35, -0.26] }, 0.04);
  // diving-bell helmet
  f.tube([[-0.05, 0.22, 0.22], [0.03, 0.245, 0.245], [0.08, 0.225, 0.225]], { color: metal, panel: 0.5 }, 14); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; f.box(0.035, 0.035, 0.035, { color: yellow, at: [Math.cos(a) * 0.24, 0.02, Math.sin(a) * 0.24], rot: [0, -a, 0] }, 0.01); } f.ball(0.228, { color: glass, at: [0, 0.16, 0], scale: [1, 0.98, 1] }, 18, 12); f.box(0.3, 0.13, 0.08, { color: INK, at: [0, 0.16, 0.195] }, 0.045); both(s => f.ball(0.03, { color: '#ffd23c', glow: 2.5, at: [s * 0.065, 0.165, 0.228] }, 9, 7)); f.box(0.3, 0.03, 0.11, { color: metal, at: [0, 0.24, 0.19], rot: [0.2, 0, 0] }, 0.012);
  f.box(0.075, 0.1, 0.4, { color: metal, panel: 0.5, at: [0, 0.38, -0.01] }, 0.03, 0.8); f.box(0.17, 0.12, 0.13, { color: metal, at: [0, 0.055, 0.23] }, 0.04); for (let i = -1; i <= 1; i++) f.box(0.02, 0.08, 0.02, { color: INK, at: [i * 0.045, 0.055, 0.298] }, 0.005); both(s => f.cyl(0.06, 0.08, { color: yellow, at: [s * 0.225, 0.15, 0.02], rot: [0, 0, H] }, 10));
  muscleArm(u, l, 0.32, 0.34, 0.128, skin, deep); p.pad.box(0.34, 0.17, 0.34, { color: metal, panel: 0.7, at: [0, 0.11, 0] }, 0.08, 0.7); p.pad.box(0.36, 0.04, 0.36, { color: yellow, at: [0, 0.025, 0] }, 0.015); for (const [x, z] of [[0, 0.1], [0, -0.1], [0.08, 0], [-0.08, 0]]) p.pad.cone(0.036, 0.15, { color: '#e2d8c0', at: [x, 0.25, z], rot: [z * 3, 0, -x * 3] }, 6); u.box(0.26, 0.04, 0.27, { color: strap, at: [0, -0.22, 0.02] }, 0.012);
  l.box(0.25, 0.18, 0.26, { color: metal, panel: 0.7, at: [0, -0.2, 0] }, 0.06, 1.1); l.box(0.265, 0.035, 0.275, { color: yellow, at: [0, -0.15, 0] }, 0.012); for (const s of [-1, 1]) l.cone(0.026, 0.1, { color: '#e2d8c0', at: [s * 0.15, -0.2, 0], rot: [0, 0, s * -H] }, 5); hand(p, -0.345, 1.45, '#2b2a30', metal);
  trousers(t, 0.19, 0.37, '#1b1a30', strap, yellow); t.bulge([0, 0.1, 0], [0, -0.37, 0], 0.19, { color: pants }, 1.02, 0.62); t.plate(0.2, 0.18, 0.06, { color: metal, inner: yellow, at: [0, -0.16, 0.18] });
  g.bulge([0, 0.05, 0], [0, -0.34, 0], 0.125, { color: skin }, 1.05, 0.66); g.plate(0.2, 0.17, 0.1, { color: metal, inner: '#4a546e', at: [0, 0.01, 0.1] }, 0.85); g.tube([[-0.36, 0.115, 0.12], [-0.12, 0.145, 0.15]], { color: '#23222e' }, 9); for (let i = 0; i < 2; i++) g.box(0.29, 0.035, 0.3, { color: metal, at: [0, -0.17 - i * 0.09, 0] }, 0.012); boot(p, -0.36, 1.4, '#23222e', metal);
  return [{ hip: 0.84, hipW: 0.185, legU: 0.37, legL: 0.45, chest: 0.14, shoulderW: 0.46, shoulderY: 0.49, armU: 0.32, armL: 0.34, neck: 0.63, scale: 1.12, hunch: 0.12, hold: [-0.18, 0.16, 0.5] }, p];
}

function healer(): [Dims, Parts] {
  const p = kits(), skin = '#7fb069', coat = '#e6e9ee', stain = '#c2c9d6', green = '#4dff2e', dark = '#2c352e', strap = '#2a2e3c', red = '#b83222';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g } = p;
  h.tube([[-0.42, 0.25, 0.22], [-0.2, 0.21, 0.19], [0, 0.175, 0.15], [0.1, 0.155, 0.13]], { color: coat }, 11); h.box(0.05, 0.42, 0.03, { color: INK, at: [0.02, -0.2, 0.2], rot: [-0.14, 0, 0] }, 0.008); both(s => h.box(0.12, 0.13, 0.03, { color: stain, at: [s * 0.12, -0.25, 0.185], rot: [-0.14, s * 0.45, 0] }, 0.015)); h.box(0.38, 0.08, 0.33, { color: strap, at: [0, 0.05, 0] }, 0.025); for (let i = 0; i < 5; i++) { h.cyl(0.024, 0.11, { color: i % 2 ? green : '#ff9d3c', glow: 1.3, at: [(i - 2) * 0.062, 0.05, 0.175 - Math.abs(i - 2) * 0.012] }, 8); h.cyl(0.027, 0.025, { color: dark, at: [(i - 2) * 0.062, 0.1, 0.175 - Math.abs(i - 2) * 0.012] }, 8); }
  c.tube([[-0.05, 0.15, 0.125], [0.12, 0.175, 0.14], [0.32, 0.24, 0.165], [0.46, 0.17, 0.12], [0.52, 0.09, 0.09]], { color: coat }, 12); c.plate(0.3, 0.26, 0.07, { color: dark, inner: '#3d4a40', at: [0, 0.27, 0.15], rot: [-0.08, 0, 0] }, 1.1, false); c.box(0.05, 0.16, 0.03, { color: red, glow: 0.35, at: [0, 0.28, 0.2] }, 0.01); c.box(0.16, 0.05, 0.03, { color: red, glow: 0.35, at: [0, 0.28, 0.2] }, 0.01);
  both(s => { c.cyl(0.1, 0.46, { color: green, glow: 0.95, at: [s * 0.125, 0.33, -0.27] }, 12); for (let i = 0; i < 4; i++) c.box(0.012, 0.46, 0.02, { color: dark, at: [s * 0.125 + Math.cos(i * 1.57 - 2.35) * 0.1, 0.33, -0.27 + Math.sin(i * 1.57 - 2.35) * 0.1] }, 0.003); for (const y of [0.09, 0.57]) { c.cyl(0.116, 0.07, { color: dark, at: [s * 0.125, y, -0.27] }, 12); c.cyl(0.12, 0.018, { color: '#c8a03c', at: [s * 0.125, y, -0.27] }, 12); } c.pipe([s * 0.125, 0.62, -0.27], [s * 0.17, 0.7, -0.05], 0.025, { color: INK }); c.pipe([s * 0.17, 0.7, -0.05], [s * 0.09, 0.6, 0.12], 0.025, { color: INK }); c.box(0.06, 0.42, 0.04, { color: strap, at: [s * 0.15, 0.32, 0.125], rot: [-0.1, 0, s * 0.12] }, 0.012); }); c.box(0.4, 0.09, 0.09, { color: dark, at: [0, 0.32, -0.17] }, 0.025); c.cyl(0.035, 0.3, { color: '#c8a03c', at: [0, 0.52, -0.3] }, 8);
  f.tube([[0, 0.06, 0.075, 0, 0.025], [0.08, 0.095, 0.108], [0.18, 0.104, 0.118], [0.27, 0.05, 0.065]], { color: skin }, 12); f.tube([[-0.05, 0.13, 0.12, 0, -0.03], [0.04, 0.125, 0.11, 0, -0.04], [0.17, 0.138, 0.135, 0, -0.022], [0.27, 0.1, 0.115, 0, -0.012], [0.32, 0.035, 0.05, 0, -0.03]], { color: '#16805e' }, 10); f.box(0.17, 0.12, 0.11, { color: dark, at: [0, 0.04, 0.105] }, 0.035); f.cyl(0.05, 0.08, { color: '#8b8580', at: [0, 0.03, 0.18], rot: [H, 0, 0] }, 10); f.cyl(0.036, 0.09, { color: INK, at: [0, 0.03, 0.182], rot: [H, 0, 0] }, 10); both(s => { f.cyl(0.04, 0.09, { color: '#8b8580', at: [s * 0.09, 0.01, 0.13], rot: [H, 0, s * 0.6] }, 9); f.cyl(0.052, 0.05, { color: '#c8a03c', at: [s * 0.054, 0.145, 0.115], rot: [H, 0, 0] }, 12); f.cyl(0.038, 0.06, { color: green, glow: 1.7, at: [s * 0.054, 0.145, 0.117], rot: [H, 0, 0] }, 12); });
  u.bulge([0, 0.08, 0], [0, -0.31, 0], 0.1, { color: coat }, 1, 0.6); p.pad.box(0.2, 0.09, 0.22, { color: dark, panel: 0.6, at: [0, 0.075, 0] }, 0.04, 0.72); u.box(0.075, 0.075, 0.02, { color: red, at: [0, -0.06, 0.1] }, 0.01); u.box(0.19, 0.04, 0.19, { color: stain, at: [0, -0.24, 0] }, 0.015); l.bulge([0, 0.05, 0], [0, -0.3, 0], 0.082, { color: skin }, 1, 0.66); l.tube([[-0.29, 0.066, 0.066], [-0.12, 0.088, 0.088]], { color: '#16805e' }, 9); l.cyl(0.024, 0.13, { color: green, glow: 1.4, at: [0, -0.18, -0.095] }, 8); hand(p, -0.31, 1, '#16805e', '#3fd08a');
  t.bulge([0, 0.06, 0], [0, -0.43, 0], 0.108, { color: dark }, 1.05, 0.6); t.tube([[-0.33, 0.135, 0.14], [-0.16, 0.13, 0.134], [0.05, 0.1, 0.1]], { color: coat }, 11); /* the coat's skirt goes with each leg */ g.bulge([0, 0.04, 0], [0, -0.38, 0], 0.085, { color: dark }, 1.1, 0.7); g.plate(0.13, 0.13, 0.07, { color: '#8b8580', inner: dark, at: [0, 0.0, 0.075] }); g.tube([[-0.4, 0.076, 0.08], [-0.12, 0.1, 0.105]], { color: '#202820' }, 9); boot(p, -0.405, 1, '#202820', '#5f6a60');
  return [{ hip: 0.92, hipW: 0.105, legU: 0.43, legL: 0.48, chest: 0.11, shoulderW: 0.275, shoulderY: 0.43, armU: 0.29, armL: 0.31, neck: 0.55, scale: 1, hunch: 0.2, hold: [-0.13, 0.26, 0.36] }, p];
}

function scout(): [Dims, Parts] {
  const p = kits(), skin = '#5fa3ab', lite = '#8ccbcb', deep = '#2c5f70', cloth = '#262a40', leather = '#4a3550', metal = '#77829c', cape = '#e0263c', bone = '#e6dbb8';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g } = p;
  h.tube([[-0.15, 0.12, 0.105], [0, 0.145, 0.12], [0.1, 0.115, 0.1]], { color: cloth }); h.box(0.33, 0.07, 0.27, { color: leather, at: [0, 0.05, 0] }, 0.02); h.plate(0.1, 0.09, 0.04, { color: metal, at: [0, 0.05, 0.14] }); both(s => { h.box(0.1, 0.16, 0.13, { color: leather, at: [s * 0.18, -0.04, 0.02], rot: [0, 0, s * 0.1] }, 0.025); for (let i = 0; i < 3; i++) h.cyl(0.011, 0.055, { color: '#e8b84a', at: [s * 0.23, -0.0, -0.02 + i * 0.03] }, 6); }); h.box(0.16, 0.34, 0.03, { color: cape, at: [0, -0.18, 0.12], rot: [-0.1, 0, 0] }, 0.01, 1.3);
  c.tube([[-0.06, 0.105, 0.085], [0.1, 0.12, 0.1], [0.32, 0.2, 0.13], [0.48, 0.14, 0.1], [0.56, 0.065, 0.065]], { color: skin }, 12); for (let i = 0; i < 3; i++) both(s => c.bulge([s * 0.01, i * 0.058, 0.082 + i * 0.008], [s * 0.075, 0.004 + i * 0.062, 0.07 + i * 0.01], 0.028, { color: lite }, 0.7)); both(s => { c.bulge([s * 0.02, 0.35, 0.11], [s * 0.18, 0.41, 0.06], 0.066, { color: lite }, 0.75); c.box(0.05, 0.42, 0.03, { color: leather, at: [s * 0.09, 0.34, 0.12], rot: [-0.1, 0, s * -0.35] }, 0.01); }); c.plate(0.13, 0.13, 0.05, { color: metal, inner: cape, at: [0, 0.3, 0.145] }); c.box(0.42, 0.13, 0.27, { color: cape, at: [0, 0.5, -0.02], rot: [-0.1, 0, 0] }, 0.06, 0.6); c.box(0.46, 0.7, 0.035, { color: cape, at: [0, 0.12, -0.18], rot: [0.12, 0, 0] }, 0.012, 0.72); for (let i = 0; i < 5; i++) c.box(0.07, 0.14 + (i % 2) * 0.08, 0.03, { color: '#a01830', at: [(i - 2) * 0.1, -0.27, -0.225], rot: [0.12, 0, (i - 2) * 0.05] }, 0.008); c.cyl(0.045, 0.55, { color: leather, at: [0.1, 0.32, -0.23], rot: [0, 0, 0.5] }, 9); c.tube([[0.5, 0.07, 0.07], [0.68, 0.055, 0.06, 0, 0.02]], { color: skin }, 9);
  f.tube([[0, 0.045, 0.06, 0, 0.03], [0.05, 0.075, 0.09, 0, 0.015], [0.16, 0.09, 0.106], [0.27, 0.045, 0.06]], { color: skin }, 12); f.tube([[0.13, 0.1, 0.108, 0, -0.016], [0.25, 0.08, 0.09, 0, -0.012], [0.3, 0.03, 0.04]], { color: '#1a1c22' }, 9); for (let i = 0; i < 14; i++) { const a = Math.PI + (i / 13) * Math.PI, q = i % 3; f.pipe([Math.cos(a) * 0.09, 0.22, Math.sin(a) * 0.1], [Math.cos(a) * 0.15, 0.02, Math.sin(a) * 0.17], 0.024, { color: q ? '#22252d' : '#343a46' }, 0.021, 6); f.pipe([Math.cos(a) * 0.15, 0.02, Math.sin(a) * 0.17], [Math.cos(a) * 0.17, -0.2 - q * 0.05, Math.sin(a) * 0.2], 0.021, { color: q ? '#22252d' : '#343a46' }, 0.007, 6); if (!q) f.cyl(0.026, 0.03, { color: '#c8a03c', at: [Math.cos(a) * 0.15, 0.03, Math.sin(a) * 0.17] }, 7); }
  f.box(0.23, 0.035, 0.24, { color: leather, at: [0, 0.145, 0] }, 0.01); f.cyl(0.056, 0.05, { color: '#c8a03c', at: [-0.042, 0.14, 0.115], rot: [H, 0, 0] }, 12); f.cyl(0.046, 0.14, { color: metal, at: [-0.042, 0.14, 0.14], rot: [H, 0, 0] }, 12); f.cyl(0.036, 0.03, { color: '#ff3022', glow: 3, at: [-0.042, 0.14, 0.205], rot: [H, 0, 0] }, 12); f.ball(0.017, { color: '#ffdf3a', glow: 2, at: [0.042, 0.14, 0.1] }, 8, 6); f.box(0.13, 0.085, 0.07, { color: leather, at: [0, 0.035, 0.085] }, 0.025); for (let i = -2; i <= 2; i++) f.cone(0.009, 0.035, { color: bone, at: [i * 0.022, 0.075, 0.122], rot: [Math.PI, 0, 0] }, 4);
  muscleArm(u, l, 0.32, 0.34, 0.06, skin, deep); p.pad.box(0.18, 0.09, 0.19, { color: leather, panel: 0.5, at: [0, 0.065, 0] }, 0.04, 0.7); p.pad.box(0.19, 0.022, 0.2, { color: metal, at: [0, 0.02, 0] }, 0.008); l.tube([[-0.29, 0.056, 0.056], [-0.1, 0.07, 0.07]], { color: leather }, 9); for (let i = 0; i < 4; i++) l.box(0.13, 0.014, 0.13, { color: '#e0263c', at: [0, -0.12 - i * 0.045, 0], rot: [i % 2 ? 0.15 : -0.15, 0, 0] }, 0.004); hand(p, -0.335, 0.86, '#26282c', leather);
  trousers(t, 0.098, 0.49, '#171a2b', leather, metal); t.bulge([0, 0.06, 0], [0, -0.49, 0], 0.098, { color: cloth }, 1.05, 0.6); t.box(0.19, 0.04, 0.2, { color: leather, at: [0, -0.25, 0] }, 0.012); t.box(0.03, 0.2, 0.05, { color: metal, at: [0.1, -0.27, 0.02] }, 0.01); g.bulge([0, 0.04, 0], [0, -0.44, -0.01], 0.075, { color: skin }, 1.15, 0.7); g.plate(0.11, 0.12, 0.06, { color: metal, inner: leather, at: [0, 0.0, 0.065] }); g.tube([[-0.46, 0.062, 0.066], [-0.18, 0.082, 0.088]], { color: leather }, 9); for (let i = 0; i < 3; i++) g.box(0.165, 0.02, 0.175, { color: '#e0263c', at: [0, -0.24 - i * 0.07, 0] }, 0.006); boot(p, -0.465, 0.88, leather, metal);
  return [{ hip: 1.04, hipW: 0.1, legU: 0.49, legL: 0.53, chest: 0.1, shoulderW: 0.235, shoulderY: 0.47, armU: 0.32, armL: 0.34, neck: 0.63, scale: 1.03, hunch: 0.16, hold: [-0.12, 0.34, 0.3] }, p];
}

function boss(): [Dims, Parts] {
  const p = kits(), skin = '#6fa568', lite = '#96c67e', deep = '#37614a', metal = '#59627a', rust = '#f2601d', dark = '#23222e', bone = '#e8dcb6', strap = '#2a2430', lava = '#ff7a1f';
  const { hips: h, chest: c, head: f, armU: u, armL: l, legU: t, legL: g } = p;
  h.tube([[-0.18, 0.18, 0.16], [0, 0.25, 0.21], [0.11, 0.235, 0.19]], { color: '#2b2e40' }); h.box(0.56, 0.13, 0.45, { color: strap, at: [0, 0.07, 0] }, 0.04); h.plate(0.21, 0.2, 0.06, { color: metal, inner: '#c8a03c', at: [0, 0.07, 0.23] }); both(s => { h.plate(0.2, 0.26, 0.05, { color: rust, inner: metal, panel: 0.5, at: [s * 0.24, -0.11, 0.08], rot: [0, s * 0.8, s * 0.12] }, 0.85); for (let i = 0; i < 3; i++) h.geo(new THREE.TorusGeometry(0.03, 0.009, 5, 10), { color: metal, at: [s * (0.1 + i * 0.045), -0.02 - Math.sin(i * 1.5) * 0.03, 0.23], rot: [0, i % 2 ? H : 0, 0] }); }); h.box(0.22, 0.34, 0.04, { color: '#b83a1a', at: [0, -0.18, 0.2], rot: [-0.1, 0, 0] }, 0.012, 1.2);
  c.tube([[-0.05, 0.22, 0.18], [0.1, 0.25, 0.2], [0.3, 0.4, 0.25], [0.48, 0.45, 0.25], [0.62, 0.24, 0.17]], { color: skin }, 16); for (let i = 0; i < 3; i++) both(s => c.bulge([s * 0.02, 0.0 + i * 0.085, 0.175 + i * 0.012], [s * 0.15, 0.006 + i * 0.09, 0.15 + i * 0.015], 0.05, { color: lite }, 0.7)); both(s => { c.bulge([s * 0.03, 0.39, 0.23], [s * 0.4, 0.49, 0.12], 0.145, { color: lite }, 0.72); c.bulge([s * 0.08, 0.68, -0.04], [s * 0.42, 0.56, -0.03], 0.13, { color: skin }); c.bulge([s * 0.24, 0.08, 0.04], [s * 0.4, 0.42, 0], 0.12, { color: deep }); c.box(0.085, 0.72, 0.05, { color: strap, at: [s * 0.2, 0.33, 0.24], rot: [-0.16, 0, s * -0.22] }, 0.018); c.pipe([s * 0.3, 0.3, 0.27], [s * 0.34, 0.42, 0.24], 0.008, { color: deep }); });
  c.box(0.025, 0.2, 0.02, { color: '#7a1f1c', at: [0.17, 0.38, 0.335], rot: [-0.1, 0, 0.7] }, 0.005); for (let i = 0; i < 5; i++) c.box(0.055, 0.012, 0.02, { color: INK, at: [0.115 + i * 0.026, 0.33 + i * 0.026, 0.342], rot: [0, 0, -0.85] }, 0.003); c.plate(0.22, 0.22, 0.08, { color: rust, inner: metal, panel: 0.6, at: [-0.05, 0.33, 0.3], rot: [-0.12, 0, 0.1] }); c.cyl(0.05, 0.06, { color: lava, glow: 2.2, at: [-0.05, 0.33, 0.35], rot: [H, 0, 0] }, 10);
  c.box(0.64, 0.46, 0.17, { color: rust, panel: 0.8, at: [0, 0.38, -0.25] }, 0.06, 0.9); both(s => { c.cyl(0.1, 0.42, { color: lava, glow: 1.3, at: [s * 0.18, 0.42, -0.36] }, 12); for (const y of [0.24, 0.42, 0.6]) c.cyl(0.115, 0.05, { color: dark, at: [s * 0.18, y, -0.36] }, 12); c.pipe([s * 0.24, 0.62, -0.32], [s * 0.3, 0.92, -0.34], 0.055, { color: metal }, 0.065); c.cyl(0.045, 0.04, { color: lava, glow: 2, at: [s * 0.3, 0.93, -0.34] }, 8); c.pipe([s * 0.18, 0.64, -0.36], [s * 0.42, 0.6, -0.08], 0.036, { color: INK }); }); c.tube([[0.56, 0.15, 0.14], [0.72, 0.115, 0.12, 0, 0.03]], { color: deep }, 10);
  f.tube([[0, 0.085, 0.09, 0, 0.03], [0.07, 0.125, 0.13, 0, 0.015], [0.18, 0.125, 0.135], [0.28, 0.06, 0.075]], { color: skin }, 12); f.box(0.29, 0.19, 0.2, { color: rust, panel: 0.6, at: [0, 0.02, 0.07] }, 0.055, 1.12); f.box(0.2, 0.09, 0.03, { color: INK, at: [0, 0.02, 0.17] }, 0.015); for (let i = -3; i <= 3; i++) { f.cone(0.016, 0.06, { color: bone, at: [i * 0.027, 0.05, 0.18], rot: [Math.PI, 0, 0] }, 5); f.cone(0.016, 0.05, { color: bone, at: [i * 0.027 + 0.013, -0.005, 0.18] }, 5); }
  both(s => { f.cone(0.03, 0.13, { color: bone, at: [s * 0.115, 0.13, 0.16], rot: [0.2, 0, s * -0.15] }, 6); f.pipe([s * 0.1, 0.22, 0], [s * 0.24, 0.28, 0.02], 0.06, { color: bone }, 0.05, 9); f.pipe([s * 0.24, 0.28, 0.02], [s * 0.32, 0.42, 0.07], 0.05, { color: bone }, 0.034, 9); f.pipe([s * 0.32, 0.42, 0.07], [s * 0.27, 0.58, 0.15], 0.034, { color: bone }, 0.003, 9); for (let i = 0; i < 2; i++) f.cyl(0.063 - i * 0.008, 0.02, { color: metal, at: [s * (0.15 + i * 0.06), 0.243 + i * 0.026, 0.008], rot: [0, 0, s * -1.17] }, 9); f.box(0.1, 0.035, 0.06, { color: deep, at: [s * 0.055, 0.205, 0.118], rot: [0, 0, s * 0.32] }, 0.01); });
  f.tube([[0.2, 0.138, 0.148], [0.28, 0.105, 0.115], [0.32, 0.04, 0.05]], { color: metal, panel: 0.6 }, 9, false); f.cyl(0.056, 0.07, { color: '#c8a03c', at: [0.05, 0.165, 0.135], rot: [H, 0, 0] }, 11); f.cyl(0.042, 0.08, { color: '#ff3022', glow: 2.8, at: [0.05, 0.165, 0.138], rot: [H, 0, 0] }, 11); f.ball(0.024, { color: '#ffdf3a', glow: 2.3, at: [-0.055, 0.16, 0.125] }, 8, 6);
  muscleArm(u, l, 0.34, 0.38, 0.15, skin, deep); p.pad.box(0.43, 0.21, 0.42, { color: metal, panel: 0.8, at: [0, 0.13, 0] }, 0.1, 0.7); p.pad.box(0.45, 0.05, 0.44, { color: rust, at: [0, 0.03, 0] }, 0.02); p.pad.box(0.38, 0.09, 0.38, { color: dark, at: [0, -0.03, 0] }, 0.03); for (const [x, z, k] of [[0, 0, 1.4], [0.11, 0.09, 1], [-0.11, 0.09, 1], [0.11, -0.09, 1], [-0.11, -0.09, 1]]) p.pad.cone(0.045 * k, 0.19 * k, { color: bone, at: [x, 0.29, z], rot: [z * 3, 0, -x * 3] }, 7); u.box(0.31, 0.05, 0.32, { color: strap, at: [0, -0.24, 0.02] }, 0.016);
  p.armUR = u; const d = p.armLR = new Kit();
  l.box(0.29, 0.24, 0.3, { color: rust, panel: 0.8, at: [0, -0.21, 0] }, 0.07, 1.1); for (const y of [-0.13, -0.28]) l.box(0.305, 0.035, 0.315, { color: metal, at: [0, y, 0] }, 0.012); both(s => l.cone(0.034, 0.14, { color: bone, at: [s * 0.17, -0.2, 0], rot: [0, 0, s * -H] }, 6)); hand(p, -0.39, 1.75, skin, bone, true);
  d.tube([[-0.16, 0.22, 0.22], [-0.02, 0.19, 0.19], [0.09, 0.13, 0.13]], { color: metal, panel: 0.7 }, 10, false); d.cyl(0.25, 0.2, { color: rust, panel: 0.7, at: [0, -0.24, 0] }, 10); d.cyl(0.26, 0.04, { color: '#e3a617', at: [0, -0.18, 0] }, 10); d.cyl(0.26, 0.04, { color: INK, at: [0, -0.31, 0] }, 10); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; d.box(0.05, 0.08, 0.05, { color: '#cfc9c0', at: [Math.cos(a) * 0.25, -0.245, Math.sin(a) * 0.25], rot: [0, -a, 0] }, 0.015); } both(s => d.pipe([s * 0.17, 0.02, -0.08], [s * 0.2, -0.2, -0.16], 0.03, { color: INK }));
  for (let i = 0; i < 9; i++) d.tube([[-0.42 - i * 0.078, 0.18 - i * 0.02, 0.18 - i * 0.02], [-0.375 - i * 0.078, 0.235 - i * 0.023, 0.235 - i * 0.023], [-0.33 - i * 0.078, 0.18 - i * 0.02, 0.18 - i * 0.02]], { color: i % 2 ? '#b9c2d4' : '#6b7590', rot: [0, i * 0.55, 0] }, 8, false); d.cone(0.045, 0.16, { color: '#ffffff', at: [0, -1.1, 0], rot: [Math.PI, 0, 0] }, 7);
  trousers(t, 0.18, 0.4, '#1a1c2b', strap, metal); t.bulge([0, 0.1, 0], [0, -0.4, 0], 0.18, { color: '#2b2e40' }, 1.03, 0.6); t.plate(0.22, 0.22, 0.07, { color: rust, inner: metal, panel: 0.5, at: [0, -0.18, 0.165] }); t.box(0.35, 0.045, 0.35, { color: strap, at: [0, -0.31, 0] }, 0.014); g.bulge([0, 0.05, 0], [0, -0.38, 0], 0.13, { color: '#2b2e40' }, 1.08, 0.68); g.plate(0.22, 0.2, 0.12, { color: metal, inner: rust, at: [0, 0.01, 0.1] }, 0.85); g.cone(0.035, 0.14, { color: bone, at: [0, 0.02, 0.21], rot: [H, 0, 0] }, 6); g.box(0.26, 0.26, 0.27, { color: dark, panel: 0.5, at: [0, -0.22, 0] }, 0.07, 1.12); for (const y of [-0.15, -0.27]) g.box(0.29, 0.035, 0.3, { color: metal, at: [0, y, 0] }, 0.012); boot(p, -0.4, 1.45, dark, metal);
  return [{ hip: 0.88, hipW: 0.17, legU: 0.4, legL: 0.48, chest: 0.13, shoulderW: 0.53, shoulderY: 0.53, armU: 0.34, armL: 0.38, neck: 0.68, scale: 1.7, hunch: 0.2, hold: [-0.1, 0.2, 0.4] }, p];
}

const BUILD: Record<Figure, () => [Dims, Parts]> = { hero: () => hero(), Grunt: grunt, Flusher: raider, Support: healer, Sniper: scout, Boss: boss, Shield: doorman, Bomber: shortFuse, Splitter: twoForOne, Imp: half, Tanker: tanker, Dealer: dealer, Chairman: chairman, Ohm: ohm, Roulette: roulette, Jackpot: jackpot, Landlord: landlord };
type Geos = Record<string, THREE.BufferGeometry>;
const cache = new Map<string, { d: Dims; g: Geos }>();
/** Which meshes belong to which piece of armor. */
const PIECE: Record<PartSlot, string[]> = { helmet: ['head'], chest: ['chest', 'hips'], arms: ['pad', 'armU', 'armL', 'grip', 'cradle'], legs: ['legU', 'legL', 'foot'] };
function figure(f: Figure, look?: Look): { d: Dims; g: Geos } {
  if (look) { const g: Geos = {}; let d!: Dims; for (const s of PART_SLOTS) { const x = suited(look[s].suit, look[s].level); d = x.d; for (const k of PIECE[s]) g[k] = x.g[k]; } return { d, g }; }
  return built(f, BUILD[f]);
}
const suited = (suit: string, level: number) => built(`${suit}${level}`, () => hero(painted(SUITS[suit], level), level));
function built(f: string, make: () => [Dims, Parts]) {
  let c = cache.get(f);
  if (!c) {
    const [d, { hand: h, ankle, sole, ...p }] = make();
    c = { d: { ankle, sole, ...d, ...(h && { wrist: -h.wrist, grasp: h.hold }) }, g: Object.fromEntries(Object.entries({ ...p, ...(h ? h.left ? { cradle: h.cradle } : { grip: h.grip, cradle: h.cradle } : {}) }).map(([k, v]) => [k, v.build()])) };
    cache.set(f, c);
  }
  return c;
}

/** One piece of armor on its own, for the menus. */
export function pieceModel(slot: PartSlot, suit: string, level: number): THREE.Group {
  const { d, g } = suited(suit, level), out = new THREE.Group(), mat = inkMaterial(false, 0.75), put = (k: string, x: number, y: number, flip = false, turn = 0) => { const m = new THREE.Mesh(g[k], mat); m.position.set(x, y, 0); m.rotation.z = turn; if (flip) m.scale.x = -1; out.add(m); };
  if (slot === 'helmet') put('head', 0, 0); else if (slot === 'chest') { put('chest', 0, d.chest); put('hips', 0, 0); }
  else for (const s of [-1, 1]) { const f = s < 0; if (slot === 'arms') { put('pad', s * 0.2, 0, f); put('armU', s * 0.2, 0, f); put('armL', s * 0.2, -d.armU, f); put('grip', s * 0.2, -d.armU - d.wrist!, f); } else { put('legU', s * 0.13, 0, f); put('legL', s * 0.13, -d.legU, f); put('foot', s * 0.13, -d.legU - d.ankle!, f); } }
  return out;
}

export interface Pose {
  /** metres per second on the figure's own axes; x is to its left */
  vx: number; vz: number; crouch: number; pitch: number; aim: number; sprint: number; reload: number; roll: number; throwing: number; dt: number;
  /** Sidestep under fire, 0 to 1 through the move, and where it goes on the figure's own axes. */
  dash?: number; dashX?: number; dashZ?: number;
  /** A blow with the weapon: 1 as it lands, fading to 0. */
  strike?: number;
  /** Stretched out in a leap or on the ground, 0 to 1; which way the head points on the figure's own axes; metres off the ground. */
  lay?: number; layX?: number; layZ?: number; lift?: number;
  /** Off the ground in a jump, 0 to 1, and how fast it rises, metres per second. */
  jump?: number; rise?: number;
}
/** How each kind of body walks: bounce, hip sway, shoulder swing, foot lift, cadence, and how far it leans into the walk. */
interface Gait { bounce: number; sway: number; swing: number; lift: number; pace: number; lean: number }
const GAIT: Record<Figure, Gait> = {
  hero: { bounce: 1, sway: 1, swing: 1, lift: 1, pace: 1, lean: 1 }, Grunt: { bounce: 1.1, sway: 1.4, swing: 1.6, lift: 1.1, pace: 1.08, lean: 2.2 },
  Flusher: { bounce: 1.1, sway: 2, swing: 1.4, lift: 0.9, pace: 0.82, lean: 0.4 }, Support: { bounce: 0.7, sway: 0.8, swing: 0.7, lift: 0.85, pace: 1.14, lean: 1.2 },
  Sniper: { bounce: 0.45, sway: 0.6, swing: 0.6, lift: 1.35, pace: 0.92, lean: 2.6 }, Boss: { bounce: 1.2, sway: 1.8, swing: 1.3, lift: 1, pace: 0.8, lean: 1 },
  Shield: { bounce: 1, sway: 1.6, swing: 0.5, lift: 0.8, pace: 0.85, lean: 0.4 }, Bomber: { bounce: 1.5, sway: 1.8, swing: 1, lift: 1.3, pace: 1.2, lean: 1.4 }, Splitter: { bounce: 1.1, sway: 2.1, swing: 1.5, lift: 1, pace: 0.85, lean: 1.2 }, Imp: { bounce: 1.4, sway: 1.7, swing: 1.8, lift: 1.3, pace: 1.25, lean: 2.8 },
  Chairman: { bounce: 1.1, sway: 1.1, swing: 0.6, lift: 1.2, pace: 0.72, lean: 0.3 }, Ohm: { bounce: 0, sway: 0.4, swing: 0.3, lift: 0, pace: 0.5, lean: 3 }, Roulette: { bounce: 0, sway: 0.5, swing: 0.4, lift: 0, pace: 0.5, lean: 2 },
  Tanker: { bounce: 1.2, sway: 2.2, swing: 1.2, lift: 0.9, pace: 0.86, lean: 0.8 }, Dealer: { bounce: 0.7, sway: 0.9, swing: 1.1, lift: 1.1, pace: 1.06, lean: 1.4 },
  Jackpot: { bounce: 1.3, sway: 2, swing: 0.7, lift: 1.1, pace: 0.8, lean: 0.2 }, Landlord: { bounce: 1.1, sway: 1.4, swing: 1, lift: 1, pace: 0.72, lean: 0.6 },
};
/** A hand on the gun, from where its fingers and its palm point: the right one from behind around the grip, the left one from below across the barrel. */
const held = (fingers: [number, number, number], palm: [number, number, number]) => { const y = new THREE.Vector3(...fingers).normalize().negate(), z = new THREE.Vector3(...palm), x = new THREE.Vector3().crossVectors(y, z.addScaledVector(y, -z.dot(y)).normalize()); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };
const GRIP = held([0.12, 0.3, 1], [1, 0, -0.1]), CRADLE = held([-0.85, 0.12, 0.5], [0.15, 1, 0]), /** From the side, the way it shows from behind the gun: in line with the forearm, so the wrist never breaks. */ CLASP = held([-0.58, 0.3, 0.75], [-0.62, 0.7, 0]);
const smooth = (x: number) => { const t = THREE.MathUtils.clamp(x, 0, 1); return t * t * (3 - 2 * t); }, bump = (x: number, a: number, b: number, c: number, d: number) => smooth((x - a) / (b - a)) * (1 - smooth((x - c) / (d - c)));
export const REST: Pose = { vx: 0, vz: 0, crouch: 0, pitch: 0, aim: 0, sprint: 0, reload: 0, roll: 0, throwing: 0, dt: 0 };

const big = (k: Figure) => ['Boss', 'Chairman', 'Ohm', 'Roulette', 'Jackpot', 'Landlord'].includes(k);
/** Has no legs to speak of. */
export const floats = (k: string) => k === 'Ohm' || k === 'Roulette';

export class Rig {
  readonly root = new THREE.Group();
  readonly mat: InkMaterial;
  readonly head: THREE.Object3D; readonly chest: THREE.Object3D;
  private readonly body = new THREE.Group();
  private readonly hips: THREE.Object3D;
  private readonly arms: { sh: THREE.Object3D; el: THREE.Object3D; pad: THREE.Object3D; hand?: THREE.Object3D; /** The palm turned to the thigh, for a hand that holds nothing. */ rest: THREE.Quaternion }[] = [];
  private readonly legs: { hip: THREE.Object3D; knee: THREE.Object3D; foot?: THREE.Object3D }[] = [];
  private readonly hold = new THREE.Group();
  private d: Dims;
  /** What a mutant carries in front of or above itself. `guard` 1 has it in place, 0 swung away. */
  private readonly gear: THREE.Object3D | null = null; guard = 1; private guardNow = 1; /** How far the wheel has turned. */ private whirl = 0;
  /** Jackpot: what stands in his three windows. */ readonly reels: ReturnType<typeof reels> | null = null;
  private weapon: THREE.Mesh | null = null;
  private fore = new THREE.Vector3();
  readonly muzzle = new THREE.Vector3(); private readonly top = new THREE.Vector3(); private own = false;
  private phase = Math.random() * 6; private kick = 0; private flinch = 0; private jolt = 0; private draw = 0;
  /** The pose actually shown: it follows the wanted one, so nothing ever jumps between two frames. */
  private readonly now: Pose = { ...REST }; private breathe = Math.random() * 6;
  private idle = Math.random() * -3; private act = Math.floor(Math.random() * 3); private yawWas: number | null = null; private spin = 0; private leanX = 0; private leanZ = 0; private side = 1; private shells = false; private hop = 0; private gestures = [0, 0, 0]; private stride = new THREE.Vector2(); private scan = 0; private wag = 0;
  private fall: { t: number; vel: THREE.Vector3; spin: number; side: number; loose: number[] } | null = null;

  constructor(readonly kind: Figure, look?: Look, /** A mutant that made it to boss of a base. */ private readonly champ?: BossDef) {
    const { d, g: plain } = figure(kind, look), g = champ?.champ?.hue ? Object.fromEntries(Object.entries(plain).map(([k, v]) => [k, dye(v, champ.champ!.hue)])) : plain;
    this.d = d;
    this.mat = inkMaterial(false, big(kind) ? 0.55 : 0.75);
    const part = (geo: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const m = thrifty(new THREE.Mesh(geo, this.mat), true);
      m.castShadow = true; m.position.set(x, y, z); parent.add(m);
      return m;
    };
    this.root.add(this.body);
    this.body.scale.setScalar(d.scale);
    this.hips = part(g.hips, this.body, 0, d.hip);
    this.chest = part(g.chest, this.hips, 0, d.chest);
    this.head = part(g.head, this.chest, 0, d.neck, 0.02);
    for (const s of [-1, 1]) {
      const right = s < 0;
      const sh = part(right && g.armUR ? g.armUR : g.armU, this.chest, s * d.shoulderW, d.shoulderY), el = part(right && g.armLR ? g.armLR : g.armL, sh, 0, -d.armU);
      const held = right ? g.grip : g.cradle, hand = held && part(held, el, 0, -d.wrist!); if (hand && right && kind !== 'hero') hand.scale.x = -1; if (hand && kind !== 'hero') hand.castShadow = false; // lost in the shadow of the arm and the gun
      this.arms.push({ sh, el, pad: part(g.pad, this.chest, s * d.shoulderW, d.shoulderY), hand, rest: new THREE.Quaternion().setFromAxisAngle(Y, right && kind !== 'hero' ? 1.2 : -1.2) }); hand?.quaternion.copy(this.arms.at(-1)!.rest);
      const hip = part(g.legU, this.hips, s * d.hipW, -0.04), knee = part(g.legL, hip, 0, -d.legU);
      this.legs.push({ hip, knee, foot: g.foot && part(g.foot, knee, 0, -d.ankle!) });
    }
    if (kind === 'Jackpot') { this.reels = reels(); this.reels.set(3, 3, 3); this.chest.add(this.reels.mesh); }
    if (g.gear) this.gear = part(g.gear, this.body, ...d.gear!);
    // the hero's limbs are drawn for the left side
    if (kind === 'hero') for (const o of [this.arms[0].sh, this.arms[0].pad, this.legs[0].hip]) o.scale.x = -1;
    if (champ?.champ) { const o = outfit(champ.champ); part(o.hat, this.head); for (const a of this.arms) part(o.pads, a.pad, 0, 0.06); if (o.tool) part(o.tool, this.arms[1].el); this.root.scale.setScalar(champ.champ.size); }
    this.hold.position.set(...d.hold);
    this.chest.add(this.hold);
  }

  /** Leaves only the arms and the gun, for the view through the hero's own eyes. */
  armsOnly() { this.own = true; for (const [i, a] of this.arms.entries()) a.sh.position.set(i ? 0.34 : -0.3, 0.02, i ? 0.02 : -0.05); /* from below the picture, so nobody looks into a sleeve */ const none = new THREE.BufferGeometry(), gone = [this.hips, this.chest, this.head, ...this.arms.flatMap(a => [a.pad, a.sh]), ...this.legs.flatMap(l => [l.hip, l.knee, l.foot])]; for (const o of gone) if (o) (o as THREE.Mesh).geometry = none; 
    // the upper arms are gone, so each forearm runs on in a ribbed sleeve until it has left the picture
    const k = new Kit(); k.tube([[-0.06, 0.07, 0.072], [0.05, 0.084, 0.086], [0.3, 0.1, 0.1], [0.75, 0.12, 0.12]], { color: '#1d2f30', gloss: 0.5 }, 14); for (let i = 0; i < 6; i++) k.tube([[0.05 + i * 0.075, 0.087 + i * 0.006, 0.089 + i * 0.006], [0.075 + i * 0.075, 0.094 + i * 0.006, 0.096 + i * 0.006], [0.1 + i * 0.075, 0.087 + i * 0.006, 0.089 + i * 0.006]], { color: '#2f4746', gloss: 0.5 }, 14);
    k.tube([[-0.03, 0.082, 0.084], [-0.015, 0.098, 0.1], [0.06, 0.1, 0.102], [0.075, 0.086, 0.088]], { color: '#8fa2c0', gloss: 0.9 }, 10, false);
    // slimmer wrists and larger hands than from outside: this close, a small hand looks cut off from its arm
    const sleeve = k.build(); this.d = { ...this.d, grasp: [this.d.grasp![0] * 1.4, 0.045] }; for (const a of this.arms) { const el = a.el as THREE.Mesh; el.geometry = el.geometry.clone().scale(0.84, 1, 0.84); el.add(new THREE.Mesh(sleeve, this.mat)); a.hand?.scale.multiplyScalar(1.4); }
   
    this.root.traverse(o => { o.castShadow = false; o.frustumCulled = false; }); }
  setWeapon(alias: string | null, rarity = 0) {
    if (this.weapon) { this.hold.remove(this.weapon); this.draw = 1; }
    this.weapon = null;
    if (!alias) return;
    this.weapon = weaponMesh(alias, rarity); this.shells = alias.includes('Shotgun');
    const k = this.kind === 'hero' ? 1.16 : 1;
    this.weapon.scale.setScalar(k);
    const m = weaponModel(alias, rarity);
    this.fore.copy(m.fore).multiplyScalar(k); this.muzzle.copy(m.muzzle); if (this.own) { const v = m.geo.attributes.position; this.top.set(0, -9, 0); for (let i = 0; i < v.count; i++) if (v.getY(i) > this.top.y) this.top.set(0, v.getY(i), v.getZ(i)); }
    this.hold.add(this.weapon);
  }
  /** The hands stay where they are, on a gun that is not the hero's own. */
  lendHands() { if (this.weapon) this.weapon.visible = false; }
  muzzleWorld(out: THREE.Vector3) { return this.weapon ? this.weapon.localToWorld(out.copy(this.muzzle)) : this.kind === 'Chairman' || this.kind === 'Landlord' ? this.arms[0].el.localToWorld(out.set(0, -1.05, 0)) : this.chest.getWorldPosition(out); }
  /** The highest point of the gun, its sight. */
  gunTop(out: THREE.Vector3) { return (this.weapon ?? this.hold).localToWorld(out.copy(this.top)); }
  recoil(k: number) { this.kick = Math.min(1.6, this.kick + k); }
  hit() { if (this.jolt < 0.1) this.side = Math.random() < 0.5 ? -1 : 1; this.jolt = 1; this.idle = Math.min(this.idle, 0); }

  /** Bends a two-bone limb so its end reaches `target` (in the parent's space). */
  private reach(limb: { sh: THREE.Object3D; el: THREE.Object3D }, target: THREE.Vector3, pole: THREE.Vector3) {
    const a = this.d.armU, b = this.d.wrist ?? this.d.armL, to = v1.subVectors(target, limb.sh.position), L = Math.min(to.length(), (a + b) * 0.999);
    to.normalize();
    const cosA = THREE.MathUtils.clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1), cosE = THREE.MathUtils.clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1);
    // elbow plane
    const side = v2.crossVectors(to, pole).normalize(), elbow = v3.copy(to).applyAxisAngle(side, Math.acos(cosA));
    // aim the limb's -Y down the upper arm, with X along the hinge
    const y = elbow.clone().negate(), z = new THREE.Vector3().crossVectors(side, y);
    limb.sh.quaternion.setFromRotationMatrix(m1.makeBasis(side, y, z));
    limb.el.quaternion.setFromAxisAngle(X, -(Math.PI - Math.acos(cosE)));
  }

  /** Closes a hand around `at` (chest space), turned the way `how` says on the gun; `hold` 0 lets the wrist hang loose instead. */
  private grasp(i: number, at: THREE.Vector3, how: THREE.Quaternion, pole: THREE.Vector3, hold: number) {
    const arm = this.arms[i], g = this.d.grasp; if (!arm.hand || !g) { this.reach(arm, at, pole); return; }
    const turn = this.hold.quaternion.clone().multiply(how), back = new THREE.Vector3(0, g[0], i ? -g[1] : -Math.min(g[1], 0.025)).applyQuaternion(turn).multiplyScalar(hold); this.reach(arm, at.clone().add(back), pole);
    const q = q1.copy(arm.sh.quaternion).invert().multiply(turn); if (arm.sh.scale.x < 0) q.set(q.x, -q.y, -q.z, q.w); q.premultiply(q2.copy(arm.el.quaternion).invert());
    arm.hand.quaternion.copy(arm.rest).slerp(q, hold);
  }

  /** Puts a sole on `foot` (hips space), knee forward. */
  private plant(leg: { hip: THREE.Object3D; knee: THREE.Object3D }, foot: THREE.Vector3) {
    const a = this.d.legU, b = this.d.ankle ?? this.d.legL, to = v1.subVectors(foot, leg.hip.position), full = (a + b) * 0.998, soft = full * 0.94, far = to.length(), L = Math.max(Math.abs(a - b) + 0.05, far > soft ? soft + (full - soft) * (1 - Math.exp((soft - far) / (full - soft))) : far); to.normalize(); // a long stride straightens the leg gently instead of hitting its limit
    const cosA = THREE.MathUtils.clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1), cosK = THREE.MathUtils.clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1);
    const side = v2.crossVectors(Z, to).normalize(), y = v3.copy(to).applyAxisAngle(side, -Math.acos(cosA)).negate(), z = v4.crossVectors(side, y);
    leg.hip.quaternion.setFromRotationMatrix(m1.makeBasis(side, y, z)); leg.knee.quaternion.setFromAxisAngle(X, Math.PI - Math.acos(cosK));
  }

  /** Keeps a jointed foot level with the ground whatever the shin does, as far as an ankle bends. */
  private level(leg: { hip: THREE.Object3D; knee: THREE.Object3D; foot?: THREE.Object3D }, pitch: number, yaw: number) {
    if (!leg.foot) return;
    const q = leg.foot.quaternion.copy(leg.hip.quaternion).premultiply(this.hips.quaternion).invert().multiply(q1.setFromEuler(e1.set(pitch, yaw, 0, 'YXZ')));
    if (leg.hip.scale.x < 0) q.set(q.x, -q.y, -q.z, q.w);
    q.premultiply(q1.copy(leg.knee.quaternion).invert());
    const bend = q.angleTo(q1.identity()); if (bend > 0.85) q.slerp(q1, 1 - 0.85 / bend);
  }

  update(want: Pose) {
    const { d, now: p } = this, dt = want.dt;
    if (this.fall) { this.updateFall(dt); return; }
    const ease = (o: number, t: number, r: number) => o + (t - o) * (1 - Math.exp(-dt * r));
    p.vx = ease(p.vx, want.vx / d.scale, 11); p.vz = ease(p.vz, want.vz / d.scale, 11); p.crouch = ease(p.crouch, want.crouch, 16); p.sprint = ease(p.sprint, want.sprint, 12); p.aim = ease(p.aim, want.aim, 16);
    p.pitch = ease(p.pitch, want.pitch, 40); p.reload = ease(p.reload, want.reload > 0 ? bump(1 - want.reload, 0, 0.18, 0.8, 1) : 0, 18); p.throwing = big(this.kind) || this.champ ? ease(p.throwing, want.throwing, 14) : ease(p.throwing, want.throwing > 0 ? 1 : 0, 20); p.strike = ease(p.strike ?? 0, want.strike ?? 0, 26);
    const roll = want.roll * want.roll * (3 - 2 * want.roll), tuck = Math.sin(roll * Math.PI);
    const gait = GAIT[this.kind], dash = Math.sin(smooth(want.dash ?? 0) * Math.PI), dx = want.dashX ?? 0, dz = want.dashZ ?? 0;
    // turning on the spot takes small steps, and the body leans into every start, stop and turn
    const yaw = this.root.rotation.y, by = this.yawWas === null || dt <= 0 ? 0 : Math.atan2(Math.sin(yaw - this.yawWas), Math.cos(yaw - this.yawWas)) / dt; this.yawWas = yaw; this.spin = ease(this.spin, THREE.MathUtils.clamp(by, -7, 7), 10);
    this.leanX = ease(this.leanX, THREE.MathUtils.clamp((want.vx / d.scale - p.vx) * 0.045, -0.2, 0.2), 9); this.leanZ = ease(this.leanZ, THREE.MathUtils.clamp((want.vz / d.scale - p.vz) * 0.04, -0.2, 0.2), 9);
    // the stride follows the speed with its own ease, so the first step grows instead of popping out
    const go = this.stride; go.x = ease(go.x, p.vx, 16); go.y = ease(go.y, p.vz, 16);
    const speed = Math.hypot(go.x, go.y), k = THREE.MathUtils.smoothstep(speed, 0.1, 3), still = (1 - k) * (1 - p.crouch);
    // one full cycle is a step of each foot; faster means longer and slightly quicker steps
    const shuffle = (1 - k) * THREE.MathUtils.smoothstep(Math.abs(this.spin), 0.7, 3), rate = (1.05 + speed * 0.17) * gait.pace, ground = THREE.MathUtils.clamp(0.58 - speed * 0.026, 0.36, 0.58);
    this.phase += dt * rate * Math.PI * 2 * Math.max(Math.min(1, speed / 0.6), shuffle * 1.2);
    // left alone for a while, everybody finds something to do: look about, check the weapon, loosen the neck
    const calm = speed < 0.2 && p.crouch < 0.1 && want.aim < 0.05 && !want.reload && !want.throwing && !want.strike && !want.roll && !want.dash; this.idle = calm ? this.idle + dt : Math.max(-2, Math.min(this.idle, 0) - dt); if (this.idle > 6.5) { this.idle = -1.5 - Math.random() * 3; this.act = (this.act + 1 + Math.floor(Math.random() * 2)) % 3; }
    const doing = (n: number) => this.act === n && this.idle > 0 ? 1 : 0, glance = ease(this.gestures[0], doing(0) * bump(this.idle, 0, 0.8, 4.6, 5.8), 8), check = ease(this.gestures[1], doing(1) * bump(this.idle, 0, 1, 4, 5.4), 8), loosen = ease(this.gestures[2], doing(2) * bump(this.idle, 0, 0.7, 4, 5.4), 8); this.gestures = [glance, check, loosen]; const t = Math.max(0, this.idle), scan = this.scan = ease(this.scan, Math.sin(t * 1.45), 8), wag = this.wag = ease(this.wag, Math.sin(t * 2.6), 8); this.breathe += dt * 2; this.draw *= Math.exp(-dt * 9);
    this.kick *= Math.exp(-dt * 16); this.jolt *= Math.exp(-dt * 9); this.flinch = ease(this.flinch, this.jolt, 32);
    // the pelvis leans into the direction of travel, forwards or backwards, while the chest keeps aiming
    const turn = speed > 0.05 ? Math.atan2(p.vx * Math.sign(p.vz || 1), Math.abs(p.vz) + 0.6) * k : 0;
    this.pelvis = ease(this.pelvis, turn * 0.55 - still * 0.4 - THREE.MathUtils.clamp(this.spin * 0.05, -0.25, 0.25) * (1 - k), 10);
    // a walk is highest over the standing leg and a run is lowest there; in between the body hardly rises at all. `over` is 1 with a leg right under the body
    const side = Math.sin(this.phase + Math.PI * (0.5 - ground)), front = Math.cos(this.phase + Math.PI * (0.5 - ground)), over = Math.cos(2 * (this.phase - Math.PI * ground)), run = smooth((speed - 2) / 3.2), bob = over * (0.013 - 0.036 * run) * k * gait.bounce;
    this.hips.rotation.y = this.pelvis + front * 0.1 * k * gait.swing;
    const reach = d.hip - 0.04 - d.legU - d.legL;
    const rock = Math.sin(this.breathe * 0.31) * still;
    this.hips.position.set(-side * 0.02 * k * gait.sway * (1 - run * 0.5) + rock * 0.035, d.hip - dash * 0.2 - p.crouch * d.legL * 0.8 - 0.06 * k - still * 0.035 + bob + Math.sin(this.breathe) * 0.005, 0);
    this.hips.rotation.x = p.sprint * 0.25 + p.crouch * 0.2 + THREE.MathUtils.clamp(p.vz, -4, 6) * 0.012 * gait.lean + this.leanZ + dash * dz * 0.3; this.hips.rotation.z = -p.vx * 0.012 - this.leanX - dash * dx * 0.38 - side * 0.03 * k * (gait.sway - 0.3) - rock * 0.05 + THREE.MathUtils.clamp(this.spin * speed * 0.006, -0.16, 0.16);
    // the spine and the neck take up most of the step, so the head and the gun glide
    this.chest.position.y = d.chest - bob * 0.4; this.head.position.y = d.neck - bob * 0.3;
    this.hips.updateMatrix(); m2.copy(this.hips.matrix).invert();
    const air = this.air = ease(this.air, want.jump ?? 0, 18);
    this.legs.forEach((leg, i) => {
      const s = i ? 1 : -1, u = (((this.phase / (Math.PI * 2) + i * 0.5) % 1) + 1) % 1; let along: number, lift = 0, pitch: number;
      const ahead = THREE.MathUtils.clamp(go.y / 1.5, -0.35, 1) * k; // heel first, over the sole, off the toes
      if (u < ground) { along = 0.5 - u / ground; const q = u / ground; pitch = (0.6 * smooth((q - 0.55) / 0.45) - 0.3 * (1 - smooth(q / 0.22))) * ahead; } else { // the foot leaves and meets the ground at the ground's own speed, so it never snaps
        const w = (u - ground) / (1 - ground), m = -(1 - ground) / ground; along = w * w * (3 - 2 * w) - 0.5 + m * (w * (1 - w) * (1 - 2 * w)); lift = Math.sin(w * Math.PI) ** 2; pitch = (0.6 - 0.9 * smooth(w / 0.85)) * ahead; }
      const tip = Math.sin(Math.abs(pitch)) * (pitch > 0 ? 0.17 : 0.075) * (d.sole ?? 0);
      const span = ground / rate, rest = Math.max(still, p.crouch * (1 - k));
      foot.set(s * (d.hipW * (1 + 0.1 * k) + rest * 0.07) + along * go.x * span + dash * dx * (s * dx > 0 ? 0.3 : -0.16), reach + d.legL - (d.ankle ?? d.legL) + tip + lift * ((0.05 + 0.04 * speed) * k * gait.lift + shuffle * 0.07) + tuck * 0.42 + dash * (s * dx > 0 ? 0.22 : 0.05), along * go.y * span + rest * (i ? 0.24 : -0.17) - lift * go.y * 0.02 + tuck * 0.12 + dash * dz * (i ? 0.26 : -0.12));
      if (air > 0) { const up = THREE.MathUtils.clamp((want.rise ?? 0) / 5, -1, 1), near = s * (go.y < -0.5 ? -1 : 1) > 0; foot.lerp(v4.set(s * (d.hipW + 0.03), reach + d.legL - (d.ankle ?? d.legL) + (near ? 0.36 : 0.16) * (0.65 + up * 0.35), near ? 0.26 : -0.24 - up * 0.08), air); pitch += (near ? 0.25 : 0.75) * air; } // one knee up, the other leg trailing
      this.plant(leg, foot.applyMatrix4(m2)); this.level(leg, pitch, this.hips.rotation.y * 0.8 + s * (0.1 + rest * 0.12));
    });
    // chest: undo the pelvis turn, add aim pitch
    this.chest.rotation.set(d.hunch * (1 - p.aim * 0.4) + p.pitch * 0.55 - this.hips.rotation.x * 0.6 - this.flinch * 0.25 - this.kick * 0.03 + check * 0.1 - loosen * 0.12 + p.strike * 0.35, -this.hips.rotation.y - front * (0.1 * p.sprint + 0.045 * gait.swing * k) + glance * scan * 0.22 + this.flinch * this.side * 0.22 + p.strike * 0.5, -this.hips.rotation.z * (1 - dash * 0.5) + side * 0.02 * k * gait.swing + this.flinch * this.side * 0.1 + loosen * wag * 0.07);
    this.head.rotation.set(-d.hunch * 0.8 + p.pitch * 0.35 + this.flinch * 0.3 + check * 0.42 + loosen * 0.1 + bob * 0.35, glance * scan * 0.6 + front * 0.045 * gait.swing * k + THREE.MathUtils.clamp(this.spin * 0.07, -0.35, 0.35) * (1 - p.aim) - check * 0.2 - this.flinch * this.side * 0.3, loosen * wag * 0.32 - this.hips.rotation.z * 0.3);
    const [hx, hy, hz] = d.hold, up = 0.11 * p.aim;
    this.hold.position.set(hx * (1 - p.aim * 0.35) + side * 0.008 * k * gait.sway, hy + up + (this.own ? p.sprint * 0.08 + p.reload * (this.shells ? 0.16 : 0.04) : p.sprint * -0.1) - this.draw * 0.16 + this.hop * 0.035 + check * 0.1 + p.strike * 0.12 - glance * 0.05 + Math.sin(this.breathe) * 0.004 - Math.cos(2 * (this.phase - Math.PI * ground) - 0.9) * 0.007 * k * gait.bounce, hz - this.kick * 0.06 + p.strike * 0.2);
    this.hold.rotation.set(p.pitch * 0.45 - d.hunch * (1 - p.aim * 0.4) - this.kick * 0.09 + p.sprint * 0.35 + p.reload * (this.shells ? 0.15 : -0.35) + this.draw * 0.8 - check * 0.5 + glance * 0.25 - p.strike * 0.5, p.sprint * 0.9 + check * 0.45 + p.strike * 0.9 - THREE.MathUtils.clamp(this.spin * 0.03, -0.14, 0.14) * (1 - p.aim * 0.7), p.reload * (this.shells ? -0.75 : 0.45) + check * -0.55);
    this.lay = want.lay ?? 0; if (this.lay > 0.001) this.stretch(want);
    // a long gun is held side on: the left shoulder comes forward until its hand reaches the barrel, while the gun and the eyes stay on the target
    this.bladed = ease(this.bladed, this.weapon && this.kind !== 'Shield' ? THREE.MathUtils.clamp(this.fore.z * 2, 0, 0.78) * (1 - p.sprint * 0.35) : 0, 9); const blade = this.bladed * (1 - this.lay);
    if (blade > 0.001) { this.hold.position.z -= blade * 0.17; q2.setFromAxisAngle(Y, blade); this.chest.quaternion.multiply(q1.copy(q2).invert()); this.hold.position.applyQuaternion(q2); this.hold.quaternion.premultiply(q2); this.head.quaternion.premultiply(q2); }
    if (this.gear) {
      this.guardNow = ease(this.guardNow, this.guard, 9); const [x, y, z] = d.gear!, off = 1 - this.guardNow;
      if (this.kind === 'Shield') { this.gear.position.set(x + off * 0.62, y + Math.sin(this.phase * 2) * 0.02 * k - p.crouch * 0.2, z - off * 0.4 + this.flinch * -0.05); this.gear.rotation.set(-0.05 - this.flinch * 0.06, off * 1.15, 0); }
      else if (this.kind === 'Roulette') { this.whirl += dt * (0.7 + p.throwing * 11); this.gear.position.set(x, y + Math.sin(this.breathe) * 0.01, z); this.gear.rotation.set(this.hips.rotation.x * 0.8, this.whirl, this.hips.rotation.z * 0.8, 'ZXY'); }
      else { this.gear.position.set(x + Math.sin(this.phase) * 0.05 * k, y + Math.sin(this.phase * 2) * 0.05 * k - p.crouch * 0.3, z + go.y * 0.012); this.gear.rotation.set(Math.sin(this.phase) * 0.1 * k, 0, Math.sin(this.phase) * -0.16 * k); }
    }
    if (this.kind === 'Bomber') this.arms.forEach((a, i) => { a.sh.rotation.set(-2.75 - Math.sin(this.phase * 2) * 0.08 * k, 0, (i ? -1 : 1) * 0.02); a.el.rotation.set(-0.35, 0, 0); });
    else if (this.kind === 'Imp') this.arms.forEach((a, i) => { a.sh.rotation.set(-1.15 - Math.sin(this.phase + i * Math.PI) * 0.5 * k - p.strike! * 1.1, 0, (i ? 1 : -1) * 0.25); a.el.rotation.set(-0.7, 0, 0); });
    else if (this.kind === 'Chairman') {
      this.arms[0].sh.rotation.set(-0.35 - p.aim * 0.85 - p.pitch * 0.6 + this.kick * 0.05, 0, -0.16 * (1 - p.aim)); this.arms[0].el.rotation.set(-0.5 + p.aim * 0.22, 0, 0);
      this.arms[1].sh.rotation.set(-0.3 - Math.sin(this.phase) * 0.35 * k - p.throwing * 1.9, 0, 0.2); this.arms[1].el.rotation.set(-0.7, 0, 0);
    } else if (this.kind === 'Dealer' && !this.weapon) { // one hand deals from the other
      const deal = p.throwing; this.arms[0].sh.rotation.set(-0.7 - deal * 0.75 - Math.sin(this.phase) * 0.3 * k, 0, 0.35 - deal * 0.8); this.arms[0].el.rotation.set(-1.35 + deal * 1.1, 0, 0);
      this.arms[1].sh.rotation.set(-0.62 + Math.sin(this.phase) * 0.12 * k, 0, 0.1); this.arms[1].el.rotation.set(-1.15, 0, 0);
    } else if (this.kind === 'Jackpot') { // the lever goes down, and off they go
      this.arms[0].sh.rotation.set(-2.2 + p.throwing * 1.6, 0, -0.5 + p.throwing * 0.2); this.arms[0].el.rotation.set(-0.35, 0, 0);
      this.arms[1].sh.rotation.set(-0.35 - Math.sin(this.phase) * 0.35 * k - p.throwing * 0.7, 0, 0.32); this.arms[1].el.rotation.set(-0.6, 0, 0);
    } else if (this.kind === 'Landlord') {
      const at = p.aim * (1 - p.throwing); this.arms[0].sh.rotation.set(-0.4 - at * 0.8 - p.throwing * 2.1 - p.pitch * 0.6 * at + this.kick * 0.05, 0, -0.26 * (1 - at)); this.arms[0].el.rotation.set(-0.6 + at * 0.3 + p.throwing * 0.5, 0, 0);
      this.arms[1].sh.rotation.set(-0.3 - Math.sin(this.phase) * 0.4 * k - p.throwing * 1.8, 0, 0.32); this.arms[1].el.rotation.set(-0.65, 0, 0);
    } else if (this.kind === 'Ohm' || this.kind === 'Roulette' || this.champ?.moves === 'spark') this.arms.forEach((a, i) => { a.sh.rotation.set(-0.55 + Math.sin(this.breathe * 1.3 + i * 2) * 0.12 - p.throwing * 1.9, 0, (i ? 1 : -1) * (0.5 + p.throwing * 0.35)); a.el.rotation.set(-0.95 + p.throwing * 0.7, 0, 0); });
    else if (this.kind === 'Boss' || this.champ?.moves === 'smash') {
      this.arms[0].sh.rotation.set(-0.5 + p.throwing * -2.1 + Math.sin(this.phase) * 0.2 * k, 0, -0.35); this.arms[0].el.rotation.set(-0.7 + p.throwing * 0.6, this.phase * 0, 0);
      this.arms[1].sh.rotation.set(-0.3 - Math.sin(this.phase) * 0.4 * k - p.throwing * 1.8, 0, 0.35); this.arms[1].el.rotation.set(-0.6, 0, 0);
    } else if (this.weapon) {
      this.hold.updateMatrix();
      const grip = new THREE.Vector3(0, -0.055, -0.015).multiplyScalar(this.kind === 'hero' ? 1.16 : 1).applyMatrix4(this.hold.matrix), fore = this.fore.clone().setY(this.fore.y - 0.02);
      const r = want.reload > 0 ? 1 - want.reload : 1, belt = new THREE.Vector3(0.24, -0.02, 0.16), port = this.fore.clone().multiplyScalar(0.35).setY(-0.16).applyMatrix4(this.hold.matrix); fore.applyMatrix4(this.hold.matrix);
      { // as far out along the barrel as the arm goes
        const sh = this.arms[1].sh.position, far = (d.armU + (d.wrist ?? d.armL)) * 0.97 + 0.1, end = v1.set(0, fore.y, 0).copy(this.hold.position), dir = v2.set(0, 0, 1).applyQuaternion(this.hold.quaternion); for (let i = 0; i < 12 && fore.distanceTo(sh) > far && fore.distanceTo(end) > 0.16; i++) fore.addScaledVector(dir, -0.035);
      }
      if (want.reload > 0) { // shells go in one by one; a magazine comes out, a new one goes in, and the bolt is pulled
        if (this.shells) { const n = Math.max(0, r - 0.12) / 0.7 * 3, q = r > 0.82 ? 0 : 0.5 - 0.5 * Math.cos((n % 1) * Math.PI * 2); fore.lerp(port, bump(r, 0, 0.12, 0.84, 0.95)).lerp(belt, q); this.hop = 0; }
        else { fore.lerp(port, bump(r, 0, 0.16, 0.76, 0.88)).lerp(belt, bump(r, 0.2, 0.38, 0.44, 0.62)); fore.y += bump(r, 0.76, 0.84, 0.88, 0.97) * 0.12; this.hop = bump(r, 0.6, 0.64, 0.66, 0.76) + bump(r, 0.82, 0.86, 0.88, 0.96) * 0.7; }
      } else this.hop = ease(this.hop, 0, 14);
      if (p.throwing > 0.01) { const w = 1 - want.throwing, back = new THREE.Vector3(0.42, 0.72, -0.12), front = new THREE.Vector3(0.2, 0.5, 0.58); fore.lerp(back.lerp(front, smooth((w - 0.12) / 0.4)).setY(0.72 + Math.sin(smooth((w - 0.12) / 0.4) * Math.PI) * 0.12 - smooth((w - 0.5) / 0.5) * 0.4), smooth(p.throwing)); this.chest.rotation.y += (smooth((w - 0.12) / 0.4) - 0.6) * -0.45 * p.throwing; }
      this.grasp(0, grip, GRIP, new THREE.Vector3(-0.55, -1, -0.35), 1);
      if (this.kind === 'Shield') fore.lerp(v1.set(0.4 + (1 - this.guardNow) * 0.3, 0.02, 0.42), 0.999); // the other hand holds the door
      this.grasp(1, fore, this.own ? CLASP : CRADLE, new THREE.Vector3(this.own ? 0.9 : 0.6, -1, -0.2), this.kind === 'Shield' ? 0 : 1 - smooth(p.throwing));
    } else {
      this.arms.forEach((a, i) => { a.sh.rotation.set(Math.sin(this.phase + i * Math.PI) * 0.5 * k, 0, (i ? 1 : -1) * 0.14); a.el.rotation.set(-0.25, 0, 0); });
    }
    // shoulder plates only follow a third of the way, so they stay on top of the shoulder
    for (const a of this.arms) a.pad.quaternion.identity().slerp(a.sh.quaternion, 0.3);
    // dodge roll
    this.body.rotation.x = roll * Math.PI * 2; this.body.rotation.z = 0;
    this.body.position.set(0, tuck * 0.2 + (1 - Math.cos(roll * Math.PI * 2)) * 0.42, 0);
    if (this.lay > 0.001) { const hip = d.hip * d.scale; this.body.quaternion.copy(this.tilt); this.body.position.set(0, THREE.MathUtils.lerp(hip, 0.26 + (want.lift ?? 0), this.lay), 0).sub(v1.set(0, hip, 0).applyQuaternion(this.tilt)); }
  }
  private pelvis = 0; private lay = 0; private air = 0; private bladed = 0; private readonly tilt = new THREE.Quaternion();
  /** The body lies along the leap while the gun and the eyes stay on the target, so turning rolls the figure around its own length. */
  private stretch(want: Pose) {
    const w = this.lay, x = want.layX ?? 0, z = want.layZ ?? 1, air = Math.min(1, (want.lift ?? 0) * 2.2), pitch = this.now.pitch;
    this.tilt.setFromAxisAngle(new THREE.Vector3(z, 0, -x).normalize(), w * 1.46);
    this.hips.position.set(0, this.d.hip, 0); this.hips.quaternion.slerp(q1.identity(), w); this.chest.quaternion.slerp(q1.setFromEuler(e1.set(-0.26 * z, 0, 0.2 * x)), w);
    const back = this.tilt.clone().multiply(this.hips.quaternion).multiply(this.chest.quaternion).invert(), aim = new THREE.Quaternion().setFromAxisAngle(X, pitch), face = back.clone().multiply(aim), off = face.angleTo(q1.identity());
    this.hold.position.lerp(new THREE.Vector3(this.d.hold[0], -0.1, 0.44).applyQuaternion(face).add(v1.set(0, this.d.shoulderY, 0)), w); this.hold.quaternion.slerp(face, w);
    if (off > 1.15) face.slerp(q1.identity(), 1 - 1.15 / off); this.head.quaternion.slerp(face, w);
    this.legs.forEach((l, i) => { l.hip.quaternion.slerp(q1.setFromEuler(e1.set((i ? 0.12 : -0.42 * air) + (z < 0 ? -0.3 : 0), 0, 0)), w); l.knee.quaternion.slerp(q1.setFromAxisAngle(X, i ? 0.2 : 0.35 + air * 0.6), w); l.foot?.quaternion.slerp(q1.setFromAxisAngle(X, 0.7), w); });
  }
  /** A body that is already falling takes another hit. */
  shove(push: THREE.Vector3) { if (this.fall) { const v = this.fall.vel, up = Math.max(v.y, push.y); v.add(push).setY(0).clampLength(0, 3).setY(up); this.fall.loose = this.fall.loose.map((x, i) => i === 9 ? x : THREE.MathUtils.clamp(x + Math.random() - 0.5, -1, 1)); } }

  /** Loose-limbed fall away from the shot. `pop` removes the head (headshots). */
  die(push: THREE.Vector3, pop: boolean) {
    const local = push.clone().applyQuaternion(this.root.getWorldQuaternion(q1).invert());
    this.body.position.set(0, 0, 0); this.fall = { t: this.lay > 0.5 ? 0.6 : 0, vel: push.clone().setY(Math.max(1.2, push.length() * 0.35)), spin: local.z > 0 ? 1 : -1, side: Math.random() - 0.5, loose: Array.from({ length: 10 }, () => Math.random() * 2 - 1) };
    if (pop) this.head.visible = false;
  }
  private updateFall(dt: number) {
    const f = this.fall!; f.t += dt;
    // three ways down: thrown over, spun round by the shot, or knees first and then over
    const L = f.loose, way = L[9] < -0.35 ? 'spin' : L[9] < 0.35 ? 'throw' : 'knees', late = way === 'knees' ? 0.38 : 0, k = THREE.MathUtils.clamp((f.t - late) / (way === 'knees' ? 0.6 : 0.55), 0, 1), e = k * k * (3 - 2 * k) + Math.sin(THREE.MathUtils.clamp((f.t - late - 0.55) / 0.3, 0, 1) * Math.PI) * -0.05, sink = way === 'knees' ? smooth(f.t / 0.35) * (1 - e) : 0; if (late) { f.vel.x *= Math.exp(-dt * 5); f.vel.z *= Math.exp(-dt * 5); }
    f.vel.y -= 14 * dt; f.vel.x *= Math.exp(-dt * 3); f.vel.z *= Math.exp(-dt * 3);
    this.root.position.x += f.vel.x * dt; this.root.position.z += f.vel.z * dt;
    this.root.position.y = Math.max(0, this.root.position.y + f.vel.y * dt);
    this.body.rotation.set(f.spin * e * 1.5, way === 'spin' ? e * Math.sign(f.side || 1) * 2.4 : 0, f.side * e * 0.7);
    this.body.position.y = e * 0.13 * this.d.scale;
    this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, this.d.hip * 0.55, 1 - Math.exp(-dt * 6)); this.hips.rotation.set(0, L[0] * 0.3 * e, 0);
    this.chest.rotation.set(-f.spin * 0.15 * e + L[1] * 0.2 * e, L[2] * 0.4 * e, 0); this.head.rotation.set(L[3] * 0.6 * e, L[4] * 0.8 * e, 0);
    this.arms.forEach((a, i) => { a.sh.quaternion.slerp(q2.setFromEuler(new THREE.Euler(L[5 + i] * 1.2, 0, (i ? 1 : -1) * (0.7 + Math.abs(L[7 + i]) * 0.9))), 1 - Math.exp(-dt * 8)); a.el.quaternion.slerp(q2.setFromAxisAngle(X, -0.4 - Math.abs(L[i]) * 0.6), 1 - Math.exp(-dt * 8)); });
    this.legs.forEach((l, i) => { l.hip.rotation.x = THREE.MathUtils.lerp(l.hip.rotation.x, L[i] * 0.6 - 0.2, 1 - Math.exp(-dt * 7)); l.hip.rotation.z = (i ? 1 : -1) * 0.25 * e; l.knee.rotation.x = THREE.MathUtils.lerp(l.knee.rotation.x, 0.3 + Math.abs(L[8 + i]) * 0.8, 1 - Math.exp(-dt * 7)); });
    if (sink > 0) for (const l of this.legs) { l.knee.rotation.x += (1.9 - l.knee.rotation.x) * sink * Math.min(1, dt * 14); l.hip.rotation.x += (-0.35 - l.hip.rotation.x) * sink * Math.min(1, dt * 14); }
    this.hold.visible = f.t < 0.25;
  }
  get fallTime() { return this.fall?.t ?? 0; }
  /** Gets up again: the fall played backwards. True once on both feet. */
  rise(dt: number) { const f = this.fall; if (!f) return true; f.vel.set(0, 0, 0); f.t = Math.min(f.t, 1) - dt * 3; if (f.t > 0) return false; this.stand(); return true; }
  stand() { this.fall = null; this.head.visible = true; this.hold.visible = true; this.body.rotation.set(0, 0, 0); this.body.position.y = 0; this.hips.rotation.set(0, 0, 0); this.root.position.y = 0; this.yawWas = null; }
  dispose() { this.mat.dispose(); this.reels?.dispose(); }
}
export const figureScale = (k: Figure) => figure(k).d.scale;
export const figureHeight = (k: Figure) => { const d = figure(k).d; return (d.hip + d.chest + d.neck + 0.27) * d.scale; };
