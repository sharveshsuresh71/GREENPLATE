"""Step D: suggest same-or-cheaper swaps that lower carbon or sugar.

A swap is only offered if the estimated cost of the replacement is <= the original line cost.
The replacement cost scales the original price by the category price ratio from categories.py."""
from categories import CATEGORIES, DEFAULT

# original category -> replacement category
SWAP_MAP = {
    "beef": "lentils",
    "lamb": "chicken",
    "pork": "tofu",
    "cheese": "tofu",
    "snacks": "fruit",
    "chicken": "lentils",
    "fish": "lentils",
}


def build_swaps(items: list[dict]) -> list[dict]:
    swaps = []
    for item in items:
        target = SWAP_MAP.get(item["category"])
        if not target:
            continue

        orig = CATEGORIES.get(item["category"], DEFAULT)
        alt = CATEGORIES[target]
        kg = item["co2_kg"] / orig["co2"] if orig["co2"] else 0  # recover kg from CO2
        alt_cost = round(item["price"] * alt["price"] / orig["price"], 2)

        if alt_cost > item["price"]:
            continue  # must not cost more

        co2_saved = round(item["co2_kg"] - alt["co2"] * kg, 2)
        if co2_saved <= 0:
            continue

        sugar_saved = item["sugar_g"] if item["category"] == "snacks" else 0.0
        swaps.append({
            "from": item["name"],
            "to": target,
            "original_price": item["price"],
            "replacement_price_est": alt_cost,
            "price_delta": round(alt_cost - item["price"], 2),
            "co2_saved_kg": co2_saved,
            "sugar_g_saved": round(sugar_saved, 1),
        })
    return swaps
