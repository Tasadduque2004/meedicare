from typing import List, Dict, Any
from forecaster import CONTEXT_PROFILES, evaluate_medicine_record


def compute_lateral_transfers(all_records: List[Dict[str, Any]], context_key: str) -> List[Dict[str, Any]]:
    """Finds optimal peer-to-peer transfers from surplus clinics to deficit clinics."""
    evaluated = [evaluate_medicine_record(r, context_key) for r in all_records]
    deficits = [m for m in evaluated if m["status"] == "critical"]
    surpluses = [m for m in evaluated if m["days_left"] >= 14.0]

    proposals = []
    for d in deficits:
        donor = next((s for s in surpluses if s["name"] == d["name"] and s["clinic_id"] != d["clinic_id"]), None)
        if donor:
            transfer_qty = min(
                math_ceil(d["adjusted_burn"] * 5),
                max(1, int(donor["stock"] - donor["reorder_point_units"]))
            )
            if transfer_qty > 0:
                proposals.append({
                    "medicine": d["name"],
                    "from_clinic": donor["clinic_id"],
                    "to_clinic": d["clinic_id"],
                    "units": transfer_qty,
                    "eta_hours": 3 if not d["cold_chain"] else 5,
                    "cold_chain_van": d["cold_chain"],
                    "reason": f"Prevents stockout in {d['days_left']}d while district order is in transit."
                })
    return proposals


def math_ceil(val: float) -> int:
    return int(-(-val // 1))


def answer_supply_query(query: str, evaluated_list: List[Dict[str, Any]], context_key: str) -> str:
    """Context-aware clinical & logistics assistant."""
    ctx = CONTEXT_PROFILES.get(context_key, CONTEXT_PROFILES["urban_peri"])
    q = (query or "").lower()
    critical = [m for m in evaluated_list if m["status"] == "critical"]
    warning = [m for m in evaluated_list if m["status"] == "warning"]

    if any(k in q for k in ["outbreak", "surge", "what if", "stress"]):
        lines = []
        for m in evaluated_list:
            surge_burn = round(m["adjusted_burn"] * 1.5, 1)
            surge_days = round(m["stock"] / surge_burn, 1)
            lines.append(f"• {m['name']}: {m['days_left']}d -> {surge_days}d under +50% outbreak spike")
        return f"Outbreak Stress-Test (+50% Acute Demand in {ctx['label']}):\n" + "\n".join(lines)

    if any(k in q for k in ["order", "restock", "procurement", "indent"]):
        targets = critical + warning
        if not targets:
            return f"All essential stocks exceed Z-score safety thresholds for {ctx['label']}."
        lines = [
            f"{i+1}. {m['name']}: Order {m['recommended_order']} units (Stock: {m['stock']}, ROP: {m['reorder_point_units']}, Runway: {m['days_left']}d)"
            for i, m in enumerate(targets)
        ]
        return f"District Procurement Indent [{ctx['label']}]:\n" + "\n".join(lines)

    if any(k in q for k in ["cold", "transit", "chain", "ilr"]):
        cold = [m for m in evaluated_list if m["cold_chain"]]
        cold_str = ", ".join(f"{c['name']} ({c['days_left']}d left)" for c in cold) or "None"
        return (
            f"Cold-Chain & Transit Risk Audit ({ctx['label']}):\n"
            f"• Supply Context: {ctx['note']}\n"
            f"• Cold-Chain Biologics: {cold_str}\n"
            f"• Protocol: Dispatch ILR-equipped carrier for any cold-chain item below {ctx['lead_time_days'] + 2}d runway."
        )

    matched = next((m for m in evaluated_list if m["name"].lower().split()[0] in q), None)
    if matched:
        return (
            f"Statistical & Clinical Brief — {matched['name']}:\n"
            f"• Current Stock: {matched['stock']} units | Runway: {matched['days_left']} days ({matched['status'].upper()})\n"
            f"• Holt Forecast Burn: {matched['adjusted_burn']} u/day (Trend: {matched['trend']:+.2f}/d)\n"
            f"• Z-Score Safety Stock: {matched['safety_stock']} units | Reorder Point: {matched['reorder_point_units']} units\n"
            f"• Action: {matched['action']}\n"
            f"• Therapeutic Substitute: {matched['substitute']}"
        )

    if not critical and not warning:
        return f"Status Optimal ({ctx['label']}): All {len(evaluated_list)} essential medicines are above dynamic reorder points."

    crit_str = ", ".join(f"{c['name']} ({c['days_left']}d)" for c in critical) or "None"
    warn_str = ", ".join(f"{w['name']} ({w['days_left']}d)" for w in warning) or "None"
    return (
        f"Triage Command Summary [{ctx['label']}]:\n"
        f"• CRITICAL ({len(critical)}): {crit_str}\n"
        f"• WARNING ({len(warning)}): {warn_str}\n"
        f"• Next Step: Execute lateral stock transfer from surplus CHC hubs immediately for critical items."
    )
