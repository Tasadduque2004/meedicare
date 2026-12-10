const assert = require("assert");
const { evaluateMedicine, calculateResilienceScore, generateAssistantReply, sanitizeText } = require("./engine.js");

const ors = evaluateMedicine({ name: "ORS", stock: 100, dailyUsage: 40, criticality: 1.5 }, "rural_monsoon");
assert.strictEqual(ors.adjustedDaily, 54);
assert.strictEqual(ors.status, "critical");
assert.strictEqual(ors.trajectory.length, 15);

const para = evaluateMedicine({ name: "Paracetamol", stock: 1000, dailyUsage: 50, criticality: 1.0 }, "urban_peri");
assert.strictEqual(para.status, "optimal");

const score = calculateResilienceScore([ors, para]);
assert.ok(score > 0 && score < 100);

const surgeReply = generateAssistantReply("Simulate outbreak surge impact", [ors, para], "rural_monsoon");
assert.ok(surgeReply.includes("+50%"));

assert.strictEqual(sanitizeText("<img src=x onerror=alert(1)>"), "&lt;img src=x onerror=alert(1)&gt;");

console.log("All MedGuard AI Pro unit tests passed!");

const { holtForecast, safetyStock, toCsv } = require("./engine.js");
assert.ok(holtForecast([10, 12, 14, 16]) > 16);
assert.strictEqual(safetyStock([5, 5, 5], 5, 1.5), 0);
assert.strictEqual(toCsv([["=1+1", 'a,"b"']]), `"'=1+1","a,""b"""`);
assert.strictEqual(calculateResilienceScore([]), 100);
console.log("Forecast and CSV safety tests passed!");
