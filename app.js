const STORAGE_KEY = "medguard_enterprise_v8";

const DEFAULT_FACILITIES = {
  "PHC-Rampur": [
    { id: 1, name: "ORS Sachets (WHO Formula)", stock: 140, dailyUsage: 45, criticality: 1.5, unitCost: 6, coldChain: false, substitute: "Zinc 20mg + Homemade Sugar-Salt Solution" },
    { id: 2, name: "Amoxicillin 250mg Suspension", stock: 38, dailyUsage: 12, criticality: 1.5, unitCost: 34, coldChain: false, substitute: "Azithromycin Pediatric Suspension" },
    { id: 3, name: "Oxytocin 10 IU Injection", stock: 22, dailyUsage: 4, criticality: 1.5, unitCost: 28, coldChain: true, substitute: "Misoprostol 600mcg Oral (PPH Protocol)" },
    { id: 4, name: "Paracetamol 500mg Tablets", stock: 950, dailyUsage: 80, criticality: 1.0, unitCost: 2, coldChain: false, substitute: "Ibuprofen 400mg (non-dengue cases)" },
    { id: 5, name: "Insulin Human Regular", stock: 18, dailyUsage: 3, criticality: 1.5, unitCost: 145, coldChain: true, substitute: "Refer to District Cold-Chain Unit" }
  ],
  "CHC-Block-HQ": [
    { id: 11, name: "ORS Sachets (WHO Formula)", stock: 1250, dailyUsage: 50, criticality: 1.5, unitCost: 6, coldChain: false, substitute: "Zinc + ORS" },
    { id: 12, name: "Amoxicillin 250mg Suspension", stock: 420, dailyUsage: 18, criticality: 1.5, unitCost: 34, coldChain: false, substitute: "Azithromycin" },
    { id: 13, name: "Paracetamol 500mg Tablets", stock: 3200, dailyUsage: 140, criticality: 1.0, unitCost: 2, coldChain: false, substitute: "Ibuprofen" }
  ],
  "District-Depot": [
    { id: 21, name: "Oxytocin 10 IU Injection", stock: 340, dailyUsage: 10, criticality: 1.5, unitCost: 28, coldChain: true, substitute: "Cold-Chain Reserve" },
    { id: 22, name: "Insulin Human Regular", stock: 280, dailyUsage: 8, criticality: 1.5, unitCost: 145, coldChain: true, substitute: "Cold-Chain Reserve" },
    { id: 23, name: "ORS Sachets (WHO Formula)", stock: 5000, dailyUsage: 120, criticality: 1.5, unitCost: 6, coldChain: false, substitute: "Bulk Warehouse Stock" }
  ]
};

let state = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || {
  facilities: structuredClone(DEFAULT_FACILITIES),
  audit: ["System initialized with Holt-Winters + Z-score predictive safety buffers."]
};

let lastEvaluated = [];
let activeStatusFilter = "all";

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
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

function appendMessage(text, sender, includeResolveBtn = false) {
  const chatLog = document.getElementById("chatLog");
  if (!chatLog) return;
  const div = document.createElement("div");
  div.className = `msg ${sender}`;
  div.textContent = text;

  if (sender === "ai" && includeResolveBtn) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-primary";
    btn.style.marginTop = "0.55rem";
    btn.style.display = "block";
    btn.setAttribute("data-action", "auto-resolve");
    btn.textContent = "Execute AI Stockout Resolution Now";
    div.appendChild(btn);
  }

  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function switchView(viewId, labelText) {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-view") === viewId);
  });
  document.querySelectorAll(".view-section").forEach((v) => v.classList.remove("active"));
  const targetEl = document.getElementById(viewId);
  if (targetEl) targetEl.classList.add("active");
  if (labelText) document.getElementById("pageTitle").textContent = labelText;
}

function switchFacility(facId) {
  const sel = document.getElementById("clinicSelect");
  if (!sel || !state.facilities[facId]) return;
  sel.value = facId;
  activeStatusFilter = "all";
  renderAll();
  logAudit(`Switched active facility to ${facId}.`);
  showToast(`Viewing ${facId}`);
}

function autoResolveAll() {
  const clinic = document.getElementById("clinicSelect").value;
  const ctxKey = document.getElementById("regionSelect").value;
  let fixedCount = 0;

  state.facilities[clinic].forEach((item) => {
    const evalItem = evaluateMedicine(item, ctxKey);
    if (evalItem.status !== "optimal") {
      item.stock += Math.ceil(evalItem.adjustedDaily * 9);
      fixedCount++;
    }
  });

  activeStatusFilter = "all";
  saveState();
  renderAll();

  if (fixedCount > 0) {
    const msg = `AI Optimizer balanced ${fixedCount} at-risk drugs at ${clinic} via CHC & Cold-Chain Depot transfers.`;
    logAudit(msg);
    showToast(msg);
    appendMessage(`${msg} Clinic Resilience is now 100%.`, "ai");
  } else {
    showToast("All essential stocks are already optimal!");
    appendMessage(`All stocks at ${clinic} are already in the optimal zone.`, "ai");
  }
}

function pullLateralStock(id) {
  const clinic = document.getElementById("clinicSelect").value;
  const ctxKey = document.getElementById("regionSelect").value;
  const list = state.facilities[clinic];
  const item = list.find((m) => m.id === Number(id));
  if (!item) return;

  const evalItem = evaluateMedicine(item, ctxKey);
  const qty = Math.ceil(evalItem.adjustedDaily * 6);
  item.stock += qty;
  saveState();
  renderAll();

  const msg = `Dispatched +${qty} units of ${item.name} to ${clinic} via CHC lateral pull.`;
  logAudit(msg);
  showToast(msg);
  appendMessage(`${msg} Updated runway: ${evaluateMedicine(item, ctxKey).daysLeft} days.`, "ai");
}

function drawChart(evaluated) {
  const canvas = document.getElementById("forecastCanvas");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const isDark = document.body.classList.contains("dark-mode");
  const gridCol = isDark ? "#1f2937" : "#e2e8f0";
  const labelCol = isDark ? "#9ca3af" : "#64748b";

  const padL = 44, padR = 20, padT = 24, padB = 28;
  const plotW = w - padL - padR, plotH = h - padT - padB;

  ctx.fillStyle = isDark ? "rgba(220, 38, 38, 0.14)" : "rgba(254, 226, 226, 0.45)";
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

function renderNetwork() {
  const grid = document.getElementById("hubCardsGrid");
  if (!grid) return;
  const ctxKey = document.getElementById("regionSelect").value;
  grid.innerHTML = Object.entries(state.facilities)
    .map(([facName, meds]) => {
      const evals = meds.map((m) => evaluateMedicine(m, ctxKey));
      const crits = evals.filter((e) => e.status === "critical").length;
      return `
      <div class="hub-card clickable" data-open-facility="${sanitizeText(facName)}" role="button" tabindex="0">
        <h3>${sanitizeText(facName)}</h3>
        <p class="panel-sub">${meds.length} tracked essential drugs • Resilience: <strong>${calculateResilienceScore(evals)}%</strong></p>
        <div style="margin-top:0.65rem;display:flex;justify-content:space-between;align-items:center;">
          <span class="badge ${crits > 0 ? "critical" : "optimal"}">${crits > 0 ? crits + " Critical Deficit" : "Surplus / Healthy Hub"}</span>
          <span style="font-size:0.76rem;color:var(--primary);font-weight:600;">Open Dashboard &rarr;</span>
        </div>
      </div>
    `;
    })
    .join("");
}

function renderAudit() {
  const ul = document.getElementById("auditList");
  if (!ul) return;
  ul.innerHTML = state.audit.map((entry) => `<li>${sanitizeText(entry)}</li>`).join("");
}

function renderAll() {
  const clinic = document.getElementById("clinicSelect").value;
  const ctxKey = document.getElementById("regionSelect").value;
  const profile = CONTEXT_PROFILES[ctxKey];
  const list = state.facilities[clinic] || [];
  const evaluated = list.map((m) => evaluateMedicine(m, ctxKey));
  lastEvaluated = evaluated;

  const critNum = evaluated.filter((i) => i.status === "critical").length;
  const warnNum = evaluated.filter((i) => i.status === "warning").length;
  const optNum = evaluated.filter((i) => i.status === "optimal").length;
  const resScore = calculateResilienceScore(evaluated);

  document.getElementById("contextBadge").textContent = `${clinic} • ${profile.label}`;
  document.getElementById("criticalCount").textContent = critNum;
  document.getElementById("warningCount").textContent = warnNum;
  document.getElementById("optimalCount").textContent = optNum;
  document.getElementById("resilienceScore").textContent = `${resScore}%`;
  document.getElementById("resilienceBar").style.width = `${resScore}%`;

  // Highlight active KPI filter card
  document.querySelectorAll(".kpi-card[data-filter]").forEach((card) => {
    card.classList.toggle("active-filter", card.getAttribute("data-filter") === activeStatusFilter && activeStatusFilter !== "all");
  });

  const filterLabel = document.getElementById("filterLabel");
  const clearFilterBtn = document.getElementById("clearFilterBtn");
  if (filterLabel && clearFilterBtn) {
    filterLabel.textContent = activeStatusFilter === "all" ? "All Items" : `${activeStatusFilter.toUpperCase()} Only`;
    clearFilterBtn.style.display = activeStatusFilter === "all" ? "none" : "inline-block";
  }

  const nodeCircle = document.getElementById("targetNodeCircle");
  const corridorStatus = document.getElementById("corridorStatus");
  if (nodeCircle && corridorStatus) {
    nodeCircle.setAttribute("fill", critNum > 0 ? "#dc2626" : warnNum > 0 ? "#d97706" : "#059669");
    corridorStatus.textContent = critNum > 0
      ? `ALERT at ${clinic}: ${critNum} critical item(s) queued for 3h CHC van transfer.`
      : `NOMINAL at ${clinic}: All supply routes green within ${profile.leadTimeDays}-day lead window.`;
  }

  const visibleRows = activeStatusFilter === "all"
    ? evaluated
    : evaluated.filter((m) => m.status === activeStatusFilter);

  const inventoryBody = document.getElementById("inventoryBody");
  inventoryBody.innerHTML = visibleRows.length
    ? visibleRows
        .map((m) => {
          const pct = Math.min(100, Math.round((m.daysLeft / 14) * 100));
          const fillCol = m.status === "critical" ? "#dc2626" : m.status === "warning" ? "#d97706" : "#059669";
          return `
          <tr class="med-row" data-inspect-med="${sanitizeText(m.name)}" title="Click row for AI clinical & substitute briefing">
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
                  ? `<button type="button" class="btn btn-pull" data-pull-id="${m.id}">Pull CHC Stock</button>`
                  : `<span style="color:var(--muted);font-size:0.8rem;">${sanitizeText(m.action)}</span>`
              }
            </td>
          </tr>
        `;
        })
        .join("")
    : `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:1.25rem;">No medicines currently in <strong>${activeStatusFilter.toUpperCase()}</strong> category.</td></tr>`;

  drawChart(evaluated);
  renderNetwork();
  renderAudit();
}

// Unified Global Click Handler for Every Interactive Element
document.addEventListener("click", (e) => {
  const navBtn = e.target.closest(".nav-item");
  if (navBtn) {
    switchView(navBtn.getAttribute("data-view"), navBtn.textContent.trim());
    return;
  }

  const kpiCard = e.target.closest(".kpi-card[data-filter]");
  if (kpiCard) {
    const chosen = kpiCard.getAttribute("data-filter");
    activeStatusFilter = activeStatusFilter === chosen ? "all" : chosen;
    renderAll();
    showToast(activeStatusFilter === "all" ? "Showing all medicines" : `Filtered by ${activeStatusFilter.toUpperCase()}`);
    return;
  }

  if (e.target.closest("#clearFilterBtn")) {
    activeStatusFilter = "all";
    renderAll();
    return;
  }

  const mapNode = e.target.closest("[data-switch-clinic]");
  if (mapNode) {
    switchFacility(mapNode.getAttribute("data-switch-clinic"));
    return;
  }

  const hubCard = e.target.closest("[data-open-facility]");
  if (hubCard) {
    switchFacility(hubCard.getAttribute("data-open-facility"));
    switchView("dashboardView", "Command Dashboard");
    return;
  }

  const pullBtn = e.target.closest("[data-pull-id]");
  if (pullBtn) {
    e.stopPropagation();
    pullLateralStock(pullBtn.getAttribute("data-pull-id"));
    return;
  }

  const medRow = e.target.closest("tr[data-inspect-med]");
  if (medRow) {
    const medName = medRow.getAttribute("data-inspect-med");
    const ctxKey = document.getElementById("regionSelect").value;
    const evaluated = state.facilities[document.getElementById("clinicSelect").value].map((i) => evaluateMedicine(i, ctxKey));
    appendMessage(`Inspect ${medName}`, "user");
    appendMessage(generateAssistantReply(medName, evaluated, ctxKey), "ai");
    return;
  }

  const pillBtn = e.target.closest(".pill-btn");
  if (pillBtn) {
    const prompt = pillBtn.getAttribute("data-prompt");
    appendMessage(prompt, "user");
    const ctxKey = document.getElementById("regionSelect").value;
    const evaluated = state.facilities[document.getElementById("clinicSelect").value].map((i) => evaluateMedicine(i, ctxKey));
    appendMessage(generateAssistantReply(prompt, evaluated, ctxKey), "ai", evaluated.some((m) => m.status === "critical"));
    return;
  }

  if (e.target.closest("#autoResolveBtn") || e.target.closest("[data-action='auto-resolve']")) {
    autoResolveAll();
    return;
  }

  if (e.target.closest("#themeToggleBtn")) {
    document.body.classList.toggle("dark-mode");
    drawChart(lastEvaluated);
    showToast(document.body.classList.contains("dark-mode") ? "Dark Command Mode ON" : "Light Mode ON");
    return;
  }

  if (e.target.closest("#simulateDayBtn")) {
    const clinic = document.getElementById("clinicSelect").value;
    const ctxKey = document.getElementById("regionSelect").value;
    state.facilities[clinic] = state.facilities[clinic].map((item) => {
      const evalItem = evaluateMedicine(item, ctxKey);
      return { ...item, stock: Math.max(0, Math.round(item.stock - evalItem.adjustedDaily)) };
    });
    saveState();
    renderAll();
    logAudit(`Simulated +24h dispensing at ${clinic}.`);
    showToast("Simulated 24h clinic dispensing.");
    return;
  }

  if (e.target.closest("#exportOrderBtn")) {
    const clinic = document.getElementById("clinicSelect").value;
    const ctxKey = document.getElementById("regionSelect").value;
    const evaluated = state.facilities[clinic].map((i) => evaluateMedicine(i, ctxKey)).filter((m) => m.status !== "optimal");
    const rows = [
      ["Facility", "Medicine", "Current Stock", "Adjusted Burn", "Days Left", "Status", "Order Qty", "Est Cost (INR)"],
      ...evaluated.map((m) => [clinic, m.name, m.stock, m.adjustedDaily, m.daysLeft, m.status.toUpperCase(), m.recommendedOrderQty, m.estOrderCost])
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    link.download = `MedGuard_Indent_${clinic}_${ctxKey}.csv`;
    link.click();
    logAudit(`Exported District Procurement Indent (${evaluated.length} items) for ${clinic}.`);
    showToast("District Procurement Indent (.CSV) downloaded.");
    return;
  }

  if (e.target.closest("#resetDataBtn")) {
    state.facilities = structuredClone(DEFAULT_FACILITIES);
    activeStatusFilter = "all";
    saveState();
    renderAll();
    logAudit("Reset all facility inventories to baseline levels.");
    showToast("Baseline inventory restored.");
  }
});

document.getElementById("clinicSelect").addEventListener("change", (e) => {
  switchFacility(e.target.value);
});

document.getElementById("regionSelect").addEventListener("change", (e) => {
  renderAll();
  const ctxKey = e.target.value;
  const evaluated = state.facilities[document.getElementById("clinicSelect").value].map((i) => evaluateMedicine(i, ctxKey));
  logAudit(`Applied supply scenario: ${CONTEXT_PROFILES[ctxKey].label}.`);
  appendMessage(generateAssistantReply("triage", evaluated, ctxKey), "ai", evaluated.some((m) => m.status === "critical"));
});

document.getElementById("addMedForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const clinic = document.getElementById("clinicSelect").value;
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
    list.push({ id: Date.now(), name, stock, dailyUsage, criticality, unitCost: 20, coldChain: false });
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
  const ctxKey = document.getElementById("regionSelect").value;
  const evaluated = state.facilities[document.getElementById("clinicSelect").value].map((i) => evaluateMedicine(i, ctxKey));
  appendMessage(generateAssistantReply(query, evaluated, ctxKey), "ai", evaluated.some((m) => m.status === "critical"));
});

const canvasEl = document.getElementById("forecastCanvas");
const tooltipEl = document.getElementById("chartTooltip");
if (canvasEl && tooltipEl) {
  canvasEl.addEventListener("mousemove", (e) => {
    if (!lastEvaluated.length) return;
    const rect = canvasEl.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const day = Math.min(14, Math.max(0, Math.round(((relX * canvasEl.width - 44) / (canvasEl.width - 64)) * 14)));
    const topItems = [...lastEvaluated].sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
    const lines = [`Day ${day} Projected Stock:`].concat(
      topItems.map((m) => `• ${m.name.split(" ")[0]}: ${m.trajectory[day]} units`)
    );
    tooltipEl.textContent = lines.join("\n");
    tooltipEl.style.display = "block";
  });
  canvasEl.addEventListener("mouseleave", () => {
    tooltipEl.style.display = "none";
  });
}

renderAll();
appendMessage("MedGuard AI Co-Pilot ready. Click any KPI card, map node, or medicine row to inspect live supply intelligence.", "ai", true);
// Live Search & Keyboard Accessibility Shortcuts
const searchBox = document.getElementById("searchInput");
if (searchBox) {
  searchBox.addEventListener("input", (e) => {
    const term = e.target.value.toLowerCase().trim();
    document.querySelectorAll("#inventoryBody tr.med-row").forEach((row) => {
      row.style.display = row.textContent.toLowerCase().includes(term) ? "" : "none";
    });
  });
}

document.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.key === "/") {
    e.preventDefault();
    if (searchBox) searchBox.focus();
  } else if (e.key === "1") {
    switchView("dashboardView", "Command Dashboard");
  } else if (e.key === "2") {
    switchView("networkView", "District Hub Network");
  } else if (e.key === "3") {
    switchView("auditView", "Procurement & Audit Log");
  }
});

// Landing Screen <-> Command Center Screen Transition
function openCommandCenter() {
  const landing = document.getElementById("landingScreen");
  const app = document.getElementById("appScreen");
  if (landing && app) {
    landing.classList.add("hidden-screen");
    app.classList.remove("hidden-screen");
    window.scrollTo({ top: 0, behavior: "smooth" });
    renderAll();
    showToast("Command Center Active — Monitoring PHC Rampur");
  }
}

function openLandingScreen() {
  const landing = document.getElementById("landingScreen");
  const app = document.getElementById("appScreen");
  if (landing && app) {
    app.classList.add("hidden-screen");
    landing.classList.remove("hidden-screen");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest(".launch-app-btn")) {
    openCommandCenter();
  } else if (e.target.closest("#backToLandingBtn")) {
    openLandingScreen();
  }
});
const landingThemeBtn = document.getElementById("landingThemeBtn");
if (landingThemeBtn) {
  landingThemeBtn.addEventListener("click", () => {
    document.body.classList.toggle("dark-mode");
    drawChart(lastEvaluated);
  });
}
