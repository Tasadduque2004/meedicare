const CONTEXT_PROFILES = {
  rural_monsoon: {
    label: "Rural PHC (Monsoon Surge)",
    demandMultiplier: 1.35,
    leadTimeDays: 5,
    note: "High waterborne/vector disease surge + 5-day road transit buffer."
  },
  urban_peri: {
    label: "Peri-Urban Clinic (Normal)",
    demandMultiplier: 1.0,
    leadTimeDays: 2,
    note: "Standard demand rate + 2-day district warehouse dispatch."
  },
  remote_hill: {
    label: "Remote Hill Sub-Center",
    demandMultiplier: 1.15,
    leadTimeDays: 6,
    note: "6-day terrain transit buffer + cold-chain power backup check."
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

  let status = "optimal";
  let action = "Monitor routine weekly cycle";

  if (daysLeft <= 3 || daysLeft < ctx.leadTimeDays * 0.6) {
    status = "critical";
    action = `URGENT: Reallocate from District Hub + order ${Math.ceil(adjustedDaily * 14)} units`;
  } else if (daysLeft <= reorderPointDays) {
    status = "warning";
    action = `Reorder ${Math.ceil(adjustedDaily * 10)} units before ${ctx.leadTimeDays}d transit window`;
  }

  return {
    ...med,
    adjustedDaily,
    daysLeft,
    reorderPointDays,
    status,
    action
  };
}

function generateAssistantReply(query, evaluatedList, contextKey) {
  const ctx = CONTEXT_PROFILES[contextKey] || CONTEXT_PROFILES.urban_peri;
  const q = String(query || "").toLowerCase();
  const critical = evaluatedList.filter((m) => m.status === "critical");
  const warning = evaluatedList.filter((m) => m.status === "warning");

  if (q.includes("order") || q.includes("restock") || q.includes("procurement")) {
    const targets = [...critical, ...warning];
    if (!targets.length) return `All stocks are optimal for ${ctx.label}. No emergency procurement needed today.`;
    const lines = targets.map(
      (m, i) => `${i + 1}. ${m.name}: Order ${Math.ceil(m.adjustedDaily * 14)} units (Current: ${m.stock}, Runs out in ${m.daysLeft}d)`
    );
    return `District Procurement Order [${ctx.label}]:\n${lines.join("\n")}\n\nLead-Time Buffer Applied: ${ctx.leadTimeDays} days.`;
  }

  if (q.includes("cold") || q.includes("transit") || q.includes("delay")) {
    const coldItems = evaluatedList.filter((m) => m.coldChain);
    const coldNames = coldItems.length ? coldItems.map((c) => `${c.name} (${c.daysLeft}d left)`).join(", ") : "None flagged";
    return `Supply Chain & Cold-Chain Assessment (${ctx.label}):\n• Context Note: ${ctx.note}\n• Cold-Chain Sensitive Stock: ${coldNames}\n• Recommendation: Pre-position Ice-Lined Refrigerator (ILR) carriers for any item under ${ctx.leadTimeDays + 2} days of stock.`;
  }

  const matchedMed = evaluatedList.find((m) => q.includes(m.name.toLowerCase().split(" ")[0]));
  if (matchedMed) {
    return `Analysis for ${matchedMed.name}:\n• Current Stock: ${matchedMed.stock} units\n• Context-Adjusted Burn Rate: ${matchedMed.adjustedDaily} units/day\n• Estimated Runway: ${matchedMed.daysLeft} days (${matchedMed.status.toUpperCase()})\n• Action Plan: ${matchedMed.action}\n• Alternative Protocol: ${matchedMed.substitute || "Consult Medical Officer for therapeutic equivalent."}`;
  }

  if (critical.length === 0 && warning.length === 0) {
    return `Status Green for ${ctx.label}: All ${evaluatedList.length} essential medicines have sufficient buffer beyond the ${ctx.leadTimeDays}-day delivery lead time.`;
  }

  const critSummary = critical.length
    ? `CRITICAL (${critical.length}): ${critical.map((c) => `${c.name} (${c.daysLeft}d)`).join(", ")}`
    : "CRITICAL (0): None";
  const warnSummary = warning.length
    ? `WARNING (${warning.length}): ${warning.map((w) => `${w.name} (${w.daysLeft}d)`).join(", ")}`
    : "WARNING (0): None";

  return `Triage Summary for ${ctx.label}:\n• ${critSummary}\n• ${warnSummary}\n\nNext Step: Trigger lateral stock transfer from nearest CHC within 24 hours for critical items to prevent last-mile stockout.`;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { CONTEXT_PROFILES, evaluateMedicine, generateAssistantReply, sanitizeText };
}
