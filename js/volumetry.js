/**
 * Neurotrauma Volumetry & Hydrocephalus Quantitative Geometry Engine
 *
 * Implements:
 *  1. 3D Semi-Automated Acute Blood Threshold Segmentation (50-80 HU connected BFS flood-fill)
 *  2. Calibrated ABC/2 Ellipsoid Volumetry (Kothari et al., Stroke 1996, PMID 8711791)
 *  3. Midline Shift (MLS) perpendicular distance from falx to septum pellucidum (mm)
 *  4. Hydrocephalus Linear Indices: Evans' Index (>=0.30) & FOHR (>0.37, O'Hayon et al. 1998)
 */

/**
 * 3D 6-connected region growing inside [huMin, huMax] bounded by maxRadiusMm from seed.
 * Stops automatically at skull bone (>300 HU) and parenchyma (<45 HU).
 */
export function segmentHematoma3D(vol, seed, { huMin = 48, huMax = 92, maxRadiusMm = 68 } = {}) {
  if (!vol || !seed) return null;
  const { nx, ny, nz, dx, dy, dz, data } = vol;
  const si = Math.max(0, Math.min(nx - 1, Math.round(seed.i)));
  const sj = Math.max(0, Math.min(ny - 1, Math.round(seed.j)));
  const sk = Math.max(0, Math.min(nz - 1, Math.round(seed.k)));

  const seedIdx = sk * nx * ny + sj * nx + si;
  const seedVal = data[seedIdx];
  const mask = new Uint8Array(nx * ny * nz);

  // If seed is slightly outside strict range, allow adaptive tolerance around clicked intensity for MRI/Photo
  let lo = huMin;
  let hi = huMax;
  if (!vol.isCalibratedHU) {
    lo = seedVal - 22;
    hi = seedVal + 22;
  } else if (seedVal < lo || seedVal > hi) {
    // Check 3x3 neighborhood for a valid blood voxel before bailing
    let found = false;
    for (let dj = -2; dj <= 2 && !found; dj++) {
      for (let di = -2; di <= 2 && !found; di++) {
        const ni = si + di;
        const nj = sj + dj;
        if (ni >= 0 && ni < nx && nj >= 0 && nj < ny) {
          const v = data[sk * nx * ny + nj * nx + ni];
          if (v >= lo && v <= hi) {
            seed.i = ni;
            seed.j = nj;
            found = true;
          }
        }
      }
    }
    if (!found) {
      return {
        mask,
        voxelCount: 0,
        volumeMl: 0,
        maxThicknessMm: 0,
        seedHu: Math.round(seedVal),
        message: `Clicked voxel is ${Math.round(seedVal)} HU (outside ${lo}–${hi} HU blood window). Click inside the bright acute hematoma.`
      };
    }
  }

  const startI = Math.round(seed.i);
  const startJ = Math.round(seed.j);
  const startK = sk;
  const startIdx = startK * nx * ny + startJ * nx + startI;

  const queue = new Int32Array(nx * ny * nz);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;
  mask[startIdx] = 1;

  let minI = startI, maxI = startI;
  let minJ = startJ, maxJ = startJ;
  let minK = startK, maxK = startK;
  let voxelCount = 0;
  let huSum = 0;
  const maxR2 = maxRadiusMm * maxRadiusMm;
  const sliceStride = nx * ny;

  while (head < tail) {
    const idx = queue[head++];
    voxelCount++;
    huSum += data[idx];

    const k = Math.floor(idx / sliceStride);
    const rem = idx - k * sliceStride;
    const j = Math.floor(rem / nx);
    const i = rem - j * nx;

    if (i < minI) minI = i;
    if (i > maxI) maxI = i;
    if (j < minJ) minJ = j;
    if (j > maxJ) maxJ = j;
    if (k < minK) minK = k;
    if (k > maxK) maxK = k;

    const neighbors = [
      [i - 1, j, k],
      [i + 1, j, k],
      [i, j - 1, k],
      [i, j + 1, k],
      [i, j, k - 1],
      [i, j, k + 1]
    ];

    for (const [ni, nj, nk] of neighbors) {
      if (ni < 0 || ni >= nx || nj < 0 || nj >= ny || nk < 0 || nk >= nz) continue;
      const nIdx = nk * sliceStride + nj * nx + ni;
      if (mask[nIdx]) continue;

      const ddx = (ni - startI) * dx;
      const ddy = (nj - startJ) * dy;
      const ddz = (nk - startK) * dz;
      if (ddx * ddx + ddy * ddy + ddz * ddz > maxR2) continue;

      const val = data[nIdx];
      if (val >= lo && val <= hi) {
        mask[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  const voxelVolMl = (dx * dy * dz) / 1000.0;
  const volumeMl = voxelCount * voxelVolMl;
  const spanXMm = (maxI - minI + 1) * dx;
  const spanYMm = (maxJ - minJ + 1) * dy;
  const spanZMm = (maxK - minK + 1) * dz;
  const maxThicknessMm = Math.min(spanXMm, spanYMm);

  return {
    mask,
    voxelCount,
    volumeMl: Number(volumeMl.toFixed(1)),
    meanHu: voxelCount ? Math.round(huSum / voxelCount) : 0,
    seedHu: Math.round(seedVal),
    spanXMm: Number(spanXMm.toFixed(1)),
    spanYMm: Number(spanYMm.toFixed(1)),
    spanZMm: Number(spanZMm.toFixed(1)),
    maxThicknessMm: Number(maxThicknessMm.toFixed(1)),
    bbox: { minI, maxI, minJ, maxJ, minK, maxK },
    message: `Segmented ${voxelCount.toLocaleString()} voxels (${volumeMl.toFixed(1)} mL, mean ${voxelCount ? Math.round(huSum / voxelCount) : 0} HU).`
  };
}

/**
 * Calibrated ABC/2 Hematoma Volume (mL = cm^3)
 */
export function computeAbc2Volume(aCm, bCm, cCm) {
  const a = Math.max(0, Number(aCm) || 0);
  const b = Math.max(0, Number(bCm) || 0);
  const c = Math.max(0, Number(cCm) || 0);
  return Number(((a * b * c) / 2).toFixed(1));
}

/**
 * Compute perpendicular distance (mm) from septum pellucidum point to the
 * anterior-posterior falx midline segment on an axial slice.
 */
export function computeMidlineShiftMm(falxAnt, falxPost, septum, dx, dy) {
  if (!falxAnt || !falxPost || !septum) return null;
  const x1 = falxAnt.i * dx;
  const y1 = falxAnt.j * dy;
  const x2 = falxPost.i * dx;
  const y2 = falxPost.j * dy;
  const x0 = septum.i * dx;
  const y0 = septum.j * dy;

  const num = (x2 - x1) * (y1 - y0) - (x1 - x0) * (y2 - y1);
  const den = Math.hypot(x2 - x1, y2 - y1) || 1;
  const signedMm = num / den;
  const absMm = Math.abs(signedMm);

  // Direction in radiological convention (+i = Patient Left)
  const midXAtSeptum = x1 + ((x2 - x1) * (y0 - y1)) / ((y2 - y1) || 1);
  const direction = x0 > midXAtSeptum ? 'Leftward' : (x0 < midXAtSeptum ? 'Rightward' : 'Centered');

  return {
    shiftMm: Number(absMm.toFixed(1)),
    direction,
    surgicalAlert: absMm >= 5.0
  };
}

/**
 * Distance between two axial points in millimeters.
 */
export function axialDistanceMm(p1, p2, dx, dy) {
  if (!p1 || !p2) return 0;
  return Number(Math.hypot((p2.i - p1.i) * dx, (p2.j - p1.j) * dy).toFixed(1));
}

/**
 * Compute Evans' Index and FOHR (Frontal-Occipital Horn Ratio).
 */
export function computeHydrocephalusIndices({ frontalMm = 0, occipitalMm = 0, biparietalMm = 0 }) {
  const f = Number(frontalMm) || 0;
  const o = Number(occipitalMm) || 0;
  const bp = Number(biparietalMm) || 0;
  if (bp <= 0) {
    return { evansIndex: null, fohr: null, evansFlag: false, fohrFlag: false };
  }
  const evansIndex = f > 0 ? Number((f / bp).toFixed(3)) : null;
  const fohr = f > 0 && o > 0 ? Number(((f + o) / (2 * bp)).toFixed(3)) : null;
  return {
    evansIndex,
    fohr,
    evansFlag: evansIndex !== null && evansIndex >= 0.30,
    fohrFlag: fohr !== null && fohr > 0.37
  };
}
