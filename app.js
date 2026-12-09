let inventory = [
  { id: 1, name: "ORS Sachets (WHO Formula)", stock: 140, dailyUsage: 45, criticality: 1.5, coldChain: false, substitute: "Zinc + Homemade Sugar-Salt Solution (temporary)" },
  { id: 2, name: "Amoxicillin 250mg Suspension", stock: 38, dailyUsage: 12, criticality: 1.5, coldChain: false, substitute: "Azithromycin Pediatric Suspension" },
  { id: 3, name: "Oxytocin 10 IU Injection", stock: 22, dailyUsage: 4, criticality: 1.5, coldChain: true, substitute: "Misoprostol 600mcg Oral (PPH Protocol)" },
  { id: 4, name: "Paracetamol 500mg Tablets", stock: 950, dailyUsage: 80, criticality: 1.0, coldChain: false, substitute: "Ibuprofen 400mg (non-dengue cases)" },
  { id: 5, name: "Insulin Human Regular", stock: 18, dailyUsage: 3, criticality: 1.5, coldChain: true, substitute: "Refer to District Hospital Cold-Chain Unit" }
];

const regionSelect = document.getElementById("regionSelect");
const inventoryBody = document.getElementById("inventoryBody");
const chatLog = document.getElementById("chatLog");

function appendMessage(text, sender) {
  const div = document.createElement("div");
  div.className = `msg ${sender}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function render() {
  const ctxKey = regionSelect.value;
  const evaluated = inventory.map((item) => evaluateMedicine(item, ctxKey));

  document.getElementById("criticalCount").textContent = evaluated.filter((i) => i.status === "critical").length;
  document.getElementById("warningCount").textContent = evaluated.filter((i) => i.status === "warning").length;
  document.getElementById("optimalCount").textContent = evaluated.filter((i) => i.status === "optimal").length;

  inventoryBody.innerHTML = evaluated.map((m) => `
    <tr>
      <td><strong>${sanitizeText(m.name)}</strong>${m.coldChain ? " ❄️" : ""}</td>
      <td>${m.stock}</td>
      <td>${m.adjustedDaily}/day</td>
      <td><strong>${m.daysLeft}d</strong></td>
      <td><span class="badge ${m.status}">${m.status.toUpperCase()}</span></td>
      <td>${sanitizeText(m.action)}</td>
    </tr>
  `).join("");
}

regionSelect.addEventListener("change", () => {
  render();
  const ctxKey = regionSelect.value;
  const evaluated = inventory.map((i) => evaluateMedicine(i, ctxKey));
  appendMessage(`Context switched to ${CONTEXT_PROFILES[ctxKey].label}. Re-evaluating stockout thresholds...`, "ai");
  appendMessage(generateAssistantReply("triage", evaluated, ctxKey), "ai");
});

document.getElementById("simulateDayBtn").addEventListener("click", () => {
  const ctxKey = regionSelect.value;
  inventory = inventory.map((item) => {
    const evalItem = evaluateMedicine(item, ctxKey);
    return { ...item, stock: Math.max(0, Math.round(item.stock - evalItem.adjustedDaily)) };
  });
  render();
  appendMessage("Simulated 24 hours of clinic dispensing. Updated stock runways.", "ai");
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

render();
appendMessage("MedGuard AI initialized. Monitoring last-mile clinic inventory against seasonal demand & transit lead times.", "ai");
