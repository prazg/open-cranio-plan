/**
 * Parametric 3D-Printable Patient-Specific Slotted Burr-Hole Angle Guide Generator
 *
 * Pure Vanilla JS 3D triangle mesh builder + Binary STL serializer + Interactive 3D Canvas Preview.
 * Zero external libraries!
 *
 * Design features for real low-resource neurosurgical prototyping:
 *  - Circular cranial tripod baseplate (default 36 mm OD, 4 mm height) with an Anterior
 *    Nasion Orientation Pointer triangle (+Y = Anterior / Nasion).
 *  - Angled guide barrel tilted to the exact patient Coronal (alpha) & Sagittal (beta) angles.
 *  - Side release C-slot running the full length of the barrel + baseplate so the surgeon
 *    can slide the guide off the EVD catheter after cannulation without dislodging it!
 */

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function addQuad(tris, a, b, c, d) {
  tris.push([a, b, c]);
  tris.push([a, c, d]);
}

/**
 * Build a slotted cylindrical shell (C-channel open on one side for lateral catheter release)
 * along an arbitrary tilt direction vector.
 */
function appendSlottedCylinder(tris, {
  innerR,
  outerR,
  zStart,
  length,
  tiltXRad = 0,
  tiltYRad = 0,
  segments = 44,
  slotHalfAngleRad = 0.34,
  slotCenterAngle = Math.PI // Open posteriorly so anterior arrow stays solid
}) {
  // Direction vector of cylinder axis upward from skull base
  const ux = Math.sin(tiltXRad);
  const uy = Math.sin(tiltYRad);
  const uz = Math.sqrt(Math.max(0.25, 1 - ux * ux - uy * uy));
  const axis = normalize([ux, uy, uz]);

  // Orthonormal basis (e1, e2) perpendicular to cylinder axis
  const ref = Math.abs(axis[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const e1 = normalize(cross(ref, axis));
  const e2 = normalize(cross(axis, e1));

  const startAngle = slotCenterAngle + slotHalfAngleRad;
  const sweep = 2 * Math.PI - 2 * slotHalfAngleRad;

  const ringPoint = (distAlongAxis, r, angle) => {
    const cx = axis[0] * distAlongAxis;
    const cy = axis[1] * distAlongAxis;
    const cz = zStart + axis[2] * distAlongAxis;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    return [
      cx + r * (ca * e1[0] + sa * e2[0]),
      cy + r * (ca * e1[1] + sa * e2[1]),
      cz + r * (ca * e1[2] + sa * e2[2])
    ];
  };

  const botIn = [];
  const botOut = [];
  const topIn = [];
  const topOut = [];

  for (let s = 0; s <= segments; s++) {
    const ang = startAngle + (sweep * s) / segments;
    botIn.push(ringPoint(0, innerR, ang));
    botOut.push(ringPoint(0, outerR, ang));
    topIn.push(ringPoint(length, innerR, ang));
    topOut.push(ringPoint(length, outerR, ang));
  }

  for (let s = 0; s < segments; s++) {
    // Outer wall
    addQuad(tris, botOut[s], botOut[s + 1], topOut[s + 1], topOut[s]);
    // Inner bore wall (flipped winding)
    addQuad(tris, botIn[s + 1], botIn[s], topIn[s], topIn[s + 1]);
    // Top rim
    addQuad(tris, topOut[s], topOut[s + 1], topIn[s + 1], topIn[s]);
    // Bottom rim
    addQuad(tris, botIn[s], botIn[s + 1], botOut[s + 1], botOut[s]);
  }

  // Close the 2 C-slot end faces so mesh is watertight
  addQuad(tris, botIn[0], botOut[0], topOut[0], topIn[0]);
  addQuad(tris, botOut[segments], botIn[segments], topIn[segments], topOut[segments]);
}

/**
 * Append an anterior orientation arrow tab pointing toward Nasion (+Y direction) on the baseplate.
 */
function appendAnteriorPointer(tris, outerBaseR, baseHeight) {
  const w = 6.5;
  const y0 = outerBaseR - 2.0;
  const yTip = outerBaseR + 10.0;
  const p0 = [-w, y0, 0];
  const p1 = [w, y0, 0];
  const p2 = [0, yTip, 0];
  const q0 = [-w, y0, baseHeight];
  const q1 = [w, y0, baseHeight];
  const q2 = [0, yTip, baseHeight];

  // Top & Bottom triangles
  tris.push([q0, q1, q2]);
  tris.push([p1, p0, p2]);
  // 3 Side walls
  addQuad(tris, p0, p1, q1, q0);
  addQuad(tris, p1, p2, q2, q1);
  addQuad(tris, p2, p0, q0, q2);
}

/**
 * Generate full triangle list for the patient-specific burr-hole trajectory guide.
 */
export function buildBurrHoleGuideMesh({
  coronalDeg = 0,
  sagittalDeg = 0,
  boreDiameterMm = 3.8,
  baseDiameterMm = 36,
  towerHeightMm = 26
} = {}) {
  const tris = [];
  const innerR = Math.max(1.2, boreDiameterMm / 2);
  const towerOuterR = innerR + 3.2;
  const baseOuterR = Math.max(towerOuterR + 6, baseDiameterMm / 2);
  const baseH = 4.0;

  // Clamp angles to physically printable range (-38 .. +38 deg)
  const clampDeg = (d) => Math.max(-38, Math.min(38, Number(d) || 0));
  const tiltXRad = (clampDeg(coronalDeg) * Math.PI) / 180;
  const tiltYRad = (clampDeg(sagittalDeg) * Math.PI) / 180;

  // 1. Slotted circular cranial contact baseplate (sits flush on skull around burr hole)
  appendSlottedCylinder(tris, {
    innerR: innerR + 0.4,
    outerR: baseOuterR,
    zStart: 0,
    length: baseH,
    tiltXRad: 0,
    tiltYRad: 0,
    segments: 48,
    slotHalfAngleRad: Math.min(0.65, Math.asin(Math.min(0.95, (innerR + 0.5) / baseOuterR)) + 0.12),
    slotCenterAngle: -Math.PI / 2 // Posterior slot opening (-Y)
  });

  // 2. Angled slotted catheter guide tower tilted to patient trajectory
  appendSlottedCylinder(tris, {
    innerR,
    outerR: towerOuterR,
    zStart: 1.5,
    length: Math.max(14, towerHeightMm),
    tiltXRad,
    tiltYRad,
    segments: 40,
    slotHalfAngleRad: 0.48,
    slotCenterAngle: -Math.PI / 2
  });

  // 3. Anterior orientation pointer (+Y = toward Nasion)
  appendAnteriorPointer(tris, baseOuterR, baseH);

  return {
    triangles: tris,
    stats: {
      triangleCount: tris.length,
      boreDiameterMm: Number(boreDiameterMm),
      baseDiameterMm: Number(baseDiameterMm),
      towerHeightMm: Number(towerHeightMm),
      coronalDeg: clampDeg(coronalDeg),
      sagittalDeg: clampDeg(sagittalDeg)
    }
  };
}

/**
 * Serialize triangle mesh to standard Binary STL (ArrayBuffer) compatible with all 3D slicers.
 */
export function serializeBinaryStl(triangles, headerText = 'OpenCranioPlan Patient-Specific Burr-Hole Guide (mm)') {
  const count = triangles.length;
  const buf = new ArrayBuffer(84 + count * 50);
  const dv = new DataView(buf);
  const bytes = new Uint8Array(buf);

  for (let i = 0; i < Math.min(80, headerText.length); i++) {
    bytes[i] = headerText.charCodeAt(i);
  }
  dv.setUint32(80, count, true);

  let offset = 84;
  for (let t = 0; t < count; t++) {
    const [a, b, c] = triangles[t];
    const n = normalize(cross(sub(b, a), sub(c, a)));
    dv.setFloat32(offset, n[0], true); offset += 4;
    dv.setFloat32(offset, n[1], true); offset += 4;
    dv.setFloat32(offset, n[2], true); offset += 4;

    for (const pt of [a, b, c]) {
      dv.setFloat32(offset, pt[0], true); offset += 4;
      dv.setFloat32(offset, pt[1], true); offset += 4;
      dv.setFloat32(offset, pt[2], true); offset += 4;
    }
    dv.setUint16(offset, 0, true); offset += 2;
  }

  return buf;
}

/**
 * Lightweight 2D Canvas 3D Projection Renderer (painter's algorithm) for interactive STL preview.
 */
export function renderMeshPreview(canvas, triangles, { yaw = 0.65, pitch = 0.55 } = {}) {
  if (!canvas || !triangles) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#090f19';
  ctx.fillRect(0, 0, w, h);

  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);

  const project = ([x, y, z]) => {
    const cz = z - 12;
    const x1 = x * cy - y * sy;
    const y1 = x * sy + y * cy;
    const y2 = y1 * cp - cz * sp;
    const z2 = y1 * sp + cz * cp;
    const scale = Math.min(w, h) * 0.0135;
    return [w * 0.5 + x1 * scale, h * 0.54 - z2 * scale, y2];
  };

  const light = normalize([0.4, -0.5, 0.78]);
  const projected = [];

  for (const [a, b, c] of triangles) {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    const pa = project(a);
    const pb = project(b);
    const pc = project(c);
    const depth = (pa[2] + pb[2] + pc[2]) / 3;
    const lum = Math.max(0.22, Math.min(1, 0.35 + 0.65 * Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2])));
    projected.push({ pa, pb, pc, depth, lum });
  }

  projected.sort((u, v) => u.depth - v.depth);

  for (const f of projected) {
    const r = Math.round(56 * f.lum);
    const g = Math.round(189 * f.lum);
    const b = Math.round(248 * f.lum);
    ctx.beginPath();
    ctx.moveTo(f.pa[0], f.pa[1]);
    ctx.lineTo(f.pb[0], f.pb[1]);
    ctx.lineTo(f.pc[0], f.pc[1]);
    ctx.closePath();
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // Label anterior Nasion pointer direction
  const tip = project([0, 32, 4]);
  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('▲ NASION (ANTERIOR)', Math.max(8, Math.min(w - 138, tip[0] - 52)), Math.max(18, Math.min(h - 10, tip[1] - 6)));
}
