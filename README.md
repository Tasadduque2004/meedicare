# MedGuard AI — Predictive Last-Mile Essential Medicine Stockout Prevention

## Live Demo
Deployed Application: https://tasadduque2004.github.io/meedicare/

## 1. Chosen Vertical
The Last-Mile Healthcare Crisis: Preventing Essential Medicine Stockouts Before They Happen

Rural Primary Health Centers (PHCs) and remote sub-centers face preventable stockouts of life-saving medicines (ORS, Oxytocin, Pediatric Antibiotics, Insulin) because static minimum-stock thresholds fail to account for seasonal outbreak spikes, consumption trends, and variable road/cold-chain lead times.

## 2. Approach & Statistical AI Architecture
MedGuard AI combines a Python + SQLite Full-Stack Backend with a Hybrid Edge/Offline Frontend so clinics get real-time predictive intelligence even during internet blackouts:

1. Holt's Linear Exponential Smoothing (forecaster.py): Models both baseline consumption level and rising outbreak trends from historical dispensing logs rather than relying on static averages.
2. Z-Score Dynamic Safety Stock & Reorder Point (ROP):
   - Adjusted Burn Rate = Forecasted Daily Burn x Context Surge Multiplier
   - Dynamic Safety Stock = Z_service x Sigma_demand x sqrt(Lead_Time_Days) x Criticality_Weight
   - Reorder Point (ROP) = (Adjusted Burn Rate x Lead Time) + Dynamic Safety Stock
3. Multi-Clinic Lateral Transfer Optimizer (optimizer.py): Scans peer PHCs, Block CHCs, and District Cold-Chain Depots to recommend rapid peer-to-peer stock transfers (3-5 hrs ETA) before a stockout occurs.
4. Smart Supply Triage Assistant: Answers natural language queries on emergency triage, +50% outbreak stress tests, therapeutic substitutes, and cold-chain ILR risks, plus exports ready-to-send District Procurement Indents (.CSV).

## 3. How to Run & Test

Option A: Run Full-Stack Python Backend + SQLite Server
- Command: python server.py
- Open http://localhost:8000 in your browser.

Option B: Run Automated Unit & Integration Test Suites
- Python Tests: python test_suite.py
- JavaScript Edge Tests: node test.js

Option C: Zero-Backend Static / Offline Mode
- Open index.html directly in any browser or visit https://tasadduque2004.github.io/meedicare/

## 4. Key Assumptions
- Service Level Targets: 95% (Z=1.65) for peri-urban clinics, 97.5% (Z=1.96) for monsoon-affected rural PHCs, and 99% (Z=2.33) for remote hill sub-centers.
- Zero External Bloat: Built using Python standard library (sqlite3, http.server, unittest) and vanilla ES6/Canvas so repository footprint stays under 100 KB (well within the 10 MB limit).
