/**
 * OpenCranioPlan — Main Offline Neurosurgical Workstation Controller
 * Drives 3-plane MPR DICOM/NIfTI/Photo rendering, ruler-guided craniometric trajectory
 * calculation, 3D HU hematoma region-growing, ABC/2, Midline Shift, Evans/FOHR,
 * Rotterdam/ICH/BTF/BOOTStraP triage, rotatable 3D STL burr-hole guide export, and B&W OR sheets.
 */

import {
  CT_WINDOWS,
  DEMO_PHANTOMS,
  generateDemoVolume,
  parseDicomFiles,
  parseNiftiFile,
  loadPhotoAs2DVolume
} from './imaging-loader.js';
import {
  computeTrajectoryPlan,
  autoSuggestKocherEntry,
  autoSuggestOrthogonalEntry,
  sampleVolume
} from './trajectory.js';
import {
  segmentHematoma3D,
  computeAbc2Volume,
  computeMidlineShiftMm,
  axialDistanceMm,
  computeHydrocephalusIndices
} from './volumetry.js';
import {
  buildBurrHoleGuideMesh,
  renderMeshPreview
} from './stl-generator.js';
import {
  computeRotterdamScore,
  computeIchScore,
  evaluateSurgicalThresholds,
  BOOTSTRAP_TIERS
} from './triage-scores.js';
import { VERIFIED_REFERENCES } from './references.js';
import {
  downloadGuideStl,
  exportCaseJson,
  renderPrintableOrSheet
} from './export.js';

const PROCEDURE_LABELS = {
  evd: "EVD / Ventriculostomy (Kocher's)",
  edh: 'Acute EDH / SDH Evacuation',
  ich: 'ICH Evacuation / Aspiration',
  shunt: 'VP Shunt Ventricular Catheter',
  biopsy: 'Stereotactic / Freehand Biopsy'
};

const LANDMARK_META = {
  nas: { label: 'NAS', name: 'Nasion', color: '#facc15' },
  trg: { label: 'TRG', name: 'Tragus / EAM', color: '#38bdf8' },
  mid: { label: 'MID', name: 'Midline', color: '#a855f7' },
  tgt: { label: 'TGT', name: 'Target', color: '#ef4444' },
  ent: { label: 'ENT', name: 'Entry', color: '#22c55e' }
};

const app = {
  activeTab: 'load',
  caseInfo: {
    caseId: `TRAUMA-${new Date().toISOString().slice(0, 10)}-01`,
    procedure: 'edh'
  },
  volume: null,
  sliceX: 64,
  sliceY: 64,
  sliceZ: 34,
  windowKey: 'blood',
  lmMode: 'tgt', // tgt | ent | nas | trg | mid | crosshair
  landmarks: { nas: null, trg: null, mid: null, tgt: null, ent: null },
  plan: null,

  // Volumetry & Hydrocephalus state
  volTool: 'hu_seed', // hu_seed | abc_a | abc_b | mls | evans_f | evans_o | evans_bp | photo_cal
  segMask: null,
  segStats: null,
  abcA: [],
  abcB: [],
  mlsPts: [], // [falxAnt, falxPost, septum]
  mlsResult: null,
  evansF: [],
  evansO: [],
  evansBP: [],
  photoCalPts: [],
  hydroMm: { frontalMm: 0, occipitalMm: 0, biparietalMm: 0 },

  // STL Preview state
  stlMesh: null,
  stlYaw: 0.68,
  stlPitch: 0.52,
  stlDragging: false,
  stlDragStart: { x: 0, y: 0 }
};

function showToast(msg) {
  const box = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ==================== VOLUME INITIALIZATION ==================== */
function setActiveVolume(vol, presetLandmarks = null) {
  app.volume = vol;
  app.sliceX = Math.floor(vol.nx / 2);
  app.sliceY = Math.floor(vol.ny / 2);
  app.sliceZ = vol.demoId && DEMO_PHANTOMS[vol.demoId]
    ? DEMO_PHANTOMS[vol.demoId].defaultSliceZ
    : Math.floor(vol.nz / 2);

  app.windowKey = vol.defaultWindow?.id || 'brain';
  document.getElementById('select-ct-window').value = app.windowKey;

  app.landmarks = presetLandmarks
    ? JSON.parse(JSON.stringify(presetLandmarks))
    : { nas: null, trg: null, mid: null, tgt: null, ent: null };

  // Reset volumetry measurements
  app.segMask = null;
  app.segStats = null;
  app.abcA = [];
  app.abcB = [];
  app.mlsPts = [];
  app.mlsResult = null;
  app.evansF = [];
  app.evansO = [];
  app.evansBP = [];
  app.photoCalPts = [];
  app.hydroMm = { frontalMm: 0, occipitalMm: 0, biparietalMm: 0 };

  // Update sliders
  const sx = document.getElementById('slider-x');
  const sy = document.getElementById('slider-y');
  const sz = document.getElementById('slider-z');
  const svz = document.getElementById('slider-vol-z');
  sx.max = Math.max(0, vol.nx - 1); sx.value = app.sliceX;
  sy.max = Math.max(0, vol.ny - 1); sy.value = app.sliceY;
  sz.max = Math.max(0, vol.nz - 1); sz.value = app.sliceZ;
  svz.max = Math.max(0, vol.nz - 1); svz.value = app.sliceZ;

  // Update banner
  document.getElementById('active-volume-title').textContent = vol.title;
  document.getElementById('active-volume-specs').textContent =
    `${vol.modality} • Matrix ${vol.nx}×${vol.ny}×${vol.nz} • Voxel ${vol.dx.toFixed(2)}×${vol.dy.toFixed(2)}×${vol.dz.toFixed(2)} mm • ${vol.isCalibratedHU ? 'Calibrated HU' : 'Uncalibrated Intensity'}`;
  document.getElementById('kpi-photo-scale').textContent = vol.source === 'photo'
    ? `${vol.dx.toFixed(2)} mm/px`
    : `${vol.dx.toFixed(2)} mm/px (DICOM)`;

  // Auto-run preset procedure & triage defaults for clinical demos
  if (vol.demoId === 'demo_edh') {
    app.caseInfo.procedure = 'edh';
    document.getElementById('select-procedure').value = 'edh';
    document.getElementById('triage-lesion').value = 'edh';
    document.getElementById('triage-gcs').value = '11';
    document.getElementById('triage-cisterns').value = '1';
    document.getElementById('triage-hydro').checked = false;
  } else if (vol.demoId === 'demo_hydro') {
    app.caseInfo.procedure = 'evd';
    document.getElementById('select-procedure').value = 'evd';
    document.getElementById('triage-lesion').value = 'hydrocephalus';
    document.getElementById('triage-gcs').value = '10';
    document.getElementById('triage-vol').value = '0';
    document.getElementById('triage-thick').value = '0';
    document.getElementById('triage-mls').value = '0';
    document.getElementById('triage-hydro').checked = true;
  } else if (vol.demoId === 'demo_ich') {
    app.caseInfo.procedure = 'ich';
    document.getElementById('select-procedure').value = 'ich';
    document.getElementById('triage-lesion').value = 'ich';
    document.getElementById('triage-gcs').value = '10';
    document.getElementById('triage-hydro').checked = false;
  }

  recomputeTrajectory();
  syncStlFromPlan(false);
  updateVolumetryReadouts();
  updateTriageScores();
  renderAllCanvases();
  renderDemoCards();
}

function getWindowParams() {
  if (!app.volume) return { width: 80, level: 40 };
  if (app.windowKey === 'auto' && app.volume.defaultWindow) {
    return app.volume.defaultWindow;
  }
  return CT_WINDOWS[app.windowKey] || app.volume.defaultWindow || CT_WINDOWS.brain;
}

function mapIntensityToGray(val, w, l) {
  const lo = l - w / 2;
  const hi = l + w / 2;
  if (val <= lo) return 0;
  if (val >= hi) return 255;
  return Math.round(((val - lo) / (hi - lo)) * 255);
}

/* ==================== 3-PLANE MPR & VOLUMETRY CANVAS RENDERERS ==================== */
function renderAxialCanvas(canvas, showVolOverlays = false) {
  if (!canvas || !app.volume) return;
  const vol = app.volume;
  const ctx = canvas.getContext('2d');
  const k = Math.max(0, Math.min(vol.nz - 1, app.sliceZ));
  const { width: winW, level: winL } = getWindowParams();

  // Render slice to offscreen ImageData at native voxel resolution
  const off = document.createElement('canvas');
  off.width = vol.nx;
  off.height = vol.ny;
  const octx = off.getContext('2d');
  const imgData = octx.createImageData(vol.nx, vol.ny);
  const px = imgData.data;
  const base = k * vol.nx * vol.ny;

  for (let p = 0; p < vol.nx * vol.ny; p++) {
    const g = mapIntensityToGray(vol.data[base + p], winW, winL);
    const hasMask = app.segMask && app.segMask[base + p] === 1;
    px[p * 4] = hasMask ? Math.min(255, Math.round(g * 0.45 + 165)) : g;
    px[p * 4 + 1] = hasMask ? Math.round(g * 0.35) : g;
    px[p * 4 + 2] = hasMask ? Math.round(g * 0.35) : g;
    px[p * 4 + 3] = 255;
  }
  octx.putImageData(imgData, 0, 0);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

  const sx = canvas.width / vol.nx;
  const sy = canvas.height / vol.ny;

  // Crosshairs on Trajectory view
  if (!showVolOverlays) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(app.sliceX * sx, 0); ctx.lineTo(app.sliceX * sx, canvas.height);
    ctx.moveTo(0, app.sliceY * sy); ctx.lineTo(canvas.width, app.sliceY * sy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Entry -> Target trajectory projection
    if (app.landmarks.ent && app.landmarks.tgt) {
      drawTrajectoryLine(ctx, app.landmarks.ent.i * sx, app.landmarks.ent.j * sy, app.landmarks.tgt.i * sx, app.landmarks.tgt.j * sy, app.plan?.depthCm);
    }

    // Draw Landmark Pins
    for (const [key, pt] of Object.entries(app.landmarks)) {
      if (!pt) continue;
      const meta = LANDMARK_META[key];
      const near = Math.abs(pt.k - k) <= 3;
      drawPin(ctx, pt.i * sx, pt.j * sy, meta.label, meta.color, near ? 1.0 : 0.42);
    }
  } else {
    // Volumetry & Hydrocephalus Overlays
    if (app.abcA.length === 2) {
      drawMeasureSegment(ctx, app.abcA[0].i * sx, app.abcA[0].j * sy, app.abcA[1].i * sx, app.abcA[1].j * sy, '#facc15', `A: ${(axialDistanceMm(app.abcA[0], app.abcA[1], vol.dx, vol.dy) / 10).toFixed(1)} cm`);
    }
    if (app.abcB.length === 2) {
      drawMeasureSegment(ctx, app.abcB[0].i * sx, app.abcB[0].j * sy, app.abcB[1].i * sx, app.abcB[1].j * sy, '#fb923c', `B: ${(axialDistanceMm(app.abcB[0], app.abcB[1], vol.dx, vol.dy) / 10).toFixed(1)} cm`);
    }
    if (app.mlsPts.length >= 2) {
      drawMeasureSegment(ctx, app.mlsPts[0].i * sx, app.mlsPts[0].j * sy, app.mlsPts[1].i * sx, app.mlsPts[1].j * sy, '#22c55e', 'Falx', true);
    }
    if (app.mlsPts.length === 3 && app.mlsResult) {
      const sp = app.mlsPts[2];
      drawPin(ctx, sp.i * sx, sp.j * sy, `MLS ${app.mlsResult.shiftMm}mm`, '#ef4444', 1.0);
    }
    if (app.evansF.length === 2) {
      drawMeasureSegment(ctx, app.evansF[0].i * sx, app.evansF[0].j * sy, app.evansF[1].i * sx, app.evansF[1].j * sy, '#38bdf8', `F: ${app.hydroMm.frontalMm}mm`);
    }
    if (app.evansO.length === 2) {
      drawMeasureSegment(ctx, app.evansO[0].i * sx, app.evansO[0].j * sy, app.evansO[1].i * sx, app.evansO[1].j * sy, '#a855f7', `O: ${app.hydroMm.occipitalMm}mm`);
    }
    if (app.evansBP.length === 2) {
      drawMeasureSegment(ctx, app.evansBP[0].i * sx, app.evansBP[0].j * sy, app.evansBP[1].i * sx, app.evansBP[1].j * sy, '#10b981', `BP: ${app.hydroMm.biparietalMm}mm`);
    }
    if (app.photoCalPts.length === 2) {
      drawMeasureSegment(ctx, app.photoCalPts[0].i * sx, app.photoCalPts[0].j * sy, app.photoCalPts[1].i * sx, app.photoCalPts[1].j * sy, '#fde047', 'Scale Bar');
    }
  }

  // Orientation letters (Radiological convention)
  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('R', 8, canvas.height / 2);
  ctx.fillText('L', canvas.width - 16, canvas.height / 2);
  ctx.fillText('A', canvas.width / 2 - 4, 15);
  ctx.fillText('P', canvas.width / 2 - 4, canvas.height - 8);
}

function renderCoronalCanvas(canvas) {
  if (!canvas || !app.volume) return;
  const vol = app.volume;
  const ctx = canvas.getContext('2d');
  const j = Math.max(0, Math.min(vol.ny - 1, app.sliceY));
  const { width: winW, level: winL } = getWindowParams();

  const off = document.createElement('canvas');
  off.width = vol.nx;
  off.height = vol.nz;
  const octx = off.getContext('2d');
  const imgData = octx.createImageData(vol.nx, vol.nz);
  const px = imgData.data;

  // Superior (k = nz-1) at top of Coronal canvas
  for (let k = 0; k < vol.nz; k++) {
    const rowY = vol.nz - 1 - k;
    for (let i = 0; i < vol.nx; i++) {
      const vIdx = k * vol.nx * vol.ny + j * vol.nx + i;
      const g = mapIntensityToGray(vol.data[vIdx], winW, winL);
      const hasMask = app.segMask && app.segMask[vIdx] === 1;
      const p = rowY * vol.nx + i;
      px[p * 4] = hasMask ? Math.min(255, Math.round(g * 0.45 + 165)) : g;
      px[p * 4 + 1] = hasMask ? Math.round(g * 0.35) : g;
      px[p * 4 + 2] = hasMask ? Math.round(g * 0.35) : g;
      px[p * 4 + 3] = 255;
    }
  }
  octx.putImageData(imgData, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

  const sx = canvas.width / vol.nx;
  const sz = canvas.height / Math.max(1, vol.nz);
  const zToY = (k) => (vol.nz - 1 - k) * sz;

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(app.sliceX * sx, 0); ctx.lineTo(app.sliceX * sx, canvas.height);
  ctx.moveTo(0, zToY(app.sliceZ)); ctx.lineTo(canvas.width, zToY(app.sliceZ));
  ctx.stroke();
  ctx.setLineDash([]);

  if (app.landmarks.ent && app.landmarks.tgt) {
    drawTrajectoryLine(ctx, app.landmarks.ent.i * sx, zToY(app.landmarks.ent.k), app.landmarks.tgt.i * sx, zToY(app.landmarks.tgt.k), app.plan?.depthCm);
  }
  for (const [key, pt] of Object.entries(app.landmarks)) {
    if (!pt) continue;
    const meta = LANDMARK_META[key];
    drawPin(ctx, pt.i * sx, zToY(pt.k), meta.label, meta.color, Math.abs(pt.j - j) <= 4 ? 1.0 : 0.45);
  }
}

function renderSagittalCanvas(canvas) {
  if (!canvas || !app.volume) return;
  const vol = app.volume;
  const ctx = canvas.getContext('2d');
  const i = Math.max(0, Math.min(vol.nx - 1, app.sliceX));
  const { width: winW, level: winL } = getWindowParams();

  const off = document.createElement('canvas');
  off.width = vol.ny;
  off.height = vol.nz;
  const octx = off.getContext('2d');
  const imgData = octx.createImageData(vol.ny, vol.nz);
  const px = imgData.data;

  for (let k = 0; k < vol.nz; k++) {
    const rowY = vol.nz - 1 - k;
    for (let j = 0; j < vol.ny; j++) {
      const vIdx = k * vol.nx * vol.ny + j * vol.nx + i;
      const g = mapIntensityToGray(vol.data[vIdx], winW, winL);
      const hasMask = app.segMask && app.segMask[vIdx] === 1;
      const p = rowY * vol.ny + j;
      px[p * 4] = hasMask ? Math.min(255, Math.round(g * 0.45 + 165)) : g;
      px[p * 4 + 1] = hasMask ? Math.round(g * 0.35) : g;
      px[p * 4 + 2] = hasMask ? Math.round(g * 0.35) : g;
      px[p * 4 + 3] = 255;
    }
  }
  octx.putImageData(imgData, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

  const sy = canvas.width / vol.ny;
  const sz = canvas.height / Math.max(1, vol.nz);
  const zToY = (k) => (vol.nz - 1 - k) * sz;

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(app.sliceY * sy, 0); ctx.lineTo(app.sliceY * sy, canvas.height);
  ctx.moveTo(0, zToY(app.sliceZ)); ctx.lineTo(canvas.width, zToY(app.sliceZ));
  ctx.stroke();
  ctx.setLineDash([]);

  if (app.landmarks.ent && app.landmarks.tgt) {
    drawTrajectoryLine(ctx, app.landmarks.ent.j * sy, zToY(app.landmarks.ent.k), app.landmarks.tgt.j * sy, zToY(app.landmarks.tgt.k), app.plan?.depthCm);
  }
  for (const [key, pt] of Object.entries(app.landmarks)) {
    if (!pt) continue;
    const meta = LANDMARK_META[key];
    drawPin(ctx, pt.j * sy, zToY(pt.k), meta.label, meta.color, Math.abs(pt.i - i) <= 4 ? 1.0 : 0.45);
  }
}

function drawTrajectoryLine(ctx, x1, y1, x2, y2, depthCm) {
  ctx.save();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // 1 cm tick marks along trajectory
  if (depthCm && depthCm >= 1) {
    const cmCount = Math.floor(depthCm);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 5;
    const ny = (dx / len) * 5;
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.5;
    for (let c = 1; c <= cmCount; c++) {
      const t = c / depthCm;
      const px = x1 + dx * t;
      const py = y1 + dy * t;
      ctx.beginPath();
      ctx.moveTo(px - nx, py - ny);
      ctx.lineTo(px + nx, py + ny);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPin(ctx, x, y, label, color, alpha = 1.0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.strokeStyle = '#090f19';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 10.5px system-ui, sans-serif';
  const tw = ctx.measureText(label).width;
  const bx = Math.min(ctx.canvas.width - tw - 10, x + 8);
  const by = Math.max(14, y - 6);
  ctx.fillStyle = 'rgba(9, 15, 25, 0.82)';
  ctx.fillRect(bx - 3, by - 10, tw + 6, 13);
  ctx.fillStyle = color;
  ctx.fillText(label, bx, by);
  ctx.restore();
}

function drawMeasureSegment(ctx, x1, y1, x2, y2, color, text, dashed = false) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  if (dashed) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [px, py] of [[x1, y1], [x2, y2]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - 6;
  ctx.font = 'bold 11px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(9, 15, 25, 0.85)';
  ctx.fillRect(mx - tw / 2 - 4, my - 11, tw + 8, 15);
  ctx.fillStyle = color;
  ctx.fillText(text, mx - tw / 2, my);
  ctx.restore();
}

function renderAllCanvases() {
  if (!app.volume) return;
  document.getElementById('lbl-axial-slice').textContent = `Z: ${app.sliceZ + 1} / ${app.volume.nz}`;
  document.getElementById('lbl-coronal-slice').textContent = `Y: ${app.sliceY + 1} / ${app.volume.ny}`;
  document.getElementById('lbl-sagittal-slice').textContent = `X: ${app.sliceX + 1} / ${app.volume.nx}`;
  document.getElementById('lbl-vol-slice').textContent = `Slice Z: ${app.sliceZ + 1} / ${app.volume.nz}`;

  renderAxialCanvas(document.getElementById('canvas-axial'), false);
  renderCoronalCanvas(document.getElementById('canvas-coronal'));
  renderSagittalCanvas(document.getElementById('canvas-sagittal'));
  renderAxialCanvas(document.getElementById('canvas-vol'), true);
}

/* ==================== TRAJECTORY COMPUTATION & UI ==================== */
function recomputeTrajectory() {
  app.plan = computeTrajectoryPlan(app.volume, app.landmarks, app.caseInfo.procedure);
  const p = app.plan;

  document.getElementById('plan-side-badge').textContent = p ? `${p.entrySide} Hemisphere Entry` : 'Place Entry & Target';
  document.getElementById('kpi-depth').textContent = p ? `${p.depthCm} cm` : '— cm';
  document.getElementById('kpi-skull').textContent = p?.skullThicknessMm ? `Est. skull bone: ~${p.skullThicknessMm} mm` : 'Skull thickness: —';
  document.getElementById('kpi-nasion').textContent = p?.postNasionArcCm !== null && p ? `${p.postNasionArcCm} cm` : '— cm';
  document.getElementById('kpi-nasion-ap').textContent = p?.postNasionStraightCm !== null && p ? `Straight AP: ${p.postNasionStraightCm} cm` : 'Place Nasion (NAS)';
  document.getElementById('kpi-lateral').textContent = p ? `${p.lateralCm} cm` : '— cm';
  document.getElementById('kpi-side-sub').textContent = p ? `${p.entrySide} of midline (keep ≥2.5 cm from SSS)` : 'Place Midline (MID)';
  document.getElementById('kpi-tragus').textContent = p?.supTragusCm !== null && p ? `${p.supTragusCm} cm` : '— cm';
  document.getElementById('kpi-tragus-ap').textContent = p?.antPostTragusCm !== null && p
    ? `${Math.abs(p.antPostTragusCm)} cm ${p.antPostTragusCm >= 0 ? 'ant' : 'post'} to EAM`
    : 'Place Tragus (TRG)';
  document.getElementById('kpi-coronal').textContent = p ? p.coronalLabel : '—';
  document.getElementById('kpi-sagittal').textContent = p ? p.sagittalLabel : '—';

  const warnBox = document.getElementById('trajectory-warnings');
  warnBox.innerHTML = p && p.warnings.length
    ? p.warnings.map((w) => `<div class="alert-box">⚠ ${escapeHtml(w)}</div>`).join('')
    : '';

  const chips = document.getElementById('landmark-chips');
  chips.innerHTML = Object.entries(LANDMARK_META).map(([k, meta]) => {
    const pt = app.landmarks[k];
    const txt = pt ? `${meta.label}: (${pt.i}, ${pt.j}, ${pt.k})` : `${meta.label}: unset`;
    return `<span class="lm-chip" style="border-color:${pt ? meta.color : 'var(--border)'};color:${pt ? meta.color : 'var(--muted)'}">${txt}</span>`;
  }).join('');
}

/* ==================== VOLUMETRY & HYDROCEPHALUS UI ==================== */
function updateVolumetryReadouts() {
  const huVol = app.segStats ? app.segStats.volumeMl : null;
  document.getElementById('badge-hu-vol').textContent = huVol !== null ? `${huVol} mL` : '— mL';
  document.getElementById('hu-seg-summary').textContent = app.segStats
    ? `${app.segStats.message} Max axial thickness ≈ ${app.segStats.maxThicknessMm} mm.`
    : 'Click inside acute clot on the CT canvas to segment in 3D across all slices.';

  const a = Number(document.getElementById('input-abc-a').value) || 0;
  const b = Number(document.getElementById('input-abc-b').value) || 0;
  const c = Number(document.getElementById('input-abc-c').value) || 0;
  const abcVol = a > 0 && b > 0 && c > 0 ? computeAbc2Volume(a, b, c) : null;
  document.getElementById('badge-abc2-vol').textContent = abcVol !== null ? `${abcVol} mL` : '— mL';

  const mlsBadge = document.getElementById('badge-mls');
  if (app.mlsResult) {
    document.getElementById('kpi-mls-val').textContent = `${app.mlsResult.shiftMm} mm`;
    document.getElementById('kpi-mls-dir').textContent = `${app.mlsResult.direction} shift${app.mlsResult.surgicalAlert ? ' — ⚠ ≥5 mm BTF threshold!' : ''}`;
    mlsBadge.textContent = `MLS: ${app.mlsResult.shiftMm} mm`;
    mlsBadge.className = `tag-pill ${app.mlsResult.surgicalAlert ? 'danger' : 'ok'}`;
  } else {
    document.getElementById('kpi-mls-val').textContent = '— mm';
    document.getElementById('kpi-mls-dir').textContent = 'Click ant falx → post falx → septum';
    mlsBadge.textContent = 'MLS: —';
    mlsBadge.className = 'tag-pill ok';
  }

  const hydro = computeHydrocephalusIndices(app.hydroMm);
  document.getElementById('kpi-evans-val').textContent = hydro.evansIndex !== null
    ? `${hydro.evansIndex}${hydro.evansFlag ? ' ⚠' : ''}`
    : '—';
  document.getElementById('kpi-evans-sub').textContent = hydro.evansFlag
    ? 'Ventriculomegaly (≥0.30)'
    : `F: ${app.hydroMm.frontalMm || '—'} / BP: ${app.hydroMm.biparietalMm || '—'} mm`;

  document.getElementById('kpi-fohr-val').textContent = hydro.fohr !== null
    ? `${hydro.fohr}${hydro.fohrFlag ? ' ⚠' : ''}`
    : '—';
  document.getElementById('kpi-fohr-sub').textContent = hydro.fohrFlag
    ? 'Hydrocephalus (>0.37)'
    : `O: ${app.hydroMm.occipitalMm || '—'} mm`;
}

function handleVolCanvasClick(pt) {
  const vol = app.volume;
  if (!vol) return;

  if (app.volTool === 'hu_seed') {
    const huMin = Number(document.getElementById('input-hu-min').value);
    const huMax = Number(document.getElementById('input-hu-max').value);
    const res = segmentHematoma3D(vol, { ...pt }, { huMin, huMax, maxRadiusMm: 70 });
    if (res && res.voxelCount > 0) {
      app.segMask = res.mask;
      app.segStats = res;
      document.getElementById('input-abc-c').value = (res.spanZMm / 10).toFixed(1);
      showToast(`Segmented ${res.volumeMl} mL clot (${res.meanHu} HU).`);
    } else if (res) {
      showToast(res.message);
    }
  } else if (app.volTool === 'abc_a') {
    if (app.abcA.length >= 2) app.abcA = [];
    app.abcA.push(pt);
    if (app.abcA.length === 2) {
      const cm = axialDistanceMm(app.abcA[0], app.abcA[1], vol.dx, vol.dy) / 10;
      document.getElementById('input-abc-a').value = cm.toFixed(1);
    }
  } else if (app.volTool === 'abc_b') {
    if (app.abcB.length >= 2) app.abcB = [];
    app.abcB.push(pt);
    if (app.abcB.length === 2) {
      const cm = axialDistanceMm(app.abcB[0], app.abcB[1], vol.dx, vol.dy) / 10;
      document.getElementById('input-abc-b').value = cm.toFixed(1);
    }
  } else if (app.volTool === 'mls') {
    if (app.mlsPts.length >= 3) app.mlsPts = [];
    app.mlsPts.push(pt);
    if (app.mlsPts.length === 3) {
      app.mlsResult = computeMidlineShiftMm(app.mlsPts[0], app.mlsPts[1], app.mlsPts[2], vol.dx, vol.dy);
      showToast(`Midline Shift: ${app.mlsResult.shiftMm} mm (${app.mlsResult.direction}).`);
    }
  } else if (app.volTool === 'evans_f') {
    if (app.evansF.length >= 2) app.evansF = [];
    app.evansF.push(pt);
    if (app.evansF.length === 2) {
      app.hydroMm.frontalMm = axialDistanceMm(app.evansF[0], app.evansF[1], vol.dx, vol.dy);
    }
  } else if (app.volTool === 'evans_o') {
    if (app.evansO.length >= 2) app.evansO = [];
    app.evansO.push(pt);
    if (app.evansO.length === 2) {
      app.hydroMm.occipitalMm = axialDistanceMm(app.evansO[0], app.evansO[1], vol.dx, vol.dy);
    }
  } else if (app.volTool === 'evans_bp') {
    if (app.evansBP.length >= 2) app.evansBP = [];
    app.evansBP.push(pt);
    if (app.evansBP.length === 2) {
      app.hydroMm.biparietalMm = axialDistanceMm(app.evansBP[0], app.evansBP[1], vol.dx, vol.dy);
    }
  } else if (app.volTool === 'photo_cal') {
    if (app.photoCalPts.length >= 2) app.photoCalPts = [];
    app.photoCalPts.push(pt);
    if (app.photoCalPts.length === 2) {
      const pxDist = Math.hypot(app.photoCalPts[1].i - app.photoCalPts[0].i, app.photoCalPts[1].j - app.photoCalPts[0].j);
      const knownMm = parseFloat(prompt('Enter true physical length of the marked scale bar in millimeters (e.g., 50 or 100):', '50'));
      if (Number.isFinite(knownMm) && knownMm > 0 && pxDist > 2) {
        const mmPerPx = knownMm / pxDist;
        app.volume.dx = mmPerPx;
        app.volume.dy = mmPerPx;
        document.getElementById('kpi-photo-scale').textContent = `${mmPerPx.toFixed(3)} mm/px`;
        showToast(`Photo calibrated: ${mmPerPx.toFixed(3)} mm/pixel.`);
      }
    }
  }

  updateVolumetryReadouts();
  renderAllCanvases();
}

/* ==================== TRIAGE & 3D STL GUIDE ==================== */
function getCurrentTriageState() {
  const lesionType = document.getElementById('triage-lesion').value;
  const gcs = Number(document.getElementById('triage-gcs').value) || 12;
  const volumeMl = Number(document.getElementById('triage-vol').value) || 0;
  const thicknessMm = Number(document.getElementById('triage-thick').value) || 0;
  const shiftMm = Number(document.getElementById('triage-mls').value) || 0;
  const cisterns = Number(document.getElementById('triage-cisterns').value) || 0;
  const tsahOrIvh = document.getElementById('triage-tsah').checked;
  const infratentorial = document.getElementById('triage-infra').checked;
  const ageGe80 = document.getElementById('triage-age80').checked;
  const hydrocephalus = document.getElementById('triage-hydro').checked;
  const bootstrapTier = document.getElementById('select-bootstrap-tier').value;

  const rotterdam = computeRotterdamScore({
    cisterns,
    mlsOver5: shiftMm > 5,
    edhPresent: lesionType === 'edh',
    tsahOrIvh
  });
  const ich = computeIchScore({
    gcs,
    volumeMl,
    ivh: tsahOrIvh,
    infratentorial,
    ageGe80
  });
  const surgicalEval = evaluateSurgicalThresholds({
    lesionType,
    volumeMl,
    thicknessMm,
    shiftMm,
    gcs,
    posteriorFossaDiameterCm: infratentorial ? thicknessMm / 10 : 0,
    hydrocephalus
  });

  return { lesionType, gcs, volumeMl, thicknessMm, shiftMm, cisterns, tsahOrIvh, infratentorial, ageGe80, hydrocephalus, bootstrapTier, rotterdam, ich, surgicalEval };
}

function updateTriageScores() {
  const t = getCurrentTriageState();
  document.getElementById('score-rotterdam').textContent = `${t.rotterdam.score} / 6`;
  document.getElementById('score-rotterdam-mort').textContent = `6-mo mortality: ${t.rotterdam.mortality6Mo} (${t.rotterdam.severity})`;
  document.getElementById('score-ich').textContent = `${t.ich.score} / 6`;
  document.getElementById('score-ich-mort').textContent = `30-day mortality: ${t.ich.mortality30Day} (${t.ich.severity})`;

  const btfBadge = document.getElementById('badge-btf-status');
  const btfBox = document.getElementById('btf-alert-box');
  if (t.surgicalEval.urgentSurgeryIndicated) {
    btfBadge.textContent = '⚠ URGENT SURGERY INDICATED';
    btfBadge.className = 'tag-pill danger';
    btfBox.classList.remove('hidden');
    btfBox.innerHTML = `<strong>BTF / Clinical Evacuation Criteria Met:</strong><br/>${t.surgicalEval.triggers.map((x) => `• ${escapeHtml(x)}`).join('<br/>')}`;
  } else {
    btfBadge.textContent = 'Monitor / Serial ICE';
    btfBadge.className = 'tag-pill ok';
    btfBox.classList.add('hidden');
  }

  const tier = BOOTSTRAP_TIERS[t.bootstrapTier] || BOOTSTRAP_TIERS.tier2_ct_no_icp;
  document.getElementById('bootstrap-actions-list').innerHTML = tier.actions
    .map((a) => `<li>${escapeHtml(a)}</li>`)
    .join('');
}

function rebuildStlPreview() {
  const coronalDeg = Number(document.getElementById('stl-coronal').value) || 0;
  const sagittalDeg = Number(document.getElementById('stl-sagittal').value) || 0;
  const boreDiameterMm = Number(document.getElementById('stl-bore').value) || 3.8;
  const [baseD, towerH] = document.getElementById('stl-size').value.split('x').map(Number);

  app.stlMesh = buildBurrHoleGuideMesh({
    coronalDeg,
    sagittalDeg,
    boreDiameterMm,
    baseDiameterMm: baseD || 36,
    towerHeightMm: towerH || 26
  });

  document.getElementById('stl-tri-badge').textContent = `${app.stlMesh.stats.triangleCount} triangles`;
  renderMeshPreview(document.getElementById('canvas-stl'), app.stlMesh.triangles, {
    yaw: app.stlYaw,
    pitch: app.stlPitch
  });
}

function syncStlFromPlan(notify = true) {
  if (app.plan) {
    document.getElementById('stl-coronal').value = Math.max(-38, Math.min(38, app.plan.coronalDeg)).toFixed(1);
    document.getElementById('stl-sagittal').value = Math.max(-38, Math.min(38, app.plan.sagittalDeg)).toFixed(1);
  }
  rebuildStlPreview();
  if (notify) showToast('Synced STL burr-hole guide angles from Tab 2 trajectory.');
}

/* ==================== TAB 5: OR SHEET & REFERENCES ==================== */
function renderOrSheetPreview() {
  renderAllCanvases();
  const snapshots = {
    axial: document.getElementById('canvas-axial').toDataURL('image/png'),
    coronal: document.getElementById('canvas-coronal').toDataURL('image/png'),
    sagittal: document.getElementById('canvas-sagittal').toDataURL('image/png')
  };
  const a = Number(document.getElementById('input-abc-a').value) || 0;
  const b = Number(document.getElementById('input-abc-b').value) || 0;
  const c = Number(document.getElementById('input-abc-c').value) || 0;

  const html = renderPrintableOrSheet({
    caseInfo: {
      ...app.caseInfo,
      procedureLabel: PROCEDURE_LABELS[app.caseInfo.procedure] || app.caseInfo.procedure
    },
    volumeMeta: app.volume,
    plan: app.plan,
    volumetry: {
      huVolumeMl: app.segStats ? app.segStats.volumeMl : null,
      huThicknessMm: app.segStats ? app.segStats.maxThicknessMm : null,
      abc2VolumeMl: a > 0 && b > 0 && c > 0 ? computeAbc2Volume(a, b, c) : null,
      mls: app.mlsResult,
      hydro: computeHydrocephalusIndices(app.hydroMm)
    },
    triage: getCurrentTriageState(),
    snapshots
  });
  document.getElementById('report-preview').innerHTML = html;
}

function renderReferences() {
  const container = document.getElementById('references-list');
  const grouped = {};
  for (const r of VERIFIED_REFERENCES) {
    if (!grouped[r.category]) grouped[r.category] = [];
    grouped[r.category].push(r);
  }
  container.innerHTML = Object.entries(grouped).map(([cat, list]) => `
    <div>
      <div class="ref-category-title">${escapeHtml(cat)}</div>
      ${list.map((r) => `
        <div class="ref-item">
          <div class="ref-citation">${escapeHtml(r.citation)}</div>
          <div class="ref-relevance">${escapeHtml(r.relevance)}</div>
          <div class="ref-links">
            <a class="ref-link-pill" href="https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(r.pmid)}/" target="_blank" rel="noopener noreferrer">PMID: ${escapeHtml(r.pmid)} ↗</a>
          </div>
        </div>`).join('')}
    </div>`).join('');
}

function renderDemoCards() {
  const container = document.getElementById('demo-cards');
  container.innerHTML = Object.values(DEMO_PHANTOMS).map((d) => `
    <button type="button" class="demo-card ${app.volume?.demoId === d.id ? 'active' : ''}" data-demo-id="${d.id}">
      <div class="demo-card-title">${escapeHtml(d.name)}</div>
      <div class="muted-sm">${escapeHtml(d.summary)}</div>
    </button>`).join('');

  container.querySelectorAll('.demo-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.demoId;
      const vol = generateDemoVolume(id);
      setActiveVolume(vol, vol.presetLandmarks);
      showToast(`Loaded ${DEMO_PHANTOMS[id].name}`);
    });
  });
}

/* ==================== NAVIGATION & EVENT WIRING ==================== */
function switchTab(tabId) {
  app.activeTab = tabId;
  document.querySelectorAll('.nav-tab').forEach((b) => {
    const active = b.dataset.tab === tabId;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });

  if (tabId === 'trajectory' || tabId === 'volumetry') {
    renderAllCanvases();
  } else if (tabId === 'triage') {
    updateTriageScores();
    rebuildStlPreview();
  } else if (tabId === 'report') {
    renderOrSheetPreview();
  }
}

function bindCanvasInteractions() {
  const axialEl = document.getElementById('canvas-axial');
  const coronalEl = document.getElementById('canvas-coronal');
  const sagittalEl = document.getElementById('canvas-sagittal');
  const volEl = document.getElementById('canvas-vol');

  const getRel = (el, e) => {
    const r = el.getBoundingClientRect();
    return {
      u: Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)),
      v: Math.max(0, Math.min(0.999, (e.clientY - r.top) / r.height))
    };
  };

  const applyTrajectoryClick = (pt) => {
    app.sliceX = pt.i;
    app.sliceY = pt.j;
    app.sliceZ = pt.k;
    document.getElementById('slider-x').value = app.sliceX;
    document.getElementById('slider-y').value = app.sliceY;
    document.getElementById('slider-z').value = app.sliceZ;
    document.getElementById('slider-vol-z').value = app.sliceZ;

    if (app.lmMode !== 'crosshair' && LANDMARK_META[app.lmMode]) {
      app.landmarks[app.lmMode] = { ...pt };
      recomputeTrajectory();
    }
    renderAllCanvases();
  };

  axialEl.addEventListener('click', (e) => {
    const { u, v } = getRel(axialEl, e);
    applyTrajectoryClick({ i: Math.floor(u * app.volume.nx), j: Math.floor(v * app.volume.ny), k: app.sliceZ });
  });

  axialEl.addEventListener('mousemove', (e) => {
    if (!app.volume) return;
    const { u, v } = getRel(axialEl, e);
    const hu = sampleVolume(app.volume, Math.floor(u * app.volume.nx), Math.floor(v * app.volume.ny), app.sliceZ);
    document.getElementById('lbl-cursor-hu').textContent = `${app.volume.isCalibratedHU ? 'HU' : 'Val'}: ${Math.round(hu)}`;
  });

  coronalEl.addEventListener('click', (e) => {
    const { u, v } = getRel(coronalEl, e);
    applyTrajectoryClick({ i: Math.floor(u * app.volume.nx), j: app.sliceY, k: Math.max(0, app.volume.nz - 1 - Math.floor(v * app.volume.nz)) });
  });

  sagittalEl.addEventListener('click', (e) => {
    const { u, v } = getRel(sagittalEl, e);
    applyTrajectoryClick({ i: app.sliceX, j: Math.floor(u * app.volume.ny), k: Math.max(0, app.volume.nz - 1 - Math.floor(v * app.volume.nz)) });
  });

  // Wheel scrolling on all MPR canvases
  const bindWheel = (el, axis) => {
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -1 : 1;
      if (axis === 'z') {
        app.sliceZ = Math.max(0, Math.min(app.volume.nz - 1, app.sliceZ + delta));
        document.getElementById('slider-z').value = app.sliceZ;
        document.getElementById('slider-vol-z').value = app.sliceZ;
      } else if (axis === 'y') {
        app.sliceY = Math.max(0, Math.min(app.volume.ny - 1, app.sliceY + delta));
        document.getElementById('slider-y').value = app.sliceY;
      } else {
        app.sliceX = Math.max(0, Math.min(app.volume.nx - 1, app.sliceX + delta));
        document.getElementById('slider-x').value = app.sliceX;
      }
      renderAllCanvases();
    }, { passive: false });
  };
  bindWheel(axialEl, 'z');
  bindWheel(coronalEl, 'y');
  bindWheel(sagittalEl, 'x');
  bindWheel(volEl, 'z');

  // Volumetry axial click
  volEl.addEventListener('click', (e) => {
    const { u, v } = getRel(volEl, e);
    handleVolCanvasClick({ i: Math.floor(u * app.volume.nx), j: Math.floor(v * app.volume.ny), k: app.sliceZ });
  });

  // STL 3D Preview drag rotation
  const stlCanvas = document.getElementById('canvas-stl');
  stlCanvas.addEventListener('pointerdown', (e) => {
    app.stlDragging = true;
    app.stlDragStart = { x: e.clientX, y: e.clientY };
    stlCanvas.setPointerCapture(e.pointerId);
  });
  stlCanvas.addEventListener('pointermove', (e) => {
    if (!app.stlDragging || !app.stlMesh) return;
    app.stlYaw += (e.clientX - app.stlDragStart.x) * 0.012;
    app.stlPitch = Math.max(-1.3, Math.min(1.3, app.stlPitch + (e.clientY - app.stlDragStart.y) * 0.012));
    app.stlDragStart = { x: e.clientX, y: e.clientY };
    renderMeshPreview(stlCanvas, app.stlMesh.triangles, { yaw: app.stlYaw, pitch: app.stlPitch });
  });
  stlCanvas.addEventListener('pointerup', () => { app.stlDragging = false; });
}

function bindEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('input-case-id').value = app.caseInfo.caseId;
  document.getElementById('input-case-id').addEventListener('input', (e) => { app.caseInfo.caseId = e.target.value; });
  document.getElementById('select-procedure').addEventListener('change', (e) => {
    app.caseInfo.procedure = e.target.value;
    recomputeTrajectory();
  });

  document.getElementById('btn-goto-trajectory').addEventListener('click', () => switchTab('trajectory'));
  document.getElementById('btn-goto-volumetry').addEventListener('click', () => switchTab('volumetry'));

  // Local file loaders (Zero-PHI)
  document.getElementById('input-dicom-folder').addEventListener('change', async (e) => {
    if (!e.target.files?.length) return;
    try {
      showToast('Parsing local DICOM stack (Zero-PHI)...');
      const vol = await parseDicomFiles(e.target.files);
      setActiveVolume(vol);
      showToast(`Loaded ${vol.nz} DICOM slices locally!`);
    } catch (err) {
      showToast(`DICOM error: ${err.message}`);
    }
    e.target.value = '';
  });

  document.getElementById('input-nifti-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Decompressing & loading NIfTI locally...');
      const vol = await parseNiftiFile(file);
      setActiveVolume(vol);
      showToast(`Loaded NIfTI ${vol.nx}×${vol.ny}×${vol.nz}.`);
    } catch (err) {
      showToast(`NIfTI error: ${err.message}`);
    }
    e.target.value = '';
  });

  document.getElementById('input-photo-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const vol = await loadPhotoAs2DVolume(file);
      setActiveVolume(vol);
      switchTab('volumetry');
      document.querySelector('[data-vol-tool="photo_cal"]').click();
      showToast('Photo loaded — click 2 ends of the film scale bar to calibrate mm/px!');
    } catch (err) {
      showToast(`Photo error: ${err.message}`);
    }
    e.target.value = '';
  });

  // Sliders
  document.getElementById('slider-x').addEventListener('input', (e) => { app.sliceX = Number(e.target.value); renderAllCanvases(); });
  document.getElementById('slider-y').addEventListener('input', (e) => { app.sliceY = Number(e.target.value); renderAllCanvases(); });
  document.getElementById('slider-z').addEventListener('input', (e) => {
    app.sliceZ = Number(e.target.value);
    document.getElementById('slider-vol-z').value = app.sliceZ;
    renderAllCanvases();
  });
  document.getElementById('slider-vol-z').addEventListener('input', (e) => {
    app.sliceZ = Number(e.target.value);
    document.getElementById('slider-z').value = app.sliceZ;
    renderAllCanvases();
  });

  // Landmark mode pills & Auto-Entry
  document.querySelectorAll('[data-lm-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.lmMode = btn.dataset.lmMode;
      document.querySelectorAll('[data-lm-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  document.getElementById('select-ct-window').addEventListener('change', (e) => {
    app.windowKey = e.target.value;
    renderAllCanvases();
  });

  document.getElementById('btn-auto-kocher').addEventListener('click', () => {
    const ent = autoSuggestKocherEntry(app.volume, app.landmarks);
    if (!ent) { showToast('Place Nasion (NAS) and Target (TGT) first.'); return; }
    app.landmarks.ent = ent;
    recomputeTrajectory();
    renderAllCanvases();
    showToast("Projected Kocher's Point onto outer skull surface.");
  });

  document.getElementById('btn-auto-ortho').addEventListener('click', () => {
    const ent = autoSuggestOrthogonalEntry(app.volume, app.landmarks);
    if (!ent) { showToast('Place Target (TGT) first.'); return; }
    app.landmarks.ent = ent;
    recomputeTrajectory();
    renderAllCanvases();
    showToast('Projected shortest orthogonal scalp entry above target.');
  });

  document.getElementById('btn-clear-landmarks').addEventListener('click', () => {
    app.landmarks = { nas: null, trg: null, mid: null, tgt: null, ent: null };
    recomputeTrajectory();
    renderAllCanvases();
  });

  document.getElementById('btn-send-to-stl').addEventListener('click', () => {
    syncStlFromPlan(false);
    switchTab('triage');
  });

  // Volumetry tools
  const toolHints = {
    hu_seed: 'Click inside the bright acute hematoma on the axial CT to run 3D 50–80 HU region growing.',
    abc_a: 'Click 2 opposite edges along the largest axial hematoma diameter (A).',
    abc_b: 'Click 2 opposite edges perpendicular to A for maximal width (B).',
    mls: 'Click 3 points in order: (1) Anterior falx → (2) Posterior falx → (3) Displaced septum pellucidum.',
    evans_f: 'Click outer borders of bilateral Frontal Horns at their maximal width (F).',
    evans_o: 'Click outer borders of bilateral Occipital Horns at their maximal width (O).',
    evans_bp: 'Click widest internal biparietal inner-table skull diameter (BP).',
    photo_cal: 'Click the 2 ends of the printed CT film scale bar (e.g., 50 mm or 100 mm) to calibrate.'
  };

  document.querySelectorAll('[data-vol-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.volTool = btn.dataset.volTool;
      document.querySelectorAll('[data-vol-tool]').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('vol-tool-instruction').textContent = toolHints[app.volTool] || '';
    });
  });

  document.getElementById('btn-clear-vol-overlays').addEventListener('click', () => {
    app.segMask = null;
    app.segStats = null;
    app.abcA = [];
    app.abcB = [];
    app.mlsPts = [];
    app.mlsResult = null;
    app.evansF = [];
    app.evansO = [];
    app.evansBP = [];
    app.hydroMm = { frontalMm: 0, occipitalMm: 0, biparietalMm: 0 };
    document.getElementById('input-abc-a').value = '0';
    document.getElementById('input-abc-b').value = '0';
    updateVolumetryReadouts();
    renderAllCanvases();
  });

  for (const id of ['input-abc-a', 'input-abc-b', 'input-abc-c']) {
    document.getElementById(id).addEventListener('input', updateVolumetryReadouts);
  }

  document.getElementById('btn-push-to-triage').addEventListener('click', () => {
    const a = Number(document.getElementById('input-abc-a').value) || 0;
    const b = Number(document.getElementById('input-abc-b').value) || 0;
    const c = Number(document.getElementById('input-abc-c').value) || 0;
    const abcVol = a > 0 && b > 0 && c > 0 ? computeAbc2Volume(a, b, c) : null;
    const bestVol = app.segStats ? app.segStats.volumeMl : abcVol;
    if (bestVol !== null) document.getElementById('triage-vol').value = bestVol;
    if (app.segStats?.maxThicknessMm) document.getElementById('triage-thick').value = app.segStats.maxThicknessMm;
    if (app.mlsResult) document.getElementById('triage-mls').value = app.mlsResult.shiftMm;
    const hydro = computeHydrocephalusIndices(app.hydroMm);
    if (hydro.evansFlag || hydro.fohrFlag) document.getElementById('triage-hydro').checked = true;
    updateTriageScores();
    switchTab('triage');
    showToast('Synced quantitative measurements to Trauma Triage.');
  });

  // Triage inputs
  for (const id of ['triage-lesion', 'triage-gcs', 'triage-vol', 'triage-thick', 'triage-mls', 'triage-cisterns', 'triage-tsah', 'triage-infra', 'triage-age80', 'triage-hydro', 'select-bootstrap-tier']) {
    document.getElementById(id).addEventListener('input', updateTriageScores);
    document.getElementById(id).addEventListener('change', updateTriageScores);
  }

  // STL inputs
  for (const id of ['stl-coronal', 'stl-sagittal', 'stl-bore', 'stl-size']) {
    document.getElementById(id).addEventListener('input', rebuildStlPreview);
    document.getElementById(id).addEventListener('change', rebuildStlPreview);
  }
  document.getElementById('btn-sync-stl-from-plan').addEventListener('click', () => syncStlFromPlan(true));
  document.getElementById('btn-download-stl').addEventListener('click', () => {
    if (!app.stlMesh) rebuildStlPreview();
    downloadGuideStl(app.caseInfo.caseId, app.stlMesh.triangles, app.stlMesh.stats);
    showToast('Downloaded watertight binary .STL burr-hole trajectory guide.');
  });

  // Tab 5 Report & Export
  window.addEventListener('beforeprint', renderOrSheetPreview);
  document.getElementById('btn-print-sheet').addEventListener('click', () => {
    renderOrSheetPreview();
    window.print();
  });
  document.getElementById('btn-export-stl-tab5').addEventListener('click', () => {
    if (!app.stlMesh) rebuildStlPreview();
    downloadGuideStl(app.caseInfo.caseId, app.stlMesh.triangles, app.stlMesh.stats);
  });
  document.getElementById('btn-export-json').addEventListener('click', () => {
    exportCaseJson({
      caseInfo: app.caseInfo,
      landmarks: app.landmarks,
      trajectoryPlan: app.plan,
      volumetry: { huStats: app.segStats ? { volumeMl: app.segStats.volumeMl, meanHu: app.segStats.meanHu, maxThicknessMm: app.segStats.maxThicknessMm } : null, mls: app.mlsResult, hydro: computeHydrocephalusIndices(app.hydroMm) },
      triage: getCurrentTriageState()
    });
  });
}

function initPwa() {
  const pill = document.getElementById('offline-pill');
  const updateOnline = () => {
    pill.textContent = navigator.onLine ? '● Offline-Ready / Zero-PHI' : '● Offline Mode Active';
  };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => reg.update().catch(() => {})).catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    const promptEvt = e;
    const btn = document.getElementById('btn-install-pwa');
    btn.classList.remove('hidden');
    btn.addEventListener('click', async () => {
      promptEvt.prompt();
      await promptEvt.userChoice;
      btn.classList.add('hidden');
    }, { once: true });
  });
}

/* ==================== BOOTSTRAP ==================== */
bindEvents();
bindCanvasInteractions();
renderReferences();
initPwa();
// Load Demo A (Right EDH + 11 mm MLS) by default so the 3-plane viewer is immediately live
const initialVol = generateDemoVolume('demo_edh');
setActiveVolume(initialVol, initialVol.presetLandmarks);
