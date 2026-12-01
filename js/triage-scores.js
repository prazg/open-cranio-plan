/**
 * Evidence-Based Neurotrauma & Hemorrhage Triage Engine
 *  - Rotterdam CT Score (Maas et al., Neurosurgery 2005, PMID 16331165)
 *  - Marshall CT Classification (I-VI)
 *  - ICH Score (Hemphill et al., Stroke 2001, PMID 11283388)
 *  - Brain Trauma Foundation (BTF) Surgical Evacuation Criteria (Bullock 2006 / Carney 2017)
 *  - BOOTStraP LMIC Resource-Stratified Neurotrauma Protocol (Rubiano 2020, PMID 32140001)
 *    & BEST-TRIP Imaging-Clinical Examination (ICE) Pathway (Chesnut 2012, PMID 23234472)
 */

const ROTTERDAM_MORTALITY = {
  1: '0%',
  2: '7%',
  3: '16%',
  4: '26%',
  5: '53%',
  6: '61%'
};

const ICH_MORTALITY = {
  0: '0%',
  1: '13%',
  2: '26%',
  3: '72%',
  4: '97%',
  5: '100%',
  6: '100%'
};

export function computeRotterdamScore({ cisterns = 0, mlsOver5 = false, edhPresent = false, tsahOrIvh = false }) {
  // Rotterdam adds +1 base point, +1 if EDH is ABSENT (EDH is relatively favorable compared to intradural mass)
  const score = 1
    + Number(cisterns) // 0 normal, 1 compressed, 2 absent
    + (mlsOver5 ? 1 : 0)
    + (edhPresent ? 0 : 1)
    + (tsahOrIvh ? 1 : 0);

  return {
    score,
    mortality6Mo: ROTTERDAM_MORTALITY[score] || '61%',
    severity: score >= 5 ? 'Critical' : (score >= 4 ? 'High Risk' : (score === 3 ? 'Moderate' : 'Low'))
  };
}

export function computeIchScore({ gcs = 13, volumeMl = 0, ivh = false, infratentorial = false, ageGe80 = false }) {
  let gcsPts = 0;
  if (gcs <= 4) gcsPts = 2;
  else if (gcs <= 12) gcsPts = 1;

  const score = gcsPts
    + (Number(volumeMl) >= 30 ? 1 : 0)
    + (ivh ? 1 : 0)
    + (infratentorial ? 1 : 0)
    + (ageGe80 ? 1 : 0);

  return {
    score,
    mortality30Day: ICH_MORTALITY[score] || '100%',
    severity: score >= 4 ? 'Critical' : (score >= 3 ? 'High' : (score === 2 ? 'Moderate' : 'Low'))
  };
}

/**
 * Evaluate BTF Surgical Evacuation Thresholds based on lesion type and quantitative measurements.
 */
export function evaluateSurgicalThresholds({ lesionType = 'edh', volumeMl = 0, thicknessMm = 0, shiftMm = 0, gcs = 13, posteriorFossaDiameterCm = 0, hydrocephalus = false }) {
  const triggers = [];

  if (lesionType === 'edh') {
    if (volumeMl > 30) triggers.push(`EDH volume ${volumeMl.toFixed(1)} mL > 30 mL (BTF Class II/III indication for emergent evacuation regardless of GCS).`);
    if (thicknessMm > 15) triggers.push(`EDH thickness ${thicknessMm.toFixed(1)} mm > 15 mm.`);
    if (shiftMm > 5) triggers.push(`Midline shift ${shiftMm.toFixed(1)} mm > 5 mm.`);
    if (gcs <= 8 && volumeMl > 15) triggers.push('Comatose patient (GCS <=8) with acute epidural mass — urgent evacuation.');
  } else if (lesionType === 'sdh') {
    if (thicknessMm > 10) triggers.push(`Acute SDH thickness ${thicknessMm.toFixed(1)} mm > 10 mm (evacuate regardless of GCS).`);
    if (shiftMm > 5) triggers.push(`Midline shift ${shiftMm.toFixed(1)} mm > 5 mm (evacuate regardless of GCS).`);
    if (gcs <= 8) triggers.push('GCS <=8 with acute SDH — consider emergent decompression if GCS dropped >=2 pts or asymmetric pupils.');
  } else if (lesionType === 'ich') {
    if (posteriorFossaDiameterCm >= 3.0) triggers.push(`Cerebellar/posterior fossa ICH >= 3.0 cm — emergent suboccipital decompression + EVD.`);
    if (hydrocephalus) triggers.push('Acute obstructive hydrocephalus present — prioritize urgent EVD (Kocher\'s trajectory).');
    if (volumeMl >= 30 && shiftMm >= 5) triggers.push(`Supratentorial ICH (${volumeMl.toFixed(1)} mL, MLS ${shiftMm.toFixed(1)} mm) — evaluate lobar/superficial clot evacuation vs decompressive craniectomy.`);
  } else if (lesionType === 'hydrocephalus') {
    if (hydrocephalus) triggers.push('Ventriculomegaly confirmed — plan ruler-guided Kocher\'s point EVD or VP shunt / ETV.');
  }

  return {
    urgentSurgeryIndicated: triggers.length > 0,
    triggers
  };
}

/**
 * BOOTStraP LMIC Resource-Stratified Neurotrauma Protocol Tiers (Rubiano et al., 2020, PMID 32140001)
 */
export const BOOTSTRAP_TIERS = {
  tier1_district: {
    id: 'tier1_district',
    name: 'Tier 1: District Hospital (No CT Scanner / No Neurosurgeon)',
    badge: 'Pre-Transfer Stabilization',
    actions: [
      'Airway & Oxygenation: Maintain SpO2 >=94%, avoid hyperventilation unless active herniation signs; elevate head of bed 30° with neutral neck alignment.',
      'Hemodynamics: Maintain SBP >=100-110 mmHg (isotonic crystalloids, avoid hypotonic fluids & glucose-containing IVs).',
      'Herniation Rescue: If unilateral blown pupil or GCS drop >=2, administer IV Mannitol 0.5-1.0 g/kg bolus (or 3% hypertonic saline if available) and arrange urgent transfer.',
      'Seizure & Coagulopathy: Give loading antiseizure prophylaxis (phenytoin or levetiracetam per EML) for severe TBI; reverse anticoagulants if suspected.',
      'Exploratory Burr Hole: Reserved strictly for rapidly deteriorating unilateral blown pupil when transfer to a CT/neurosurgical center exceeds >2 hours (ipsilateral to blown pupil, 2 cm anterior & 2 cm superior to EAM).'
    ]
  },
  tier2_ct_no_icp: {
    id: 'tier2_ct_no_icp',
    name: 'Tier 2: Regional Hospital (CT & Neurosurgery Available, No Invasive ICP Bolts)',
    badge: 'BEST-TRIP ICE Protocol',
    actions: [
      'Follow BEST-TRIP Imaging & Clinical Examination (ICE) Protocol (Chesnut et al., NEJM 2012, PMID 23234472): scheduled hourly neuro checks + repeat CT at 24h/48h or any clinical drop.',
      'Surgical Decompression: Apply BTF thresholds (EDH >30 mL, SDH >10 mm, MLS >5 mm). When bone banks are unavailable, consider subcutaneous abdominal pouch storage or hinge craniotomy where appropriate.',
      'CSF Diversion Without Fiberoptic Bolt: A standard ventricular EVD catheter (guided by OpenCranioPlan Kocher\'s coordinates) allows both therapeutic CSF drainage and low-cost fluid-coupled manometer/transducer ICP measurement!',
      'Tiered Osmotherapy: Scheduled hyperosmolar therapy (Mannitol 0.25-0.5 g/kg q6h checking serum osmolality/renal function, or 3% NaCl boluses) driven by compressed basal cisterns or MLS on serial CT.',
      'Avoid Routine Steroids (CRASH trial) and avoid prolonged prophylactic hyperventilation (PaCO2 <30 mmHg).'
    ]
  },
  tier3_icu_icp: {
    id: 'tier3_icu_icp',
    name: 'Tier 3: Tertiary Neuro-ICU (CT, OR & Invasive ICP/CPP Monitoring)',
    badge: 'Full BTF 4th Ed. Protocol',
    actions: [
      'ICP / CPP Targets (BTF 4th Ed., PMID 27654000): Treat sustained ICP >22 mmHg; maintain Cerebral Perfusion Pressure (CPP) 60-70 mmHg.',
      'CSF Drainage First: Ventricular EVD with continuous zeroed transducer at tragus/EAM (Foramen of Monro level) for combined ICP monitoring & drainage.',
      'Tiered Escalation: Tier 1 (sedation, analgesia, osmotherapy, CSF drainage) -> Tier 2 (mild hypocapnia 32-35 mmHg, neuromuscular blockade trial) -> Tier 3 (decompressive craniectomy, barbiturate coma, moderate hypothermia).'
    ]
  }
};
