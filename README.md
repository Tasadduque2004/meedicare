# MedGuard AI - Last-Mile Essential Medicine Stockout Prevention

## Live Demo
**Deployed Application:** https://tasadduque2004.github.io/meedicare/


## 1. Chosen Vertical
The Last-Mile Healthcare Crisis: Preventing Essential Medicine Stockouts Before They Happen

Primary Health Centers (PHCs) and rural sub-centers often suffer sudden stockouts of life-saving medicines (ORS, Oxytocin, Pediatric Antibiotics, Insulin) due to static reorder rules that ignore seasonal disease surges and transport lead times.

## 2. Approach and Logic
MedGuard AI shifts rural clinics from reactive crisis ordering to predictive, context-aware inventory triage:

1. Dynamic Context Multipliers: Adjusts baseline daily consumption using clinic context profiles (Rural PHC - Monsoon Surge, Peri-Urban Clinic, Remote Hill Sub-Center) to account for seasonal outbreaks and road/terrain delivery lead times (2 to 6 days).
2. Risk-Weighted Reorder Point (ROP):
   - Adjusted Daily Burn = Base Daily Usage x Context Multiplier
   - Dynamic Reorder Threshold = Transit Lead Time + Clinical Criticality Buffer
3. Smart Supply Triage Assistant: Interprets natural language queries from pharmacists/health workers to prioritize critical stockouts, suggest clinical substitutes, audit cold-chain items, and auto-generate district procurement orders.

## 3. How the Solution Works
- Zero-Dependency Architecture: Built using vanilla HTML5, CSS3, and modular JavaScript (engine.js + app.js) so it runs offline-first on low-bandwidth clinic computers and keeps repository size well under 50 KB (limit: 10 MB).
- Interactive Simulation: Users can switch clinic contexts, log new stock, simulate daily dispensing (+1 Day Usage), and query the AI assistant.
- Security & Accessibility: Implements strict HTML output sanitization against XSS, semantic landmarks (banner, main, log), aria-live announcements, and WCAG-compliant contrast ratios.

### Running Locally & Testing
1. Open index.html directly in any modern browser.
2. Run automated unit tests via Node.js: node test.js

## 4. Assumptions Made
- Lead Times: District warehouse dispatch takes 2 days in peri-urban zones and 5-6 days in monsoon/hilly terrains.
- Safety Buffer: Tier-1 life-saving drugs require an additional 3-day safety buffer on top of transit lead time; Tier-2/3 drugs require 2 days.
- Offline Reliability: Last-mile clinics face intermittent internet, so core predictive logic executes locally in the browser without external API latency.

