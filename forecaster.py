import math
from typing import List, Dict, Any

CONTEXT_PROFILES: Dict[str, Dict[str, Any]] = {
    "rural_monsoon": {
        "label": "Rural PHC — Monsoon Surge",
        "multiplier": 1.35,
        "lead_time_days": 5,
        "service_z": 1.96,  # 97.5% service level
        "note": "Waterborne/vector disease surge (+35% demand) + 5-day road transit buffer."
    },
    "urban_peri": {
        "label": "Peri-Urban CHC — Standard Supply",
        "multiplier": 1.00,
        "lead_time_days": 2,
        "service_z": 1.65,  # 95% service level
        "note": "Baseline consumption + 2-day district warehouse dispatch."
    },
    "remote_hill": {
        "label": "Remote Hill Sub-Center — Cold Chain",
        "multiplier": 1.15,
        "lead_time_days": 6,
        "service_z": 2.33,  # 99% service level for hard-to-reach terrain
        "note": "6-day mountain terrain lead time + ILR cold-chain backup protocol."
    }
}


def holt_linear_forecast(history: List[float], alpha: float = 0.45, beta: float = 0.15) -> Dict[str, float]:
    """Computes level, trend, and standard deviation from historical daily dispensing."""
    if not history:
        return {"forecast": 1.0, "trend": 0.0, "std_dev": 0.5}
    if len(history) == 1:
        return {"forecast": float(history[0]), "trend": 0.0, "std_dev": max(0.5, history[0] * 0.15)}

    level = float(history[0])
    trend = float(history[1] - history[0])
    residuals = []

    for val in history[1:]:
        prev_level = level
        expected = level + trend
        residuals.append(val - expected)
        level = alpha * val + (1 - alpha) * expected
        trend = beta * (level - prev_level) + (1 - beta) * trend

    forecast = max(1.0, level + trend)
    variance = sum(r * r for r in residuals) / max(1, len(residuals))
    std_dev = max(0.5, math.sqrt(variance))
    return {"forecast": round(forecast, 2), "trend": round(trend, 3), "std_dev": round(std_dev, 2)}


def evaluate_medicine_record(med: Dict[str, Any], context_key: str = "rural_monsoon") -> Dict[str, Any]:
    """Evaluates stockout runway, Z-score safety stock, and dynamic reorder point."""
    ctx = CONTEXT_PROFILES.get(context_key, CONTEXT_PROFILES["urban_peri"])
    history = med.get("history") or [med.get("daily_usage", 10)] * 7
    stats = holt_linear_forecast(history)

    base_burn = stats["forecast"]
    adjusted_burn = max(1.0, round(base_burn * ctx["multiplier"], 1))
    std_dev = stats["std_dev"] * ctx["multiplier"]

    # Dynamic Safety Stock = Z * sigma_d * sqrt(Lead_Time) * Criticality_Factor
    crit_factor = 1.25 if float(med.get("criticality", 1.0)) >= 1.5 else 1.0
    safety_stock = math.ceil(ctx["service_z"] * std_dev * math.sqrt(ctx["lead_time_days"]) * crit_factor)
    reorder_point_units = math.ceil(adjusted_burn * ctx["lead_time_days"] + safety_stock)

    stock = int(med.get("stock", 0))
    days_left = round(stock / adjusted_burn, 1)
    recommended_order = max(0, math.ceil(adjusted_burn * (ctx["lead_time_days"] + 12) + safety_stock - stock))

    if days_left <= 3.0 or stock <= safety_stock * 0.6:
        status = "critical"
        action = f"URGENT: Lateral pull {math.ceil(adjusted_burn * 4)}u + Order {recommended_order}u"
    elif stock <= reorder_point_units or days_left <= ctx["lead_time_days"] + 2:
        status = "warning"
        action = f"Reorder {recommended_order}u (ROP: {reorder_point_units}u breached)"
    else:
        status = "optimal"
        action = "Buffer healthy — routine weekly audit"

    trajectory = [max(0, round(stock - adjusted_burn * day)) for day in range(15)]

    return {
        "id": med.get("id"),
        "clinic_id": med.get("clinic_id", "PHC-01"),
        "name": med["name"],
        "stock": stock,
        "base_burn": base_burn,
        "trend": stats["trend"],
        "adjusted_burn": adjusted_burn,
        "safety_stock": safety_stock,
        "reorder_point_units": reorder_point_units,
        "days_left": days_left,
        "recommended_order": recommended_order,
        "criticality": float(med.get("criticality", 1.0)),
        "cold_chain": bool(med.get("cold_chain", False)),
        "substitute": med.get("substitute", "Consult Medical Officer"),
        "status": status,
        "action": action,
        "trajectory": trajectory,
    }
