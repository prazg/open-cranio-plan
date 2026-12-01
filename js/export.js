/**
 * Zero-Server Client-Side Export Utilities for OpenCranioPlan
 *  - Binary .STL 3D-printable burr-hole trajectory guide download
 *  - Full reproducible case JSON export
 *  - 1-Page Printable B&W Hospital Chart OR Craniometric & Trauma Triage Report
 */

import { serializeBinaryStl } from './stl-generator.js';
import { BOOTSTRAP_TIERS } from './triage-scores.js';

function triggerDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function safeSlug(str) {
  return (String(str || 'case').trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || 'case').slice(0, 48);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadGuideStl(caseId, triangles, stats) {
  const header = `OpenCranioPlan Guide C:${stats.coronalDeg}deg S:${stats.sagittalDeg}deg Bore:${stats.boreDiameterMm}mm`;
  const buf = serializeBinaryStl(triangles, header);
  const blob = new Blob([buf], { type: 'application/octet-stream' });
  triggerDownload(`OpenCranioPlan_Guide_${safeSlug(caseId)}.stl`, blob);
}

export function exportCaseJson(payload) {
  const blob = new Blob([JSON.stringify({ schema: 'OpenCranioPlan/1.0', exportedAt: new Date().toISOString(), ...payload }, null, 2)], {
    type: 'application/json'
  });
  triggerDownload(`OpenCranioPlan_${safeSlug(payload.caseInfo?.caseId)}.json`, blob);
}

export function renderPrintableOrSheet({ caseInfo, volumeMeta, plan, volumetry, triage, snapshots }) {
  const tier = BOOTSTRAP_TIERS[triage.bootstrapTier] || BOOTSTRAP_TIERS.tier2_ct_no_icp;

  const snapHtml = snapshots && (snapshots.axial || snapshots.coronal || snapshots.sagittal)
    ? `<div class="print-snap-grid">
         ${snapshots.axial ? `<div><img src="${snapshots.axial}" alt="Axial trajectory view"/><div class="snap-cap">Axial Plane</div></div>` : ''}
         ${snapshots.coronal ? `<div><img src="${snapshots.coronal}" alt="Coronal trajectory view"/><div class="snap-cap">Coronal Plane</div></div>` : ''}
         ${snapshots.sagittal ? `<div><img src="${snapshots.sagittal}" alt="Sagittal trajectory view"/><div class="snap-cap">Sagittal Plane</div></div>` : ''}
       </div>`
    : '';

  const planHtml = plan
    ? `<table class="report-table">
         <thead>
           <tr>
             <th>Entry Hemisphere</th>
             <th>Posterior to Nasion (Arc)</th>
             <th>Lateral from Midline</th>
             <th>Superior to Tragus/OM</th>
             <th>Insertion Depth</th>
             <th>Coronal / Sagittal Tilt</th>
           </tr>
         </thead>
         <tbody>
           <tr>
             <td><strong>${escapeHtml(plan.entrySide)}</strong></td>
             <td><strong>${plan.postNasionArcCm !== null ? `${plan.postNasionArcCm} cm` : '—'}</strong></td>
             <td><strong>${plan.lateralCm} cm</strong></td>
             <td><strong>${plan.supTragusCm !== null ? `${plan.supTragusCm} cm` : '—'}</strong></td>
             <td><strong>${plan.depthCm} cm</strong>${plan.skullThicknessMm ? ` (Skull ~${plan.skullThicknessMm} mm)` : ''}</td>
             <td><strong>${escapeHtml(plan.coronalLabel)}</strong> / <strong>${escapeHtml(plan.sagittalLabel)}</strong></td>
           </tr>
         </tbody>
       </table>
       ${plan.warnings.length ? `<div class="report-alert"><strong>Safety Warnings:</strong> ${plan.warnings.map(escapeHtml).join(' • ')}</div>` : ''}`
    : '<p class="empty-cell">No Entry → Target cranial trajectory finalized yet.</p>';

  const btfHtml = triage.surgicalEval?.urgentSurgeryIndicated
    ? `<div class="report-alert"><strong>BTF Urgent Surgical Thresholds Triggered:</strong> ${triage.surgicalEval.triggers.map(escapeHtml).join(' • ')}</div>`
    : '<p class="report-sub">No automatic BTF evacuation thresholds triggered by current inputs — correlate clinically.</p>';

  return `
    <div class="print-report">
      <div class="report-header">
        <div>
          <h2>OpenCranioPlan — Craniometric Trajectory &amp; Neurotrauma Sheet</h2>
          <p class="report-sub">100% Local / Zero-PHI Browser Calculation — Generated ${new Date().toLocaleString()}</p>
        </div>
        <div class="report-case-badge">
          <div><span>Case ID:</span> <strong>${escapeHtml(caseInfo.caseId || 'UNASSIGNED')}</strong></div>
          <div><span>Procedure:</span> <strong>${escapeHtml(caseInfo.procedureLabel)}</strong></div>
        </div>
      </div>

      <div class="report-meta-grid">
        <div><strong>Imaging Source:</strong> ${escapeHtml(volumeMeta.title)}</div>
        <div><strong>Voxel Calibration:</strong> ${volumeMeta.dx.toFixed(2)} × ${volumeMeta.dy.toFixed(2)} × ${volumeMeta.dz.toFixed(2)} mm</div>
        <div><strong>Lesion / GCS:</strong> ${escapeHtml(triage.lesionType.toUpperCase())} / GCS ${triage.gcs}</div>
      </div>

      ${snapHtml}

      <h3>1. Ruler-Guided Scalp Entry &amp; Trajectory Coordinates</h3>
      ${planHtml}

      <h3>2. Quantitative Neurotrauma &amp; Hydrocephalus Measurements</h3>
      <table class="report-table">
        <thead>
          <tr>
            <th>3D HU Hematoma Vol</th>
            <th>ABC/2 Volume</th>
            <th>Midline Shift (MLS)</th>
            <th>Evans' Index / FOHR</th>
            <th>Rotterdam CT Score</th>
            <th>ICH Score</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${volumetry.huVolumeMl !== null ? `${volumetry.huVolumeMl} mL` : '—'}</strong>${volumetry.huThicknessMm ? ` (${volumetry.huThicknessMm} mm thick)` : ''}</td>
            <td><strong>${volumetry.abc2VolumeMl !== null ? `${volumetry.abc2VolumeMl} mL` : '—'}</strong></td>
            <td><strong>${volumetry.mls ? `${volumetry.mls.shiftMm} mm (${escapeHtml(volumetry.mls.direction)})` : '—'}</strong>${volumetry.mls?.surgicalAlert ? ' [>=5mm]' : ''}</td>
            <td><strong>${volumetry.hydro.evansIndex ?? '—'}</strong> / <strong>${volumetry.hydro.fohr ?? '—'}</strong>${volumetry.hydro.evansFlag || volumetry.hydro.fohrFlag ? ' [HYDRO]' : ''}</td>
            <td><strong>${triage.rotterdam.score} / 6</strong> (6m mort: ${escapeHtml(triage.rotterdam.mortality6Mo)})</td>
            <td><strong>${triage.ich.score} / 6</strong> (30d mort: ${escapeHtml(triage.ich.mortality30Day)})</td>
          </tr>
        </tbody>
      </table>

      <h3>3. Resource-Stratified Triage (${escapeHtml(tier.name)})</h3>
      ${btfHtml}
      <ul class="report-list">
        ${tier.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
      </ul>

      <p class="report-footer-note">
        <strong>Clinical &amp; Regulatory Disclaimer:</strong> OpenCranioPlan is an open-access educational, research, and craniometric calculation aid (MIT License). It is not an FDA/CE-cleared medical navigation device. Independently verify all trajectories, volumes, and bone landmarks clinically. References: Dewan et al. (PMID 29701548, 29701556), Huyette et al. (PMID 18173315), O'Hayon et al. (PMID 9917541), Kothari et al. (PMID 8711791), Maas et al. (PMID 16331165), Hemphill et al. (PMID 11283388), Bullock et al. (PMID 16710967), Carney et al. (PMID 27654000), Chesnut et al. (PMID 23234472), Rubiano et al. BOOTStraP (PMID 32140001).
      </p>
    </div>
  `;
}
