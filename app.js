const STORAGE_KEY = "medguard_inventory_v2";

const DEFAULT_INVENTORY = [
  { id: 1, name: "ORS Sachets (WHO Formula)", stock: 140, dailyUsage: 45, criticality: 1.5, coldChain: false, substitute: "Zinc + Homemade Sugar-Salt Solution (temporary)" },
  { id: 2, name: "Amoxicillin 250mg Suspension", stock: 38, dailyUsage: 12, criticality: 1.5, coldChain: false, substitute: "Azithromycin Pediatric Suspension" },
  { id: 3, name: "Oxytocin 10 IU Injection", stock: 22, dailyUsage: 4, criticality: 1.5, coldChain: true, substitute: "Misoprostol 600mcg Oral (PPH Protocol)" },
  { id: 4, name: "Paracetamol 500mg Tablets", stock: 950, dailyUsage: 80, criticality: 1.0, coldChain: false, substitute: "Ibuprofen 400mg (non-dengue cases)" },
  { id: 5, name: "Insulin Human Regular", stock: 18, dailyUsage: 3, criticality: 1.5, coldChain: true, substitute: "Refer to District Hospital Cold-Chain Unit" }
];

let inventory = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || structuredClone(DEFAULT_INVENTORY);

const regionSelect = document.getElementById("regionSelect");
const inventoryBody = document.getElementById("inventoryBody");
const chatLog = document.getElementById("chatLog");
const canvas = document.getElementById("forecastCanvas");

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(inventory));
}

function appendMessage(text, sender) {
  const div = document.createElement("div");
  div.className = `msg ${sender}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function drawTrajectoryChart(evaluated) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padL = 44, padR = 20, padT = 18, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // Grid & Axes
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = "#64748b";
    ctx.font = "11px system-ui";
    ctx.fillText(`${100 - i * 25}%`, 6, y + 4);
  }

  for (let d = 0; d <= 14; d += 2) {
    const x = padL + (plotW / 14) * d;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px system-ui";
    ctx.fillText(`D${d}`, x - 7, h - 8);
  }

  // Plot normalized % remaining runway for top 4 most urgent items
  const focusItems = [...evaluated].sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
  focusItems.forEach((item, idx) => {
    const maxVal = Math.max(1, item.trajectory[0]);
    ctx.strokeStyle = item.status === "critical" ? "#c81e1e" : item.status === "warning" ? "#d97706" : "#0b6e4f";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    item.trajectory.forEach((val, day) => {
      const x = padL + (plotW / 14) * day;
      const y = padT + plotH - (val / maxVal) * plotH;
      if (day === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Label near start
    const labelY = padT + 14 + idx * 15;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = "bold 11px system-ui";
    ctx.fillText(`● ${item.name.split(" ")[0]} (${item.daysLeft}d)`, padL + 10, labelY);
  });
}

function renderHubs() {
  const hubList = document.getElementById("hubList");
  hubList.innerHTML = NEARBY_HUBS.map(
    (h) => `
    <div class="hub-item">
      <div>
        <strong>${sanitizeText(h.name)}</strong>
        <span>Surplus: ${sanitizeText(h.surplus)}</span>
      </div>
      <span class="badge optimal">ETA ${sanitizeText(h.eta)}</span>
    </div>
  `
  ).join("");
}

window.pullLateralStock = function (id) {
  const ctxKey = regionSelect.value;
  const item = inventory.find((m) => m.id === id);
  if (!item) return;
  const evalItem = evaluateMedicine(item, ctxKey);
  const transferQty = Math.ceil(evalItem.adjustedDaily * 5);
  item.stock += transferQty;
  saveState();
  render();
  appendMessage(
    `Lateral Transfer Dispatched: +${transferQty} units of ${item.name} pulled from Block CHC Rampur (ETA 3 hrs). New stock: ${item.stock} units.`,
    "ai"
  );
};

function render() {
  const ctxKey = regionSelect.value;
  const ctxProfile = CONTEXT_PROFILES[ctxKey];
  const evaluated = inventory.map((item) => evaluateMedicine(item, ctxKey));

  document.getElementById("criticalCount").textContent = evaluated.filter((i) => i.status === "critical").length;
  document.getElementById("warningCount").textContent = evaluated.filter((i) => i.status === "warning").length;
  document.getElementById("optimalCount").textContent = evaluated.filter((i) => i.status === "optimal").length;
  document.getElementById("resilienceScore").textContent = `${calculateResilienceScore(evaluated)}%`;
  document.getElementById("contextNote").textContent = ctxProfile.note;

  inventoryBody.innerHTML = evaluated
    .map(
      (m) => `
    <tr>
      <td><strong>${sanitizeText(m.name)}</strong>${m.coldChain ? " ❄️" : ""}</td>
      <td>${m.stock}</td>
      <td>${m.adjustedDaily}/d</td>
      <td><strong>${m.daysLeft}d</strong></td>
      <td><span class="badge ${m.status}">${m.status.toUpperCase()}</span></td>
      <td>
        ${
          m.status === "critical"
            ? `<button type="button" class="btn mini" onclick="pullLateralStock(${m.id})">Pull Emergency Stock</button>`
            : sanitizeText(m.action)
        }
      </td>
    </tr>
  `
    )
    .join("");

  drawTrajectoryChart(evaluated);
}

regionSelect.addEventListener("change", () => {
  render();
  const ctxKey = regionSelect.value;
  const evaluated = inventory.map((i) => evaluateMedicine(i, ctxKey));
  appendMessage(`Switched context to ${CONTEXT_PROFILES[ctxKey].label}. Recalculated stock runways.`, "ai");
  appendMessage(generateAssistantReply("triage", evaluated, ctxKey), "ai");
});

document.getElementById("simulateDayBtn").addEventListener("click", () => {
  const ctxKey = regionSelect.value;
  inventory = inventory.map((item) => {
    const evalItem = evaluateMedicine(item, ctxKey);
    return { ...item, stock: Math.max(0, Math.round(item.stock - evalItem.adjustedDaily)) };
  });
  saveState();
  render();
  appendMessage("Simulated +24 hours of clinic dispensing. Updated depletion curves.", "ai");
});

document.getElementById("exportOrderBtn").addEventListener("click", () => {
  const ctxKey = regionSelect.value;
  const evaluated = inventory.map((i) => evaluateMedicine(i, ctxKey)).filter((m) => m.status !== "optimal");
  const rows = [
    ["Medicine", "Current Stock", "Adjusted Daily Burn", "Days Left", "Risk Status", "Recommended Order Qty"],
    ...evaluated.map((m) => [m.name, m.stock, m.adjustedDaily, m.daysLeft, m.status.toUpperCase(), m.recommendedOrderQty])
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `MedGuard_District_Order_${ctxKey}.csv`;
  link.click();
  appendMessage(`Exported District Procurement Indent (${evaluated.length} priority items) as CSV.`, "ai");
});

document.getElementById("resetDataBtn").addEventListener("click", () => {
  inventory = structuredClone(DEFAULT_INVENTORY);
  saveState();
  render();
  appendMessage("Demo inventory reset to baseline PHC stock levels.", "ai");
});

document.getElementById("addMedForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("medName").value.trim();
  const stock = Number(document.getElementById("medStock").value);
  const dailyUsage = Number(document.getElementById("medDaily").value);
  const criticality = Number(document.getElementById("medCriticality").value);
  if (!name || stock < 0 || dailyUsage <= 0) return;

  const existing = inventory.find((m) => m.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.stock = stock;
    existing.dailyUsage = dailyUsage;
    existing.criticality = criticality;
  } else {
    inventory.push({ id: Date.now(), name, stock, dailyUsage, criticality, coldChain: false });
  }
  saveState();
  e.target.reset();
  render();
});

document.getElementById("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const query = input.value.trim();
  if (!query) return;
  appendMessage(query, "user");
  input.value = "";

  const ctxKey = regionSelect.value;
  const evaluated = inventory.map((i) => evaluateMedicine(i, ctxKey));
  appendMessage(generateAssistantReply(query, evaluated, ctxKey), "ai");
});

document.querySelectorAll(".chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const prompt = btn.getAttribute("data-prompt");
    appendMessage(prompt, "user");
    const ctxKey = regionSelect.value;
    const evaluated = inventory.map((i) => evaluateMedicine(i, ctxKey));
    appendMessage(generateAssistantReply(prompt, evaluated, ctxKey), "ai");
  });
});

renderHubs();
render();
appendMessage("MedGuard AI Pro ready. Monitoring last-mile burn rates, 14-day depletion curves, and CHC lateral transfer hubs.", "ai");
