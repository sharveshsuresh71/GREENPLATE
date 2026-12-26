"""Pipeline: parse receipt -> enrich -> score -> suggest swaps -> summarise.

This is a fixed, traceable sequence of tool steps. Each step is recorded in `trace`
so the demo can show exactly what the system did.
The one-line summary uses Groq if GROQ_API_KEY is set; otherwise a template is used."""
import os

import httpx

from enrich import lookup
from parser import parse_receipt
from scoring import ASSUMED_KG_PER_PORTION, DAILY_SODIUM_MG, DAILY_SUGAR_G, build_avoid, score_item
from swaps import build_swaps


async def run_pipeline(image_bytes: bytes, mime_type: str) -> dict:
    trace: list[dict] = []

    parsed = await parse_receipt(image_bytes, mime_type)
    trace.append({"step": "parse_receipt", "items_found": len(parsed["items"])})

    scored = []
    misses = 0
    for raw in parsed["items"]:
        off = await lookup(raw["name"])
        if off is None:
            misses += 1
        scored.append(score_item(raw["name"], raw["price"], raw["quantity"], off))
    trace.append({"step": "lookup_and_score", "items": len(scored), "no_nutrition_data": misses})

    swaps = build_swaps(scored)
    trace.append({"step": "suggest_swaps", "swaps": len(swaps)})

    totals = {
        "total_price": round(sum(i["price"] for i in scored), 2),
        "co2_kg": round(sum(i["co2_kg"] for i in scored), 2),
        "sugar_g": round(sum(i["sugar_g"] for i in scored), 1),
        "sodium_mg": round(sum(i["sodium_mg"] for i in scored), 1),
        "sugar_pct_daily": round(sum(i["sugar_g"] for i in scored) / DAILY_SUGAR_G * 100),
        "sodium_pct_daily": round(sum(i["sodium_mg"] for i in scored) / DAILY_SODIUM_MG * 100),
        "ultra_processed_count": sum(1 for i in scored if "ultra_processed" in i["flags"]),
        "avg_health_score": round(sum(i["health_score"] for i in scored) / len(scored)) if scored else None,
    }
    savings = {
        "co2_saved_kg": round(sum(s["co2_saved_kg"] for s in swaps), 2),
        "sugar_g_saved": round(sum(s["sugar_g_saved"] for s in swaps), 1),
        "price_delta": round(sum(s["price_delta"] for s in swaps), 2),
    }

    summary = await _summary(totals, savings)
    trace.append({"step": "summarise", "method": "groq" if os.getenv("GROQ_API_KEY") else "template"})

    return {
        "store": parsed["store"],
        "items": scored,
        "swaps": swaps,
        "avoid": build_avoid(scored),
        "totals": totals,
        "savings": savings,
        "summary": summary,
        "assumptions": {
            "kg_per_portion": ASSUMED_KG_PER_PORTION,
            "nutrition_per_portion_g": 100,
            "source": "Open Food Facts (per 100 g, incl. additives) + category CO2 factors (rough averages)",
            "daily_sugar_g": DAILY_SUGAR_G,
            "daily_sodium_mg": DAILY_SODIUM_MG,
        },
        "trace": trace,
    }


async def _summary(totals: dict, savings: dict) -> str:
    fallback = (
        "Making these swaps could save about "
        f"{savings['co2_saved_kg']} kg CO₂ and {savings['sugar_g_saved']} g sugar, "
        f"for a price change of {savings['price_delta']}."
    )
    key = os.getenv("GROQ_API_KEY")
    if not key:
        return fallback
    prompt = (
        "Write one friendly sentence (max 30 words) summarising this grocery basket and the swap impact. "
        f"Basket: {totals}. Swaps: {savings}. Do not invent numbers."
    )
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {key}"},
                json={
                    "model": os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
                    "messages": [{"role": "user", "content": prompt}],
                    "max_tokens": 80,
                    "temperature": 0.3,
                },
            )
            resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()
    except (httpx.HTTPError, KeyError, ValueError):
        return fallback
