/**
 * Verified Peer-Reviewed Clinical References for OpenCranioPlan
 * Every PMID below was directly verified against PubMed (pubmed.ncbi.nlm.nih.gov).
 */

export const VERIFIED_REFERENCES = [
  {
    id: 'dewan2019cap',
    category: 'Global Neurosurgery Burden & Unmet Need',
    citation: 'Dewan MC, Rattani A, Fieggen G, Arraez MA, Servadei F, Boop FA, Johnson WD, Warf BC, Park KB. Global neurosurgery: the current capacity and deficit in the provision of essential neurosurgical care. Journal of Neurosurgery. 2019;130(4):1055-1064.',
    pmid: '29701548',
    relevance: 'Quantifies >5 million unmet essential neurosurgical cases annually worldwide and a deficit of >23,000 neurosurgeons concentrated in LMICs.'
  },
  {
    id: 'dewan2019tbi',
    category: 'Global Neurosurgery Burden & Unmet Need',
    citation: 'Dewan MC, Rattani A, Gupta S, Baticulon RE, Hung YC, Punchak M, Agrawal A, Adeleye AO, Shrime MG, Rubiano AM, Rosenfeld JV, Park KB. Estimating the global incidence of traumatic brain injury. Journal of Neurosurgery. 2019;130(4):1080-1097.',
    pmid: '29701556',
    relevance: 'Estimates ~69 million traumatic brain injuries per year globally, with disproportionate severity and mortality in low- and middle-income countries.'
  },
  {
    id: 'huyette2008',
    category: 'Cranial Trajectory & Hydrocephalus Measurement',
    citation: 'Huyette DR, Turnbow BJ, Kaufman C, Vaslow DF, Whiting BB, Oh MY. Accuracy of the freehand pass technique for ventriculostomy catheter placement: retrospective assessment using computed tomography scans. Journal of Neurosurgery. 2008;108(1):88-91.',
    pmid: '18173315',
    relevance: 'Demonstrates high misplacement and multiple-pass rates of purely freehand EVD insertion, motivating quantitative ruler- and angle-guided trajectory planning.'
  },
  {
    id: 'ohayon1998',
    category: 'Cranial Trajectory & Hydrocephalus Measurement',
    citation: "O'Hayon BB, Drake JM, Ossip MG, Tuli S, Clarke M. Frontal and occipital horn ratio: A linear estimate of ventricular size for multiple imaging modalities in pediatric hydrocephalus. Pediatric Neurosurgery. 1998;29(5):245-249.",
    pmid: '9917541',
    relevance: 'Validates FOHR (>0.37) alongside Evans Index (>=0.30) as a robust, age-independent ventricular ratio across CT, MRI, and ultrasound.'
  },
  {
    id: 'kothari1996',
    category: 'Hematoma Volumetry & Acute Surgical Thresholds',
    citation: 'Kothari RU, Brott T, Broderick JP, Barsan WG, Sauerbeck LR, Zuccarello M, Khoury J. The ABCs of measuring intracerebral hemorrhage volumes. Stroke. 1996;27(8):1304-1305.',
    pmid: '8711791',
    relevance: 'Validates the rapid ABC/2 bedside ellipsoid method for intracerebral hemorrhage volume estimation alongside Hounsfield Unit voxel segmentation.'
  },
  {
    id: 'hemphill2001',
    category: 'Hematoma Volumetry & Acute Surgical Thresholds',
    citation: 'Hemphill JC 3rd, Bonovich DC, Besmertis L, Manley GT, Johnston SC. The ICH score: a simple, reliable grading scale for intracerebral hemorrhage. Stroke. 2001;32(4):891-897.',
    pmid: '11283388',
    relevance: 'Establishes the 0-6 ICH Score incorporating clot volume (>=30 mL), GCS, IVH, infratentorial origin, and age (>=80) to predict 30-day mortality.'
  },
  {
    id: 'maas2005',
    category: 'Hematoma Volumetry & Acute Surgical Thresholds',
    citation: 'Maas AI, Hukkelhoven CW, Marshall LF, Steyerberg EW. Prediction of outcome in traumatic brain injury with computed tomographic characteristics: a comparison between the computed tomographic classification and combinations of computed tomographic predictors. Neurosurgery. 2005;57(6):1173-1182.',
    pmid: '16331165',
    relevance: 'Introduces the Rotterdam CT Score (1-6) integrating basal cisterns, midline shift >5 mm, epidural mass lesion, and tSAH/IVH.'
  },
  {
    id: 'bullock2006',
    category: 'Hematoma Volumetry & Acute Surgical Thresholds',
    citation: 'Bullock MR, Chesnut R, Ghajar J, Gordon D, Hartl R, Newell DW, Servadei F, Walters BC, Wilberger JE. Surgical management of acute epidural hematomas. Neurosurgery. 2006;58(3 Suppl):S7-S15.',
    pmid: '16710967',
    relevance: 'Establishes acute EDH surgical evacuation thresholds (>30 mL volume regardless of GCS, thickness >15 mm, or midline shift >5 mm).'
  },
  {
    id: 'carney2017',
    category: 'Resource-Stratified Neurotrauma Management (LMIC & Global)',
    citation: 'Carney N, Totten AM, O\'Reilly C, Ullman JS, Hawryluk GW, Bell MJ, et al. Guidelines for the Management of Severe Traumatic Brain Injury, Fourth Edition. Neurosurgery. 2017;80(1):6-15.',
    pmid: '27654000',
    relevance: 'Core Brain Trauma Foundation (BTF) evidence-based thresholds for severe TBI decompression, hyperosmolar therapy, and ICP/CPP targets.'
  },
  {
    id: 'chesnut2012',
    category: 'Resource-Stratified Neurotrauma Management (LMIC & Global)',
    citation: 'Chesnut RM, Temkin N, Carney N, Dikmen S, Rondina C, Videtta W, Petroni G, Lujan S, Pridgeon J, Barber J, Machamer J, Chaddock K, Celix JM, Cherner M, Hendrix T. A trial of intracranial-pressure monitoring in traumatic brain injury (BEST-TRIP). New England Journal of Medicine. 2012;367(26):2471-2481.',
    pmid: '23234472',
    relevance: 'Landmark Latin American RCT demonstrating structured serial imaging & clinical examination (ICE protocol) as an evidence-based alternative when invasive ICP monitors are unavailable.'
  },
  {
    id: 'bootstrap2020',
    category: 'Resource-Stratified Neurotrauma Management (LMIC & Global)',
    citation: 'Rubiano AM, Vera DS, Montenegro JH, Carney N, Clavijo A, Suarez M, et al. Recommendations of the Colombian Consensus Committee for the Management of Traumatic Brain Injury in Prehospital, Emergency Department, Surgery, and Intensive Care (Beyond One Option for Treatment of Traumatic Brain Injury: A Stratified Protocol [BOOTStraP]). Journal of Neurosciences in Rural Practice. 2020;11(1):7-22.',
    pmid: '32140001',
    relevance: 'Resource-stratified neurotrauma guidelines tailored across hospital resource tiers (from district hospitals without CT to ICU centers with or without ICP bolts).'
  }
];
