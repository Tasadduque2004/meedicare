const CONTEXT_PROFILES = {
  rural_monsoon: {
    label: "Rural PHC — Monsoon Surge (+35% Burn, 5d Lead)",
    demandMultiplier: 1.35,
    leadTimeDays: 5,
    note: "Waterborne/vector disease surge (+35% burn) + 5-day road transit buffer."
  },
  urban_peri: {
    label: "Peri-Urban Clinic — Standard Supply (2d Lead)",
    demandMultiplier: 1.0,
    leadTimeDays: 2,
    note: "Baseline demand rate + 2-day district warehouse dispatch."
  },
  remote_hill: {
    label: "Remote Hill Sub-Center — Cold Chain (6d Lead)",
    demandMultiplier: 1.15,
    leadTimeDays: 6,
    note: "6-day mountain terrain lead time + ILR cold-chain backup check."
  }
};

function sanitizeText(str) {
  return String(str).replace(/[<>&"']/g, (c) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

/** Holt's linear exponential smoothing: next-day demand from a usage history. */
function holtForecast(history, alpha = 0.5, beta = 0.3) {
  let level = history[0];
  let trend = history[1] - history[0];
  for (const value of history.slice(1)) {
    const previous = level;
    level = alpha * value + (1 - alpha) * (level + trend);
    trend = beta * (level - previous) + (1 - beta) * trend;
  }
  return Math.max(0, level + trend);
}

/** Safety stock = Z(95%) x demand deviation x sqrt(lead time) x criticality. */
function safetyStock(history, leadTimeDays, criticality = 1) {
  const mean = history.reduce((a, b) => a + b, 0) / history.length;
  const variance = history.reduce((a, b) => a + (b - mean) ** 2, 0) / history.length;
  return Math.ceil(1.65 * Math.sqrt(variance * leadTimeDays) * criticality);
}

/** Build CSV text, quoting cells and neutralising spreadsheet formulas. */
function toCsv(rows) {
  const cell = (v) => {
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n");
}

function evaluateMedicine(med, contextKey = "rural_monsoon", extraSurgePct = 0) {
  const ctx = CONTEXT_PROFILES[contextKey] || CONTEXT_PROFILES.urban_peri;
  const surgeFactor = 1 + (Number(extraSurgePct) || 0) / 100;
  const hasHistory = Array.isArray(med.history) && med.history.length > 1;
  const baseDaily = hasHistory ? holtForecast(med.history) : med.dailyUsage;
  const buffer = hasHistory ? safetyStock(med.history, ctx.leadTimeDays, med.criticality) : 0;
  const adjustedDaily = Math.max(1, Math.round(baseDaily * ctx.demandMultiplier * surgeFactor * 10) / 10);
  const daysLeft = Math.round((med.stock / adjustedDaily) * 10) / 10;
  const reorderPointDays = ctx.leadTimeDays + (med.criticality >= 1.5 ? 3 : 2) + buffer / adjustedDaily;
  const recommendedOrderQty = Math.ceil(adjustedDaily * (ctx.leadTimeDays + 10));
  const unitCost = med.unitCost || 12;

  let status = "optimal";
  let action = "Routine weekly audit";

  if (daysLeft <= 3 || daysLeft < ctx.leadTimeDays * 0.6) {
    status = "critical";
    action = `Pull ${Math.ceil(adjustedDaily * 6)}u from CHC + Order ${recommendedOrderQty}u`;
  } else if (daysLeft <= reorderPointDays) {
    status = "warning";
    action = `Reorder ${recommendedOrderQty}u before ${ctx.leadTimeDays}d lead window`;
  }

  const trajectory = Array.from({ length: 15 }, (_, day) =>
    Math.max(0, Math.round(med.stock - adjustedDaily * day))
  );

  return {
    ...med,
    unitCost,
    adjustedDaily,
    daysLeft,
    reorderPointDays,
    recommendedOrderQty,
    estOrderCost: recommendedOrderQty * unitCost,
    status,
    action,
    trajectory
  };
}

function calculateResilienceScore(evaluatedList) {
  if (!evaluatedList.length) return 100;
  const totalWeight = evaluatedList.reduce((acc, m) => acc + (m.criticality || 1), 0);
  const safeWeight = evaluatedList.reduce((acc, m) => {
    const factor = m.status === "optimal" ? 1 : m.status === "warning" ? 0.55 : 0.1;
    return acc + (m.criticality || 1) * factor;
  }, 0);
  return Math.round((safeWeight / totalWeight) * 100);
}

function generateAssistantReply(query, evaluatedList, contextKey) {
  const ctx = CONTEXT_PROFILES[contextKey] || CONTEXT_PROFILES.urban_peri;
  const q = String(query || "").toLowerCase().trim();
  const critical = evaluatedList.filter((m) => m.status === "critical");
  const warning = evaluatedList.filter((m) => m.status === "warning");

  if (/^(hi|hello|hey|namaste|help|kya kar sakte)/.test(q)) {
    return (
      `Namaste! Main MedGuard AI Supply Co-Pilot hoon (${ctx.label}).\n` +
      `• "Emergency triage" — Kaunsi dawaiyan aaj khatam hone wali hain\n` +
      `• "Outbreak stress-test" — +50% patient surge ka impact\n` +
      `• "Procurement budget & order" — District indent aur estimated INR cost\n` +
      `• Kisi bhi dawai ka naam (jaise "Oxytocin", "ORS", "Insulin") — Clinical substitute & safety stock`
    );
  }

  if (q.includes("diarrhea") || q.includes("cholera") || q.includes("dengue") || q.includes("fever") || q.includes("outbreak") || q.includes("surge") || q.includes("what if")) {
    const surgeLines = evaluatedList
      .map((m) => {
        const surgeBurn = Math.round(m.adjustedDaily * 1.5 * 10) / 10;
        const surgeDays = Math.round((m.stock / surgeBurn) * 10) / 10;
        const flag = surgeDays <= 3 ? "[STOCKOUT RISK]" : "[SAFE]";
        return `• ${m.name}: ${m.daysLeft}d -> ${surgeDays}d ${flag}`;
      })
      .join("\n");
    return (
      `Outbreak Stress-Test (+50% Acute Patient Surge in ${ctx.label}):\n${surgeLines}\n\n` +
      `AI Recommendation: Click 'Auto-Resolve Stockouts' in the left sidebar or use the top Outbreak Surge Slider to stress-test buffers.`
    );
  }

  if (q.includes("order") || q.includes("restock") || q.includes("procurement") || q.includes("indent") || q.includes("cost") || q.includes("budget") || q.includes("price")) {
    const targets = [...critical, ...warning];
    if (!targets.length) return `All stocks are optimal for ${ctx.label}. Zero emergency procurement budget needed today.`;
    const totalInr = targets.reduce((sum, m) => sum + m.estOrderCost, 0);
    const lines = targets.map(
      (m, i) => `${i + 1}. ${m.name}: ${m.recommendedOrderQty} units (~Rs. ${m.estOrderCost.toLocaleString("en-IN")}) — Runs out in ${m.daysLeft}d`
    );
    return (
      `District Procurement Indent & Budget [${ctx.label}]:\n${lines.join("\n")}\n\n` +
      `Total Estimated Indent Cost: Rs. ${totalInr.toLocaleString("en-IN")}\n` +
      `Action: Click 'Export Indent (.CSV)' at the top bar to download this order sheet.`
    );
  }

  if (q.includes("cold") || q.includes("transit") || q.includes("delay") || q.includes("ilr") || q.includes("fridge")) {
    const coldItems = evaluatedList.filter((m) => m.coldChain);
    const coldNames = coldItems.length
      ? coldItems.map((c) => `• ${c.name}: ${c.stock} units (${c.daysLeft}d left) — ${c.status.toUpperCase()}`).join("\n")
      : "• No cold-chain biologics tracked.";
    return (
      `Cold-Chain & ILR Transit Audit (${ctx.label}):\n${coldNames}\n\n` +
      `Logistics Protocol: ${ctx.note} Dispatch insulated ILR carrier from District Cold-Chain Depot (6h ETA).`
    );
  }

  const matchedMed = evaluatedList.find((m) => q.includes(m.name.toLowerCase().split(" ")[0]));
  if (matchedMed) {
    return (
      `Clinical & Supply Intelligence — ${matchedMed.name}:\n` +
      `• Available Stock: ${matchedMed.stock} units | Runway: ${matchedMed.daysLeft} days (${matchedMed.status.toUpperCase()})\n` +
      `• Context-Adjusted Burn: ${matchedMed.adjustedDaily} units/day\n` +
      `• Recommended Action: ${matchedMed.action}\n` +
      `• Therapeutic Substitute Protocol: ${matchedMed.substitute || "Consult Medical Officer for equivalent."}`
    );
  }

  if (!critical.length && !warning.length) {
    return `Status Green (${ctx.label}): Clinic Resilience is ${calculateResilienceScore(evaluatedList)}%. All ${evaluatedList.length} essential medicines exceed the ${ctx.leadTimeDays}-day delivery lead time.`;
  }

  const critSummary = critical.length ? `CRITICAL (${critical.length}): ${critical.map((c) => `${c.name} (${c.daysLeft}d left)`).join(", ")}` : "CRITICAL (0): None";
  const warnSummary = warning.length ? `WARNING (${warning.length}): ${warning.map((w) => `${w.name} (${w.daysLeft}d left)`).join(", ")}` : "WARNING (0): None";

  return (
    `Live Triage Briefing [${ctx.label}]:\n• ${critSummary}\n• ${warnSummary}\n\n` +
    `Recommended Next Step: Click 'Pull CHC Stock' on critical rows or click 'Auto-Resolve Stockouts' to trigger immediate lateral transfer.`
  );
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONTEXT_PROFILES,
    evaluateMedicine,
    calculateResilienceScore,
    generateAssistantReply,
    sanitizeText,
    holtForecast,
    safetyStock,
    toCsv
  };
}
