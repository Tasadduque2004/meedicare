const assert = require("assert");
const { evaluateMedicine, generateAssistantReply, sanitizeText } = require("./engine.js");

// Test 1: Critical detection under monsoon surge
const ors = evaluateMedicine({ name: "ORS", stock: 100, dailyUsage: 40, criticality: 1.5 }, "rural_monsoon");
assert.strictEqual(ors.adjustedDaily, 54);
assert.strictEqual(ors.status, "critical");

// Test 2: Optimal stock under normal conditions
const para = evaluateMedicine({ name: "Paracetamol", stock: 1000, dailyUsage: 50, criticality: 1.0 }, "urban_peri");
assert.strictEqual(para.status, "optimal");

// Test 3: Procurement order generation
const reply = generateAssistantReply("Generate district restock order", [ors, para], "rural_monsoon");
assert.ok(reply.includes("ORS"));
assert.ok(!reply.includes("Paracetamol"));

// Test 4: XSS Sanitization
assert.strictEqual(sanitizeText("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;/script&gt;");

console.log("All MedGuard AI unit tests passed successfully!");
