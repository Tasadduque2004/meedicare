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

function evaluateMedicine(med, contextKey = "rural_monsoon") {
  const ctx = CONTEXT_PROFILES[contextKey] || CONTEXT_PROFILES.urban_peri;
  const adjustedDaily = Math.max(1, Math.round(med.dailyUsage * ctx.demandMultiplier * 10) / 10);
  const daysLeft = Math.round((med.stock / adjustedDaily) * 10) / 10;
  const reorderPointDays = ctx.leadTimeDays + (med.criticality >= 1.5 ? 3 : 2);
  const recommendedOrderQty = Math.ceil(adjustedDaily * (ctx.leadTimeDays + 10));

  let status = "optimal";
  let action = "Routine weekly audit";

  if (daysLeft <= 3 || daysLeft < ctx.leadTimeDays * 0.6) {
    status = "critical";
    action = `Pull ${Math.ceil(adjustedDaily * 4)}u from CHC + Order ${recommendedOrderQty}u`;
  } else if (daysLeft <= reorderPointDays) {
    status = "warning";
    action = `Reorder ${recommendedOrderQty}u before ${ctx.leadTimeDays}d lead window`;
  }

  const trajectory = Array.from({ length: 15 }, (_, day) =>
    Math.max(0, Math.round(med.stock - adjustedDaily * day))
  );

  return {
    ...med,
    adjustedDaily,
    daysLeft,
    reorderPointDays,
    recommendedOrderQty,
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
  const q = String(query || "").toLowerCase();
  const critical = evaluatedList.filter((m) => m.status === "critical");
  const warning = evaluatedList.filter((m) => m.status === "warning");

  if (q.includes("outbreak") || q.includes("surge") || q.includes("what if")) {
    const surgeLines = evaluatedList
      .map((m) => {
        const surgeBurn = Math.round(m.adjustedDaily * 1.5 * 10) / 10;
        const surgeDays = Math.round((m.stock / surgeBurn) * 10) / 10;
        return `• ${m.name}: ${m.daysLeft}d -> ${surgeDays}d under +50% outbreak spike`;
      })
      .join("\n");
    return `Outbreak Stress-Test (+50% Acute Surge in ${ctx.label}):\n${surgeLines}\n\nRecommendation: Pre-position buffer stock for any item dropping below ${ctx.leadTimeDays} days.`;
  }

  if (q.includes("order") || q.includes("restock") || q.includes("procurement") || q.includes("indent")) {
    const targets = [...critical, ...warning];
    if (!targets.length) return `All stocks are optimal for ${ctx.label}. No emergency procurement needed today.`;
    const lines = targets.map(
      (m, i) => `${i + 1}. ${m.name}: Order ${m.recommendedOrderQty} units (Stock: ${m.stock}, Runway: ${m.daysLeft}d)`
    );
    return `District Procurement Indent [${ctx.label}]:\n${lines.join("\n")}\n\nTip: Click 'Export Indent (.CSV)' at the top right to download this order.`;
  }

  if (q.includes("cold") || q.includes("transit") || q.includes("delay")) {
    const coldItems = evaluatedList.filter((m) => m.coldChain);
    const coldNames = coldItems.length ? coldItems.map((c) => `${c.name} (${c.daysLeft}d left)`).join(", ") : "None flagged";
    return `Cold-Chain & Transit Audit (${ctx.label}):\n• Context Risk: ${ctx.note}\n• Cold-Chain Items: ${coldNames}\n• Action: Dispatch ILR-equipped carrier for any cold-chain biologic under ${ctx.leadTimeDays + 2}d runway.`;
  }

  const matchedMed = evaluatedList.find((m) => q.includes(m.name.toLowerCase().split(" ")[0]));
  if (matchedMed) {
    return `Clinical & Supply Brief — ${matchedMed.name}:\n• Current Stock: ${matchedMed.stock} units (${matchedMed.daysLeft} days left)\n• Context Burn Rate: ${matchedMed.adjustedDaily} units/day\n• Recommended Action: ${matchedMed.action}\n• Therapeutic Substitute: ${matchedMed.substitute || "Consult Medical Officer for equivalent."}`;
  }

  if (!critical.length && !warning.length) {
    return `All Clear (${ctx.label}): Clinic Resilience is ${calculateResilienceScore(evaluatedList)}%. All ${evaluatedList.length} essential medicines exceed the ${ctx.leadTimeDays}-day delivery lead time.`;
  }

  const critSummary = critical.length
    ? `CRITICAL (${critical.length}): ${critical.map((c) => `${c.name} (${c.daysLeft}d)`).join(", ")}`
    : "CRITICAL (0): None";
  const warnSummary = warning.length
    ? `WARNING (${warning.length}): ${warning.map((w) => `${w.name} (${w.daysLeft}d)`).join(", ")}`
    : "WARNING (0): None";

  return `Triage Priority Report [${ctx.label}]:\n• ${critSummary}\n• ${warnSummary}\n\nImmediate Action: Click 'Pull CHC Stock' on critical rows to trigger rapid lateral transfer from Block CHC HQ.`;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONTEXT_PROFILES,
    evaluateMedicine,
    calculateResilienceScore,
    generateAssistantReply,
    sanitizeText
  };
}
