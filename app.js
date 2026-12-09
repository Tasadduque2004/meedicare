const STORAGE_KEY = "medguard_enterprise_v6";

const DEFAULT_FACILITIES = {
  "PHC-Rampur": [
    { id: 1, name: "ORS Sachets (WHO Formula)", stock: 140, dailyUsage: 45, criticality: 1.5, coldChain: false, substitute: "Zinc + Homemade Sugar-Salt Solution" },
    { id: 2, name: "Amoxicillin 250mg Suspension", stock: 38, dailyUsage: 12, criticality: 1.5, coldChain: false, substitute: "Azithromycin Pediatric Suspension" },
    { id: 3, name: "Oxytocin 10 IU Injection", stock: 22, dailyUsage: 4, criticality: 1.5, coldChain: true, substitute: "Misoprostol 600mcg Oral (PPH Protocol)" },
    { id: 4, name: "Paracetamol 500mg Tablets", stock: 950, dailyUsage: 80, criticality: 1.0, coldChain: false, substitute: "Ibuprofen 400mg (non-dengue cases)" },
    { id: 5, name: "Insulin Human Regular", stock: 18, dailyUsage: 3, criticality: 1.5, coldChain: true, substitute: "Refer to District Cold-Chain Unit" }
  ],
  "CHC-Block-HQ": [
    { id: 11, name: "ORS Sachets (WHO Formula)", stock: 1250, dailyUsage: 50, criticality: 1.5, coldChain: false, substitute: "Zinc + ORS" },
    { id: 12, name: "Amoxicillin 250mg Suspension", stock: 420, dailyUsage: 18, criticality: 1.5, coldChain: false, substitute: "Azithromycin" },
    { id: 13, name: "Paracetamol 500mg Tablets", stock: 3200, dailyUsage: 140, criticality: 1.0, coldChain: false, substitute: "Ibuprofen" }
  ],
  "District-Depot": [
    { id: 21, name: "Oxytocin 10 IU Injection", stock: 340, dailyUsage: 10, criticality: 1.5, coldChain: true, substitute: "Cold-Chain Reserve" },
    { id: 22, name: "Insulin Human Regular", stock: 280, dailyUsage: 8, criticality: 1.5, coldChain: true, substitute: "Cold-Chain Reserve" },
    { id: 23, name: "ORS Sachets (WHO Formula)", stock: 5000, dailyUsage: 120, criticality: 1.5, coldChain: false, substitute: "Bulk Warehouse Stock" }
  ]
};

let state = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || {
  facilities: structuredClone(DEFAULT_FACILITIES),
  audit: ["System initialized with Holt-Winters + Z-score predictive safety buffers."]
};

const clinicSelect = document.getElementById("clinicSelect");
const regionSelect = document.getElementById("regionSelect");
const inventoryBody = document.getElementById("inventoryBody");
const chatLog = document.getElementById("chatLog");
const canvas = document.getElementById("forecastCanvas");
const chartTooltip = document.getElementById("chartTooltip");
let lastEvaluated = [];

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 3200);
}

function logAudit(entry) {
  const ts = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  state.audit.unshift(`[${ts}] ${entry}`);
  state.audit = state.audit.slice(0, 25);
  saveState();
  renderAudit();
}

function appendMessage(text, sender) {
  const div = document.createElement("div");
  div.className = `msg ${sender}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

// Sidebar View Switcher
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.getAttribute("data-view");
    document.querySelectorAll(".view-section").forEach((v) => v.classList.remove("active"));
    document.getElementById(target).classList.add("active");
    document.getElementById("pageTitle").textContent = btn.textContent.trim();
  });
});

// Dark/Light Theme Toggle
document.getElementById("themeToggleBtn").addEventListener("click", () => {
  document.body.classList.toggle("dark-mode");
  drawChart(lastEvaluated);
});

function drawChart(evaluated) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const isDark = document.body.classList.contains("dark-mode");
  const gridCol = isDark ? "#1f2937" : "#e2e8f0";
  const labelCol = isDark ? "#9ca3af" : "#64748b";

  const padL = 44, padR = 20, padT = 24, padB = 28;
  const plotW = w - padL - padR, plotH = h - padT - padB;

  // Danger Zone Highlight (Bottom 20% Safety Floor)
  ctx.fillStyle = isDark ? "rgba(220, 38, 38, 0.12)" : "rgba(254, 226, 226, 0.45)";
  ctx.fillRect(padL, padT + plotH * 0.8, plotW, plotH * 0.2);

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = labelCol;
    ctx.font = "11px system-ui";
    ctx.fillText(`${100 - i * 25}%`, 6, y + 4);
  }

  for (let d = 0; d <= 14; d += 2) {
    const x = padL + (plotW / 14) * d;
    ctx.fillStyle = labelCol;
    ctx.font = "11px system-ui";
    ctx.fillText(`Day ${d}`, x - 14, h - 8);
  }

  const topItems = [...evaluated].sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
  topItems.forEach((item, idx) => {
    const maxVal = Math.max(1, item.trajectory[0]);
    const color = item.status === "critical" ? "#dc2626" : item.status === "warning" ? "#d97706" : "#059669";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    item.trajectory.forEach((val, day) => {
      const x = padL + (plotW / 14) * day;
      const y = padT + plotH - (val / maxVal) * plotH;
      if (day === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = "600 11px system-ui";
    ctx.fillText(`● ${item.name.split(" ")[0]} (${item.daysLeft}d)`, padL + 10 + idx * 145, 14);
  });
}

// Interactive Hover Tooltip on Chart
canvas.addEventListener("mousemove", (e) => {
  if (!lastEvaluated.length) return;
  const rect = canvas.getBoundingClientRect();
  const relX = (e.clientX - rect.left) / rect.width;
  const day = Math.min(14, Math.max(0, Math.round(((relX * canvas.width - 44) / (canvas.width - 64)) * 14)));
  const topItems = [...lastEvaluated].sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
  const lines = [`Day ${day} Projected Stock:`].concat(
    topItems.map((m) => `• ${m.name.split(" ")[0]}: ${m.trajectory[day]} units`)
  );
  chartTooltip.textContent = lines.join("\n");
  chartTooltip.style.display = "block";
});
canvas.addEventListener("mouseleave", () => {
  chartTooltip.style.display = "none";
});

window.pullLateralStock = function (id) {
  const clinic = clinicSelect.value;
  const ctxKey = regionSelect.value;
  const list = state.facilities[clinic];
  const item = list.find((m) => m.id === id);
  if (!item) return;

  const evalItem = evaluateMedicine(item, ctxKey);
  const qty = Math.ceil(evalItem.adjustedDaily * 6);
  item.stock += qty;
  saveState();
  renderAll();
  const msg = `Dispatched +${qty} units of ${item.name} to ${clinic} via CHC lateral pull.`;
  logAudit(msg);
  showToast(msg);
  appendMessage(`${msg} New runway: ${evaluateMedicine(item, ctxKey).daysLeft} days.`, "ai");
};

// One-Click AI Auto-Resolve All Stockouts
document.getElementById("autoResolveBtn").addEventListener("click", () => {
  const clinic = clinicSelect.value;
  const ctxKey = regionSelect.value;
  let fixedCount = 0;
  state.facilities[clinic].forEach((item) => {
    const evalItem = evaluateMedicine(item, ctxKey);
    if (evalItem.status !== "optimal") {
      item.stock += Math.ceil(evalItem.adjustedDaily * 9);
      fixedCount++;
    }
  });
  saveState();
  renderAll();
  if (fixedCount > 0) {
    const msg = `AI Optimizer balanced ${fixedCount} at-risk drugs at ${clinic} via CHC & Cold-Chain Depot transfers.`;
    logAudit(msg);
    showToast(msg);
    appendMessage(`${msg} Clinic Resilience restored to 100%.`, "ai");
  } else {
    showToast("All essential stocks are already optimal!");
  }
});

function renderNetwork() {
  const grid = document.getElementById("hubCardsGrid");
  const ctxKey = regionSelect.value;
  grid.innerHTML = Object.entries(state.facilities)
    .map(([facName, meds]) => {
      const evals = meds.map((m) => evaluateMedicine(m, ctxKey));
      const crits = evals.filter((e) => e.status === "critical").length;
      return `
      <div class="hub-card">
        <h3>${sanitizeText(facName)}</h3>
        <p class="panel-sub">${meds.length} tracked essential drugs • Resilience: <strong>${calculateResilienceScore(evals)}%</strong></p>
        <div style="margin-top:0.65rem;">
          <span class="badge ${crits > 0 ? "critical" : "optimal"}">${crits > 0 ? crits + " Critical Deficit" : "Surplus / Healthy Hub"}</span>
        </div>
      </div>
    `;
    })
    .join("");
}

function renderAudit() {
  const ul = document.getElementById("auditList");
  ul.innerHTML = state.audit.map((entry) => `<li>${sanitizeText(entry)}</li>`).join("");
}

function renderAll() {
  const clinic = clinicSelect.value;
  const ctxKey = regionSelect.value;
  const profile = CONTEXT_PROFILES[ctxKey];
  const list = state.facilities[clinic] || [];
  const evaluated = list.map((m) => evaluateMedicine(m, ctxKey));
  lastEvaluated = evaluated;

  const critNum = evaluated.filter((i) => i.status === "critical").length;
  const warnNum = evaluated.filter((i) => i.status === "warning").length;
  const optNum = evaluated.filter((i) => i.status === "optimal").length;
  const resScore = calculateResilienceScore(evaluated);

  document.getElementById("contextBadge").textContent = profile.label;
  document.getElementById("criticalCount").textContent = critNum;
  document.getElementById("warningCount").textContent = warnNum;
  document.getElementById("optimalCount").textContent = optNum;
  document.getElementById("resilienceScore").textContent = `${resScore}%`;
  document.getElementById("resilienceBar").style.width = `${resScore}%`;
  document.getElementById("contextNote").textContent = profile.note;

  // Update Live Corridor Map Node Color & Status
  const nodeCircle = document.getElementById("targetNodeCircle");
  const corridorStatus = document.getElementById("corridorStatus");
  if (nodeCircle && corridorStatus) {
    nodeCircle.setAttribute("fill", critNum > 0 ? "#dc2626" : warnNum > 0 ? "#d97706" : "#059669");
    corridorStatus.textContent = critNum > 0
      ? `ALERT: ${critNum} critical medicine(s) queued for 3h lateral CHC van transfer.`
      : `NOMINAL: All supply routes green within ${profile.leadTimeDays}-day lead window.`;
  }

  inventoryBody.innerHTML = evaluated
    .map((m) => {
      const pct = Math.min(100, Math.round((m.daysLeft / 14) * 100));
      const fillCol = m.status === "critical" ? "#dc2626" : m.status === "warning" ? "#d97706" : "#059669";
      return `
      <tr>
        <td><strong>${sanitizeText(m.name)}</strong>${m.coldChain ? " ❄️" : ""}</td>
        <td><strong>${m.stock}</strong> <span style="color:var(--muted);font-size:0.75rem;">(ROP ${Math.ceil(m.adjustedDaily * m.reorderPointDays)})</span></td>
        <td>${m.adjustedDaily}/d</td>
        <td>
          <strong>${m.daysLeft}d</strong>
          <div class="runway-bar"><div class="runway-fill" style="width:${pct}%;background:${fillCol};"></div></div>
        </td>
        <td><span class="badge ${m.status}">${m.status.toUpperCase()}</span></td>
        <td>
          ${
            m.status === "critical"
              ? `<button type="button" class="btn btn-pull" onclick="pullLateralStock(${m.id})">Pull CHC Stock</button>`
              : `<span style="color:var(--muted);font-size:0.8rem;">${sanitizeText(m.action)}</span>`
          }
        </td>
      </tr>
    `;
    })
    .join("");

  drawChart(evaluated);
  renderNetwork();
  renderAudit();
}

clinicSelect.addEventListener("change", () => {
  renderAll();
  logAudit(`Switched active facility view to ${clinicSelect.value}.`);
});

regionSelect.addEventListener("change", () => {
  renderAll();
  const ctxKey = regionSelect.value;
  const evaluated = state.facilities[clinicSelect.value].map((i) => evaluateMedicine(i, ctxKey));
  logAudit(`Applied supply scenario: ${CONTEXT_PROFILES[ctxKey].label}.`);
  appendMessage(generateAssistantReply("triage", evaluated, ctxKey), "ai");
});

document.getElementById("simulateDayBtn").addEventListener("click", () => {
  const clinic = clinicSelect.value;
  const ctxKey = regionSelect.value;
  state.facilities[clinic] = state.facilities[clinic].map((item) => {
    const evalItem = evaluateMedicine(item, ctxKey);
    return { ...item, stock: Math.max(0, Math.round(item.stock - evalItem.adjustedDaily)) };
  });
  saveState();
  renderAll();
  logAudit(`Simulated +24h dispensing at ${clinic}.`);
  showToast("Simulated 24h clinic dispensing.");
});

document.getElementById("exportOrderBtn").addEventListener("click", () => {
  const clinic = clinicSelect.value;
  const ctxKey = regionSelect.value;
  const evaluated = state.facilities[clinic].map((i) => evaluateMedicine(i, ctxKey)).filter((m) => m.status !== "optimal");
  const rows = [
    ["Facility", "Medicine", "Current Stock", "Adjusted Burn", "Days Left", "Status", "Order Qty"],
    ...evaluated.map((m) => [clinic, m.name, m.stock, m.adjustedDaily, m.daysLeft, m.status.toUpperCase(), m.recommendedOrderQty])
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  link.download = `MedGuard_Indent_${clinic}_${ctxKey}.csv`;
  link.click();
  logAudit(`Exported District Procurement Indent (${evaluated.length} items) for ${clinic}.`);
  showToast("District Procurement Indent (.CSV) downloaded.");
});

document.getElementById("resetDataBtn").addEventListener("click", () => {
  state.facilities = structuredClone(DEFAULT_FACILITIES);
  saveState();
  renderAll();
  logAudit("Reset all facility inventories to baseline levels.");
  showToast("Baseline inventory restored.");
});

document.getElementById("addMedForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const clinic = clinicSelect.value;
  const name = document.getElementById("medName").value.trim();
  const stock = Number(document.getElementById("medStock").value);
  const dailyUsage = Number(document.getElementById("medDaily").value);
  const criticality = Number(document.getElementById("medCriticality").value);
  if (!name || stock < 0 || dailyUsage <= 0) return;

  const list = state.facilities[clinic];
  const existing = list.find((m) => m.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.stock = stock;
    existing.dailyUsage = dailyUsage;
    existing.criticality = criticality;
  } else {
    list.push({ id: Date.now(), name, stock, dailyUsage, criticality, coldChain: false });
  }
  saveState();
  e.target.reset();
  renderAll();
  logAudit(`Updated stock for ${name} (${stock} units) at ${clinic}.`);
  showToast(`Saved ${name}`);
});

document.getElementById("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const query = input.value.trim();
  if (!query) return;
  appendMessage(query, "user");
  input.value = "";
  const ctxKey = regionSelect.value;
  const evaluated = state.facilities[clinicSelect.value].map((i) => evaluateMedicine(i, ctxKey));
  appendMessage(generateAssistantReply(query, evaluated, ctxKey), "ai");
});

document.querySelectorAll(".pill-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const prompt = btn.getAttribute("data-prompt");
    appendMessage(prompt, "user");
    const ctxKey = regionSelect.value;
    const evaluated = state.facilities[clinicSelect.value].map((i) => evaluateMedicine(i, ctxKey));
    appendMessage(generateAssistantReply(prompt, evaluated, ctxKey), "ai");
  });
});

renderAll();
appendMessage("MedGuard AI Enterprise Command ready. Hover over the trajectory chart or click 'Auto-Resolve Stockouts' to optimize district supply.", "ai");
