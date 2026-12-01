# OpenCranioPlan

**Zero-install, zero-PHI, offline-first browser PWA for ruler-guided cranial trajectory planning, neurotrauma CT volumetry, hydrocephalus measurement, BOOTStraP LMIC triage, and 3D-printable STL burr-hole angle guides.**

OpenCranioPlan runs **100% locally in Chrome/Edge/Safari** with **zero servers, zero external CDNs, zero recurring SaaS fees, and zero patient data leaving the workstation**—designed to democratize precision cranial planning across low-resource hospitals and on-call trauma bays worldwide.

---

## Core Capabilities

1. **Zero-PHI Local Imaging Loader + Built-In 3D CT Phantoms**
   * **Uncompressed DICOM Stacks (`.dcm` folder):** Native JavaScript Part-10 parser extracts calibrated Hounsfield Units (`HU`) and `mm` voxel geometry while intentionally ignoring all patient-identity tags (`group 0010`).
   * **NIfTI Volumes (`.nii` / `.nii.gz`):** Native browser gzip decompression (`DecompressionStream`) with zero external libraries.
   * **Smartphone / Lightbox CT Film Photo Mode:** Calibrate any photographed CT film via 2-point scale bar (`mm/px`).
   * **3 Built-In 3D Clinical CT Phantoms:** Instant 1-click synthetic 3D HU volumes (`Acute Right EDH + 11 mm MLS`, `Obstructive Hydrocephalus / Kocher EVD`, `Left Basal Ganglia ICH`) for immediate training and validation.

2. **90-Second "Ruler-Guided" Craniometric Navigation (Tri-Planar MPR)**
   * Synchronized **Axial, Coronal, and Sagittal** viewers with Brain (`W:80 L:40`), Blood/SDH (`W:200 L:80`), Bone (`W:2000 L:500`), and Auto/MRI windows.
   * Click anatomical fiducials (`Nasion`, `Tragus/EAM`, `Midline`, `Target`, `Entry`) or use **Auto Kocher's Point (EVD)** / **Auto Orthogonal Scalp Entry**.
   * Outputs exact OR scalp ruler coordinates (**cm posterior to Nasion**, **cm lateral from Midline**, **cm superior to Tragus**, **total insertion depth**, **skull thickness**, and **Coronal/Sagittal tilt angles**) executable with a **$1 sterile paper ruler and protractor**.

3. **Rapid Neurotrauma Volumetry & Hydrocephalus Quantifier**
   * **Semi-Automated 3D `50–80 HU` Clot Segmentation:** 1-click 3D BFS region growing paints the acute hematoma mask across all slices and computes true voxel volume (`mL`) and max thickness (`mm`).
   * **Calibrated `ABC/2` Ellipsoid Volumetry** (Kothari et al., *Stroke* 1996, PMID `8711791`).
   * **Midline Shift (`MLS`)** perpendicular falx-to-septum caliper with BTF `≥5 mm` alert.
   * **Evans' Index (`≥0.30`)** & **FOHR (`>0.37`)** pediatric/adult hydrocephalus ratios (O'Hayon et al., 1998, PMID `9917541`).

4. **Evidence-Based Triage (`Rotterdam`, `ICH Score`, `BTF`, `BOOTStraP`) & Binary `.STL` Guide**
   * Live **Rotterdam CT Score (1–6)**, **ICH Score (0–6)**, **BTF surgical evacuation criteria**, and **BOOTStraP LMIC Resource-Stratified Neurotrauma Protocol** (`Tier 1 District`, `Tier 2 CT / BEST-TRIP ICE`, `Tier 3 Neuro-ICU + ICP`).
   * **Parametric 3D-Printable Burr-Hole Angle Guide (`.stl`):** Generates a watertight, catheter-releasing C-slotted trajectory guide with an anterior Nasion orientation arrow for any $300 desktop 3D printer, complete with an interactive rotatable 3D preview.
   * **1-Page Printable B&W OR Craniometric Sheet** with embedded Axial/Coronal/Sagittal trajectory snapshots.

---

## Verified Clinical References (Embedded Offline)

* Dewan MC et al., *J Neurosurg* 2019 — Global neurosurgery deficit ([PMID 29701548](https://pubmed.ncbi.nlm.nih.gov/29701548/)) & TBI incidence ([PMID 29701556](https://pubmed.ncbi.nlm.nih.gov/29701556/))
* Huyette DR et al., *J Neurosurg* 2008 — Freehand EVD placement accuracy ([PMID 18173315](https://pubmed.ncbi.nlm.nih.gov/18173315/))
* O'Hayon BB et al., *Pediatr Neurosurg* 1998 — FOHR hydrocephalus index ([PMID 9917541](https://pubmed.ncbi.nlm.nih.gov/9917541/))
* Kothari RU et al., *Stroke* 1996 — `ABC/2` hemorrhage volume ([PMID 8711791](https://pubmed.ncbi.nlm.nih.gov/8711791/))
* Hemphill JC et al., *Stroke* 2001 — ICH Score ([PMID 11283388](https://pubmed.ncbi.nlm.nih.gov/11283388/))
* Maas AI et al., *Neurosurgery* 2005 — Rotterdam CT Score ([PMID 16331165](https://pubmed.ncbi.nlm.nih.gov/16331165/))
* Bullock MR et al., *Neurosurgery* 2006 — Acute EDH surgical management ([PMID 16710967](https://pubmed.ncbi.nlm.nih.gov/16710967/))
* Carney N et al., *Neurosurgery* 2017 — BTF Severe TBI Guidelines 4th Ed. ([PMID 27654000](https://pubmed.ncbi.nlm.nih.gov/27654000/))
* Chesnut RM et al., *N Engl J Med* 2012 — BEST-TRIP Trial ([PMID 23234472](https://pubmed.ncbi.nlm.nih.gov/23234472/))
* Rubiano AM et al., *J Neurosci Rural Pract* 2020 — BOOTStraP Stratified LMIC Neurotrauma Protocol ([PMID 32140001](https://pubmed.ncbi.nlm.nih.gov/32140001/))

---

## Disclaimer

OpenCranioPlan is an open-access educational, research, and craniometric calculation aid released under the MIT License. It is **not** an FDA/CE-cleared medical navigation device. Independently verify all trajectories, measurements, and 3D-printed prototyping materials/sterilization per local clinical governance and regulatory standards.
