/**
 * 90-Second "Ruler-Guided" Craniometric Trajectory Math Engine
 *
 * Converts anatomical fiducials (Nasion, Tragus/EAM, Midline, Target, Entry) into
 * practical operating-room measurements executable with a $1 sterile ruler & protractor:
 *   - Distance posterior to Nasion along sagittal line (cm)
 *   - Distance lateral from midline (cm, Left/Right)
 *   - Distance superior to Tragus / Canthomeatal baseline (cm)
 *   - Total Insertion Depth (cm) + CT-estimated skull thickness (mm)
 *   - Coronal tilt angle (° medial/lateral) & Sagittal tilt angle (° anterior/posterior)
 *   - Auto-suggest Kocher's Point (EVD) and Shortest Orthogonal Scalp Projection (EDH/SDH/ICH)
 */

export function voxelToMm(pt, vol) {
  if (!pt || !vol) return null;
  return {
    x: pt.i * vol.dx,
    y: pt.j * vol.dy,
    z: pt.k * vol.dz
  };
}

export function mmToVoxel(mm, vol) {
  return {
    i: Math.max(0, Math.min(vol.nx - 1, Math.round(mm.x / vol.dx))),
    j: Math.max(0, Math.min(vol.ny - 1, Math.round(mm.y / vol.dy))),
    k: Math.max(0, Math.min(vol.nz - 1, Math.round(mm.z / vol.dz)))
  };
}

export function sampleVolume(vol, i, j, k) {
  const ii = Math.max(0, Math.min(vol.nx - 1, Math.round(i)));
  const jj = Math.max(0, Math.min(vol.ny - 1, Math.round(j)));
  const kk = Math.max(0, Math.min(vol.nz - 1, Math.round(k)));
  return vol.data[kk * vol.nx * vol.ny + jj * vol.nx + ii];
}

/**
 * Cast a ray outward from inside the head to find the outer scalp/skull surface voxel.
 */
function projectToOuterSurface(vol, startMm, dirUnit) {
  let lastTissue = { ...startMm };
  const threshold = vol.isCalibratedHU ? -350 : (vol.minVal + (vol.maxVal - vol.minVal) * 0.15);
  for (let d = 1; d <= 160; d += 1.0) {
    const p = {
      x: startMm.x + dirUnit.x * d,
      y: startMm.y + dirUnit.y * d,
      z: startMm.z + dirUnit.z * d
    };
    const i = Math.round(p.x / vol.dx);
    const j = Math.round(p.y / vol.dy);
    const k = Math.round(p.z / vol.dz);
    if (i < 1 || i >= vol.nx - 1 || j < 1 || j >= vol.ny - 1 || k < 1 || k >= vol.nz - 1) {
      break;
    }
    const val = sampleVolume(vol, i, j, k);
    if (val > threshold) {
      lastTissue = p;
    } else if (d > 12) {
      break;
    }
  }
  return mmToVoxel(lastTissue, vol);
}

/**
 * Auto-suggest classic Kocher's Point for EVD / frontal shunt:
 * ~11 cm posterior to Nasion along cranial arc (~5.5-6.5 cm straight AP behind nasion
 * at the high frontal convexity) and 3.0 cm lateral to midline on target's hemisphere.
 */
export function autoSuggestKocherEntry(vol, landmarks) {
  if (!vol || !landmarks.nas || !landmarks.tgt) return null;
  const nasMm = voxelToMm(landmarks.nas, vol);
  const midMm = landmarks.mid ? voxelToMm(landmarks.mid, vol) : { x: (vol.nx * vol.dx) / 2, y: (vol.ny * vol.dy) / 2, z: vol.nz * vol.dz * 0.85 };
  const tgtMm = voxelToMm(landmarks.tgt, vol);

  // Determine target side (Right = x < midX, Left = x >= midX)
  const sideSign = tgtMm.x < midMm.x ? -1 : 1;
  // High frontal pre-coronal point (~30 mm lateral to midline, ~36 mm posterior to Nasion in straight AP -> ~11 cm curved scalp arc)
  const entrySeed = {
    x: midMm.x + sideSign * 30.0,
    y: nasMm.y + 36.0,
    z: tgtMm.z
  };
  return projectToOuterSurface(vol, entrySeed, { x: 0, y: -0.15, z: 0.988 });
}

/**
 * Auto-suggest shortest orthogonal scalp entry for superficial hematoma (EDH/SDH) or tumor biopsy.
 */
export function autoSuggestOrthogonalEntry(vol, landmarks) {
  if (!vol || !landmarks.tgt) return null;
  const tgtMm = voxelToMm(landmarks.tgt, vol);
  const centerMm = {
    x: (vol.nx * vol.dx) / 2,
    y: (vol.ny * vol.dy) / 2,
    z: (vol.nz * vol.dz) * 0.48
  };
  let vx = tgtMm.x - centerMm.x;
  let vy = tgtMm.y - centerMm.y;
  let vz = tgtMm.z - centerMm.z;
  const norm = Math.hypot(vx, vy, vz) || 1;
  vx /= norm;
  vy /= norm;
  vz /= norm;
  // Bias slightly superior so entry stays above skull base
  if (vz < 0.12) {
    vz = 0.22;
    const n2 = Math.hypot(vx, vy, vz);
    vx /= n2; vy /= n2; vz /= n2;
  }
  return projectToOuterSurface(vol, tgtMm, { x: vx, y: vy, z: vz });
}

/**
 * Compute full craniometric ruler navigation & trajectory angles.
 */
export function computeTrajectoryPlan(vol, landmarks, procedureType = 'evd') {
  if (!vol || !landmarks.tgt || !landmarks.ent) return null;

  const tgt = voxelToMm(landmarks.tgt, vol);
  const ent = voxelToMm(landmarks.ent, vol);
  const nas = landmarks.nas ? voxelToMm(landmarks.nas, vol) : null;
  const trg = landmarks.trg ? voxelToMm(landmarks.trg, vol) : null;
  const mid = landmarks.mid ? voxelToMm(landmarks.mid, vol) : { x: (vol.nx * vol.dx) / 2, y: (vol.ny * vol.dy) / 2, z: vol.nz * vol.dz * 0.85 };

  // Vector from Entry -> Target (direction of catheter/probe advancement)
  const dx = tgt.x - ent.x; // + = Left, - = Right
  const dy = tgt.y - ent.y; // + = Posterior, - = Anterior
  const dz = tgt.z - ent.z; // + = Superior, - = Inferior
  const depthMm = Math.hypot(dx, dy, dz);
  const depthCm = depthMm / 10;

  // Estimate bone thickness along the entry trajectory in calibrated CT (>300 HU)
  let boneSamples = 0;
  if (vol.isCalibratedHU && depthMm > 2) {
    const steps = Math.min(80, Math.round(depthMm * 2));
    for (let s = 0; s <= Math.min(steps, 45); s++) {
      const frac = (s * 0.5) / depthMm;
      if (frac > 1) break;
      const hu = sampleVolume(
        vol,
        (ent.x + dx * frac) / vol.dx,
        (ent.y + dy * frac) / vol.dy,
        (ent.z + dz * frac) / vol.dz
      );
      if (hu >= 300) boneSamples += 1;
    }
  }
  const skullThicknessMm = boneSamples > 0 ? Number((boneSamples * 0.5).toFixed(1)) : null;

  // Entry side relative to Midline (Right = x < mid.x, Left = x >= mid.x)
  const lateralMm = ent.x - mid.x;
  const entrySide = lateralMm < 0 ? 'Right' : 'Left';
  const lateralCm = Math.abs(lateralMm) / 10;

  // Curved scalp arc approximation from Nasion along sagittal midline to Entry's coronal plane:
  // On adult cranial vault (~95 mm sagittal radius), arc length ≈ chord * 1.18 when ascending frontal dome.
  let postNasionStraightCm = null;
  let postNasionArcCm = null;
  if (nas) {
    const apMm = ent.y - nas.y;
    const supMm = ent.z - nas.z;
    const chordMm = Math.hypot(Math.max(0, apMm), Math.max(0, supMm));
    postNasionStraightCm = apMm / 10;
    postNasionArcCm = (chordMm * 1.14) / 10;
  }

  // Height superior to Tragus / EAM Canthomeatal plane
  const supTragusCm = trg ? (ent.z - trg.z) / 10 : null;
  const antPostTragusCm = trg ? (trg.y - ent.y) / 10 : null; // + = anterior to tragus

  // Insertion angles relative to vertical inferior axis (0, 0, -1)
  // Coronal angle: medial (+) vs lateral (-) tilt on coronal view
  const downMag = Math.max(0.001, Math.abs(dz));
  const rawCoronalDeg = (Math.atan2(dx, downMag) * 180) / Math.PI;
  // Positive coronal angle = directed medially toward midline
  const medialSign = entrySide === 'Right' ? 1 : -1;
  const coronalDegSigned = rawCoronalDeg * medialSign;

  // Sagittal angle: posterior (+) vs anterior (-) tilt relative to vertical down
  const sagittalDegSigned = (Math.atan2(dy, downMag) * 180) / Math.PI;

  // Check midline crossing along trajectory
  const crossesMidline = (ent.x - mid.x) * (tgt.x - mid.x) < -4.0;

  // Clinical safety checks
  const warnings = [];
  if (procedureType === 'evd' && depthCm > 7.0) {
    warnings.push(`EVD depth ${depthCm.toFixed(1)} cm exceeds 7.0 cm safety limit — verify target at Foramen of Monro to avoid midbrain/brainstem injury.`);
  }
  if (procedureType === 'evd' && depthCm < 3.5) {
    warnings.push(`EVD depth ${depthCm.toFixed(1)} cm is unusually shallow (<3.5 cm) — confirm entry point is on outer scalp/skull.`);
  }
  if (crossesMidline) {
    warnings.push('Planned trajectory crosses the anatomical midline falx — re-verify ipsilateral target side.');
  }
  if (lateralCm < 1.8 && procedureType === 'evd') {
    warnings.push(`Entry is only ${lateralCm.toFixed(1)} cm from midline — keep >=2.5 cm lateral to protect Superior Sagittal Sinus.`);
  }

  return {
    entrySide,
    depthMm: Number(depthMm.toFixed(1)),
    depthCm: Number(depthCm.toFixed(2)),
    skullThicknessMm,
    lateralCm: Number(lateralCm.toFixed(1)),
    postNasionStraightCm: postNasionStraightCm !== null ? Number(postNasionStraightCm.toFixed(1)) : null,
    postNasionArcCm: postNasionArcCm !== null ? Number(postNasionArcCm.toFixed(1)) : null,
    supTragusCm: supTragusCm !== null ? Number(supTragusCm.toFixed(1)) : null,
    antPostTragusCm: antPostTragusCm !== null ? Number(antPostTragusCm.toFixed(1)) : null,
    coronalDeg: Number(coronalDegSigned.toFixed(1)),
    sagittalDeg: Number(sagittalDegSigned.toFixed(1)),
    coronalLabel: `${Math.abs(coronalDegSigned).toFixed(1)}° ${coronalDegSigned >= 0 ? 'Medial' : 'Lateral'}`,
    sagittalLabel: `${Math.abs(sagittalDegSigned).toFixed(1)}° ${sagittalDegSigned >= 0 ? 'Posterior' : 'Anterior'}`,
    crossesMidline,
    warnings,
    entryMm: ent,
    targetMm: tgt
  };
}
