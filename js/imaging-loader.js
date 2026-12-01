/**
 * Zero-Dependency Local Medical Imaging Loader & Synthetic 3D Clinical CT Phantoms
 *
 * Supports:
 *  1. Built-in 3D Calibrated Hounsfield Unit (HU) Clinical CT Phantoms (EDH, Hydrocephalus, ICH)
 *  2. Local Uncompressed DICOM Part-10 CT/MRI Stacks (zero PHI tags read!)
 *  3. Local NIfTI-1 Volumes (.nii and .nii.gz via native browser DecompressionStream)
 *  4. Smartphone / Lightbox CT Film Photos (.jpg/.png/.webp) with 2-point scale bar calibration
 *
 * Volume coordinate convention:
 *  - i in [0..nx-1]: Right -> Left  (Radiological view: Patient Right on screen Left)
 *  - j in [0..ny-1]: Anterior -> Posterior
 *  - k in [0..nz-1]: Inferior -> Superior
 *  - Physical mm: x = i * dx, y = j * dy, z = k * dz
 */

export const CT_WINDOWS = {
  brain: { id: 'brain', label: 'Brain (W:80 L:40)', width: 80, level: 40 },
  blood: { id: 'blood', label: 'Subdural / Blood (W:200 L:80)', width: 200, level: 80 },
  bone: { id: 'bone', label: 'Bone (W:2000 L:500)', width: 2000, level: 500 },
  auto: { id: 'auto', label: 'Auto / MRI', width: 255, level: 128 }
};

export const DEMO_PHANTOMS = {
  demo_edh: {
    id: 'demo_edh',
    name: 'Demo A: Acute Right EDH (~46 mL) + 11 mm Midline Shift',
    summary: 'Right temporoparietal biconvex acute epidural hematoma (+68 HU) compressing right lateral ventricle with leftward midline shift. Ideal for testing HU volumetry, MLS caliper, orthogonal craniotomy entry, and BTF triage.',
    suggestedWindow: 'blood',
    defaultSliceZ: 34,
    presetLandmarks: {
      nas: { i: 64, j: 12, k: 22 },
      trg: { i: 14, j: 66, k: 18 },
      mid: { i: 64, j: 64, k: 56 },
      tgt: { i: 26, j: 60, k: 34 },
      ent: { i: 16, j: 60, k: 36 }
    }
  },
  demo_hydro: {
    id: 'demo_hydro',
    name: 'Demo B: Acute Obstructive Hydrocephalus (EVD / Kocher Trajectory)',
    summary: 'Symmetrically dilated frontal & occipital horns (Evans Index ~0.41, FOHR ~0.46) with visible Foramen of Monro. Ideal for testing Kocher\'s point EVD ruler coordinates, depth, and 3D-printable STL burr-hole guide.',
    suggestedWindow: 'brain',
    defaultSliceZ: 35,
    presetLandmarks: {
      nas: { i: 64, j: 12, k: 22 },
      trg: { i: 14, j: 66, k: 18 },
      mid: { i: 64, j: 64, k: 56 },
      tgt: { i: 58, j: 57, k: 33 },
      ent: { i: 45, j: 36, k: 55 }
    }
  },
  demo_ich: {
    id: 'demo_ich',
    name: 'Demo C: Left Basal Ganglia ICH (~35 mL, +66 HU)',
    summary: 'Deep left putaminal intraparenchymal hemorrhage (+66 HU) with surrounding perihematomal edema (+22 HU). Ideal for comparing ABC/2 vs 50-80 HU 3D voxel volumetry and ICH Score.',
    suggestedWindow: 'brain',
    defaultSliceZ: 33,
    presetLandmarks: {
      nas: { i: 64, j: 12, k: 22 },
      trg: { i: 114, j: 66, k: 18 },
      mid: { i: 64, j: 64, k: 56 },
      tgt: { i: 83, j: 62, k: 33 },
      ent: { i: 112, j: 60, k: 36 }
    }
  }
};

/**
 * Generate a realistic 128 x 128 x 64 calibrated Hounsfield Unit CT phantom in ~35 ms.
 * Voxel spacing: 1.5 mm (X) x 1.5 mm (Y) x 2.5 mm (Z) => 192 mm x 192 mm x 160 mm FOV.
 */
export function generateDemoVolume(demoId = 'demo_edh') {
  const nx = 128;
  const ny = 128;
  const nz = 64;
  const dx = 1.5;
  const dy = 1.5;
  const dz = 2.5;
  const data = new Int16Array(nx * ny * nz);
  data.fill(-1000); // Air outside head

  const cx = 64;
  const cy = 65;
  const cz = 31;

  // Deterministic lightweight pseudo-noise for realistic CT grain
  const hashNoise = (i, j, k) => {
    const n = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453;
    return ((n - Math.floor(n)) - 0.5) * 6;
  };

  for (let k = 0; k < nz; k++) {
    const zNorm = (k - cz) / 28.0; // -1.1 .. +1.18
    for (let j = 0; j < ny; j++) {
      const yNorm = (j - cy) / 53.0;
      for (let i = 0; i < nx; i++) {
        const xNorm = (i - cx) / 45.0;
        const r2 = xNorm * xNorm + yNorm * yNorm + zNorm * zNorm;
        const idx = k * nx * ny + j * nx + i;

        if (r2 > 1.13) continue; // Air

        // Scalp soft tissue shell
        if (r2 > 1.0) {
          data[idx] = Math.round(28 + hashNoise(i, j, k));
          continue;
        }
        // Cranial vault bone (+950 HU)
        if (r2 > 0.86) {
          data[idx] = Math.round(960 + hashNoise(i, j, k) * 8);
          continue;
        }

        // Base intracranial parenchyma (gray/white differentiation)
        const cortexBand = r2 > 0.72 ? 38 : 30;
        let hu = cortexBand + hashNoise(i, j, k);

        // Basal cisterns / posterior fossa CSF near skull base (k = 16..24)
        if (k >= 16 && k <= 24) {
          const cisR = ((i - 64) / 10) ** 2 + ((j - 65) / 8) ** 2 + ((k - 20) / 4) ** 2;
          if (cisR < 1.0 && demoId !== 'demo_edh') {
            hu = 8 + hashNoise(i, j, k);
          }
        }

        // Midline falx (subtle hyperdensity +46 HU)
        const shiftPx = demoId === 'demo_edh'
          ? Math.max(0, 7.3 * Math.exp(-(((k - 34) / 14) ** 2) - (((j - 60) / 28) ** 2)))
          : (demoId === 'demo_ich' ? -3.0 * Math.exp(-(((k - 33) / 12) ** 2)) : 0);

        const midlineX = cx + shiftPx;
        if (Math.abs(i - midlineX) < 1.0 && k > 26 && r2 < 0.84) {
          hu = 46;
        }

        // Lateral ventricles (frontal & occipital horns) + Foramen of Monro
        const hydroScale = demoId === 'demo_hydro' ? 1.85 : 1.0;
        const ventHalfSep = (demoId === 'demo_hydro' ? 11.5 : 6.2);
        const rightVentCompress = demoId === 'demo_edh' ? 0.42 : 1.0;

        // Frontal horns (j = 40..62, k = 30..41)
        const fRxR = 4.6 * hydroScale * rightVentCompress;
        const fRxL = 4.6 * hydroScale;
        const fRy = 13.5 * (demoId === 'demo_hydro' ? 1.25 : 1.0);
        const fRz = 5.4 * (demoId === 'demo_hydro' ? 1.35 : 1.0);

        const rFrontal = ((i - (midlineX - ventHalfSep)) / fRxR) ** 2 + ((j - 51) / fRy) ** 2 + ((k - 35) / fRz) ** 2;
        const lFrontal = ((i - (midlineX + ventHalfSep)) / fRxL) ** 2 + ((j - 51) / fRy) ** 2 + ((k - 35) / fRz) ** 2;

        // Occipital horns (j = 72..94, k = 30..40)
        const oRx = 4.8 * hydroScale;
        const oRy = 12.5 * (demoId === 'demo_hydro' ? 1.2 : 1.0);
        const rOcc = ((i - (midlineX - ventHalfSep * 1.45)) / (oRx * rightVentCompress)) ** 2 + ((j - 82) / oRy) ** 2 + ((k - 35) / fRz) ** 2;
        const lOcc = ((i - (midlineX + ventHalfSep * 1.45)) / oRx) ** 2 + ((j - 82) / oRy) ** 2 + ((k - 35) / fRz) ** 2;

        // Third ventricle / Foramen of Monro
        const thirdV = ((i - midlineX) / (demoId === 'demo_hydro' ? 3.5 : 1.6)) ** 2 + ((j - 61) / 5.5) ** 2 + ((k - 31) / 4.2) ** 2;

        if (rFrontal < 1 || lFrontal < 1 || rOcc < 1 || lOcc < 1 || thirdV < 1) {
          hu = 6 + hashNoise(i, j, k) * 0.5;
        }

        // Pathology Injection
        if (demoId === 'demo_edh') {
          // Right temporoparietal biconvex lens-shaped acute EDH (+68 HU) bounded by inner skull table
          const edhR = ((i - 22) / 14.5) ** 2 + ((j - 60) / 22.0) ** 2 + ((k - 34) / 11.5) ** 2;
          if (edhR < 1.0 && r2 <= 0.86) {
            hu = 68 + hashNoise(i, j, k) * 1.2;
          }
        } else if (demoId === 'demo_ich') {
          // Deep Left Putaminal ICH (+66 HU) with perihematomal edema rim (+21 HU)
          const ichR = ((i - 83) / 12.5) ** 2 + ((j - 62) / 16.0) ** 2 + ((k - 33) / 8.8) ** 2;
          if (ichR < 1.0) {
            hu = 66 + hashNoise(i, j, k) * 1.4;
          } else if (ichR < 1.55) {
            hu = 21 + hashNoise(i, j, k);
          }
        }

        data[idx] = Math.round(hu);
      }
    }
  }

  // Add subtle bony landmark bumps (Nasion notch & bilateral EAM markers) for visual orientation
  const markPoint = (ci, cj, ck, val, rad = 2) => {
    for (let dk = -rad; dk <= rad; dk++) {
      for (let dj = -rad; dj <= rad; dj++) {
        for (let di = -rad; di <= rad; di++) {
          const ii = ci + di;
          const jj = cj + dj;
          const kk = ck + dk;
          if (ii >= 0 && ii < nx && jj >= 0 && jj < ny && kk >= 0 && kk < nz) {
            if (di * di + dj * dj + dk * dk <= rad * rad) {
              data[kk * nx * ny + jj * nx + ii] = val;
            }
          }
        }
      }
    }
  };
  markPoint(64, 13, 22, 1050, 2); // Nasion bone bridge
  markPoint(15, 66, 18, -800, 2); // Right EAM canal air
  markPoint(113, 66, 18, -800, 2); // Left EAM canal air

  const meta = DEMO_PHANTOMS[demoId] || DEMO_PHANTOMS.demo_edh;
  return {
    kind: 'volume',
    source: 'demo',
    demoId: meta.id,
    title: meta.name,
    modality: 'CT',
    isCalibratedHU: true,
    nx,
    ny,
    nz,
    dx,
    dy,
    dz,
    data,
    minVal: -1000,
    maxVal: 1200,
    defaultWindow: CT_WINDOWS[meta.suggestedWindow] || CT_WINDOWS.brain,
    presetLandmarks: meta.presetLandmarks
  };
}

/* ==================== NIfTI-1 (.nii / .nii.gz) PARSER ==================== */
export async function parseNiftiFile(file) {
  let buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Detect gzip magic bytes (0x1f, 0x8b) and decompress natively in browser
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser does not support DecompressionStream for .nii.gz; please extract .nii first.');
    }
    const ds = new DecompressionStream('gzip');
    const decompressedStream = new Response(buffer).body.pipeThrough(ds);
    buffer = await new Response(decompressedStream).arrayBuffer();
  }

  const dv = new DataView(buffer);
  const sizeofHdrLE = dv.getInt32(0, true);
  const littleEndian = sizeofHdrLE === 348;
  if (!littleEndian && dv.getInt32(0, false) !== 348) {
    throw new Error('Not a valid NIfTI-1 file (header size != 348 bytes).');
  }

  const nx = dv.getInt16(42, littleEndian);
  const ny = dv.getInt16(44, littleEndian);
  const nz = Math.max(1, dv.getInt16(46, littleEndian));
  const datatype = dv.getInt16(70, littleEndian);
  const dx = Math.abs(dv.getFloat32(80, littleEndian)) || 1.0;
  const dy = Math.abs(dv.getFloat32(84, littleEndian)) || 1.0;
  const dz = Math.abs(dv.getFloat32(88, littleEndian)) || 1.0;
  const voxOffset = Math.max(348, Math.round(dv.getFloat32(108, littleEndian)));
  let sclSlope = dv.getFloat32(112, littleEndian);
  const sclInter = dv.getFloat32(116, littleEndian);
  if (!sclSlope || !Number.isFinite(sclSlope)) sclSlope = 1.0;

  const totalVox = nx * ny * nz;
  const data = new Float32Array(totalVox);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let idx = 0; idx < totalVox; idx++) {
    let raw = 0;
    if (datatype === 2) {
      raw = dv.getUint8(voxOffset + idx);
    } else if (datatype === 4) {
      raw = dv.getInt16(voxOffset + idx * 2, littleEndian);
    } else if (datatype === 512) {
      raw = dv.getUint16(voxOffset + idx * 2, littleEndian);
    } else if (datatype === 16) {
      raw = dv.getFloat32(voxOffset + idx * 4, littleEndian);
    } else if (datatype === 64) {
      raw = dv.getFloat64(voxOffset + idx * 8, littleEndian);
    } else {
      throw new Error(`Unsupported NIfTI datatype code ${datatype}. Supported: uint8, int16, uint16, float32, float64.`);
    }
    const v = raw * sclSlope + sclInter;
    data[idx] = v;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  const looksLikeCT = minVal <= -500 && maxVal >= 400;
  return {
    kind: 'volume',
    source: 'nifti',
    title: `Local NIfTI: ${file.name}`,
    modality: looksLikeCT ? 'CT' : 'MRI',
    isCalibratedHU: looksLikeCT,
    nx,
    ny,
    nz,
    dx,
    dy,
    dz,
    data,
    minVal,
    maxVal,
    defaultWindow: looksLikeCT
      ? CT_WINDOWS.brain
      : { id: 'auto', label: 'Auto / MRI', width: Math.max(1, (maxVal - minVal) * 0.7), level: minVal + (maxVal - minVal) * 0.4 }
  };
}

/* ==================== ZERO-DEPENDENCY DICOM PART-10 PARSER ==================== */
const EXPLICIT_LONG_VRS = new Set(['OB', 'OD', 'OF', 'OL', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT']);
const KNOWN_VRS = new Set([
  'AE', 'AS', 'AT', 'CS', 'DA', 'DS', 'DT', 'FL', 'FD', 'IS', 'LO', 'LT',
  'OB', 'OD', 'OF', 'OL', 'OW', 'PN', 'SH', 'SL', 'SQ', 'SS', 'ST', 'TM',
  'UC', 'UI', 'UL', 'UN', 'UR', 'US', 'UT'
]);

function readAscii(bytes, start, len) {
  let s = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    const c = bytes[start + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function parseSingleDicomSlice(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let pos = 0;
  let explicitVR = true;

  if (bytes.length > 132 && readAscii(bytes, 128, 4) === 'DICM') {
    pos = 132;
  }

  const meta = {
    rows: 0,
    cols: 0,
    bitsAllocated: 16,
    pixelRep: 0,
    dx: 1.0,
    dy: 1.0,
    sliceThickness: 2.5,
    zPos: null,
    instanceNum: 0,
    rescaleSlope: 1.0,
    rescaleIntercept: 0.0,
    modality: 'CT',
    transferSyntax: '',
    pixelOffset: -1,
    pixelLength: 0
  };

  while (pos + 8 <= bytes.length) {
    const group = dv.getUint16(pos, true);
    const elem = dv.getUint16(pos + 2, true);
    pos += 4;

    if (group === 0xfffe) {
      // Sequence / item delimiter — skip length
      pos += 4;
      continue;
    }

    const isMetaGroup = group === 0x0002;
    const maybeVr = readAscii(bytes, pos, 2);
    const useExplicit = isMetaGroup || (explicitVR && KNOWN_VRS.has(maybeVr));

    let vr = '';
    let len = 0;

    if (useExplicit) {
      vr = maybeVr;
      if (EXPLICIT_LONG_VRS.has(vr)) {
        pos += 4;
        len = dv.getUint32(pos, true);
        pos += 4;
      } else {
        pos += 2;
        len = dv.getUint16(pos, true);
        pos += 2;
      }
    } else {
      len = dv.getUint32(pos, true);
      pos += 4;
    }

    if (group === 0x7fe0 && elem === 0x0010) {
      if (len === 0xffffffff) {
        throw new Error('Compressed DICOM pixel data detected (JPEG/JPEG2000/RLE). Please export uncompressed DICOM or NIfTI (.nii/.nii.gz), or use Photo Mode.');
      }
      meta.pixelOffset = pos;
      meta.pixelLength = len;
      break;
    }

    if (len === 0xffffffff) {
      // Undefined length sequence — advance conservatively until item delimiter
      continue;
    }

    // Explicitly IGNORE all PHI tags (group 0x0010) for zero-PHI compliance!
    if (group !== 0x0010) {
      const tagHex = `${group.toString(16).padStart(4, '0')},${elem.toString(16).padStart(4, '0')}`;
      if (tagHex === '0002,0010') {
        meta.transferSyntax = readAscii(bytes, pos, len);
        if (meta.transferSyntax === '1.2.840.10008.1.2') explicitVR = false;
        if (meta.transferSyntax === '1.2.840.10008.1.2.2') {
          throw new Error('Big-Endian DICOM transfer syntax is unsupported; please convert to Little-Endian or NIfTI.');
        }
      } else if (tagHex === '0008,0060') {
        meta.modality = readAscii(bytes, pos, len) || 'CT';
      } else if (tagHex === '0018,0050') {
        const v = parseFloat(readAscii(bytes, pos, len));
        if (Number.isFinite(v) && v > 0) meta.sliceThickness = v;
      } else if (tagHex === '0020,0013') {
        meta.instanceNum = parseInt(readAscii(bytes, pos, len), 10) || 0;
      } else if (tagHex === '0020,0032') {
        const parts = readAscii(bytes, pos, len).split('\\').map(Number);
        if (parts.length >= 3 && Number.isFinite(parts[2])) meta.zPos = parts[2];
      } else if (tagHex === '0028,0010') {
        meta.rows = dv.getUint16(pos, true);
      } else if (tagHex === '0028,0011') {
        meta.cols = dv.getUint16(pos, true);
      } else if (tagHex === '0028,0030') {
        const parts = readAscii(bytes, pos, len).split('\\').map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          meta.dy = parts[0];
          meta.dx = parts[1];
        }
      } else if (tagHex === '0028,0100') {
        meta.bitsAllocated = dv.getUint16(pos, true);
      } else if (tagHex === '0028,0103') {
        meta.pixelRep = dv.getUint16(pos, true);
      } else if (tagHex === '0028,1052') {
        const v = parseFloat(readAscii(bytes, pos, len));
        if (Number.isFinite(v)) meta.rescaleIntercept = v;
      } else if (tagHex === '0028,1053') {
        const v = parseFloat(readAscii(bytes, pos, len));
        if (Number.isFinite(v) && v !== 0) meta.rescaleSlope = v;
      }
    }

    pos += len;
  }

  if (!meta.rows || !meta.cols || meta.pixelOffset < 0) {
    return null;
  }

  const count = meta.rows * meta.cols;
  const pixels = new Float32Array(count);
  const offset = meta.pixelOffset;

  for (let i = 0; i < count; i++) {
    let raw = 0;
    if (meta.bitsAllocated === 8) {
      raw = bytes[offset + i];
    } else if (meta.pixelRep === 1) {
      raw = dv.getInt16(offset + i * 2, true);
    } else {
      raw = dv.getUint16(offset + i * 2, true);
    }
    pixels[i] = raw * meta.rescaleSlope + meta.rescaleIntercept;
  }

  return { meta, pixels };
}

export async function parseDicomFiles(fileList) {
  const slices = [];
  for (const file of Array.from(fileList)) {
    if (file.size < 256) continue;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseSingleDicomSlice(buf);
      if (parsed) slices.push(parsed);
    } catch (err) {
      if (String(err.message).includes('Compressed DICOM')) throw err;
    }
  }

  if (!slices.length) {
    throw new Error('No readable uncompressed DICOM slices found. Ensure you select the folder of .dcm files (or load .nii/.nii.gz or CT film photo).');
  }

  // Keep slices matching majority dimensions
  const refRows = slices[0].meta.rows;
  const refCols = slices[0].meta.cols;
  const filtered = slices.filter((s) => s.meta.rows === refRows && s.meta.cols === refCols);

  filtered.sort((a, b) => {
    if (a.meta.zPos !== null && b.meta.zPos !== null) return a.meta.zPos - b.meta.zPos;
    return a.meta.instanceNum - b.meta.instanceNum;
  });

  const nx = refCols;
  const ny = refRows;
  const nz = filtered.length;
  const dx = filtered[0].meta.dx;
  const dy = filtered[0].meta.dy;
  let dz = filtered[0].meta.sliceThickness;
  if (nz > 1 && filtered[0].meta.zPos !== null && filtered[1].meta.zPos !== null) {
    const spacing = Math.abs(filtered[1].meta.zPos - filtered[0].meta.zPos);
    if (spacing > 0.1 && spacing < 20) dz = spacing;
  }

  const data = new Float32Array(nx * ny * nz);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let k = 0; k < nz; k++) {
    const px = filtered[k].pixels;
    const base = k * nx * ny;
    for (let p = 0; p < px.length; p++) {
      const v = px[p];
      data[base + p] = v;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  const isCT = filtered[0].meta.modality === 'CT' || (minVal <= -500 && maxVal >= 400);
  return {
    kind: 'volume',
    source: 'dicom',
    title: `Local DICOM Stack (${nz} slices, ${nx}×${ny}) — Zero-PHI`,
    modality: filtered[0].meta.modality || (isCT ? 'CT' : 'MRI'),
    isCalibratedHU: isCT,
    nx,
    ny,
    nz,
    dx,
    dy,
    dz,
    data,
    minVal,
    maxVal,
    defaultWindow: isCT
      ? CT_WINDOWS.brain
      : { id: 'auto', label: 'Auto / MRI', width: Math.max(1, (maxVal - minVal) * 0.7), level: minVal + (maxVal - minVal) * 0.4 }
  };
}

/* ==================== SMARTPHONE / LIGHTBOX CT PHOTO LOADER ==================== */
export function loadPhotoAs2DVolume(file, mmPerPixel = 0.45) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const nx = Math.max(32, Math.round(img.width * scale));
      const ny = Math.max(32, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = nx;
      canvas.height = ny;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, nx, ny);
      const rgba = ctx.getImageData(0, 0, nx, ny).data;
      const data = new Float32Array(nx * ny);
      for (let i = 0; i < nx * ny; i++) {
        data[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
      }
      URL.revokeObjectURL(url);
      resolve({
        kind: 'photo',
        source: 'photo',
        title: `CT/MRI Film Photo (${file.name}) — Calibrate Scale Bar`,
        modality: 'PHOTO',
        isCalibratedHU: false,
        nx,
        ny,
        nz: 1,
        dx: mmPerPixel,
        dy: mmPerPixel,
        dz: 5.0,
        data,
        minVal: 0,
        maxVal: 255,
        defaultWindow: { id: 'auto', label: 'Photo Contrast', width: 255, level: 128 }
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}
