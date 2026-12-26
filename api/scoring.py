"""Step C: score each item for health and carbon.

Assumptions (also returned to the user in every response):
- Each receipt line is treated as `quantity` portions of 100 g (for nutrition).
- Each portion weighs ASSUMED_KG_PER_PORTION kg (for carbon).
- Health score starts at 100 and loses points for sugar, sodium and ultra-processing.
"""
from categories import CATEGORIES, DEFAULT, classify

ASSUMED_KG_PER_PORTION = 0.5
SODIUM_MG_PER_G_SALT = 400  # 1 g salt = 400 mg sodium


def score_item(name: str, price: float, quantity: float, off: dict | None) -> dict:
    category = classify(name)
    meta = CATEGORIES.get(category, DEFAULT)
    kg = ASSUMED_KG_PER_PORTION * quantity
    co2_kg = round(meta["co2"] * kg, 2)

    flags: list[str] = []
    health = 100.0
    sugar_g = 0.0
    sodium_mg = 0.0
    nova = None

    if off:
        sugars = off.get("sugars_100g")
        salt = off.get("salt_100g")
        nova = off.get("nova_group")
        if sugars is not None:
            sugar_g = round(float(sugars) * quantity, 1)
            health -= min(40.0, float(sugars))
            if float(sugars) >= 22.5:
                flags.append("high_sugar")
        if salt is not None:
            sodium_per_100 = float(salt) * SODIUM_MG_PER_G_SALT
            sodium_mg = round(sodium_per_100 * quantity, 1)
            health -= min(30.0, sodium_per_100 / 15)
            if float(salt) >= 1.5:
                flags.append("high_sodium")
        if nova == 4:
            health -= 25
            flags.append("ultra_processed")
        elif nova == 3:
            health -= 10
    else:
        flags.append("no_nutrition_data")
        if category == "snacks":
            health -= 30
            flags.append("ultra_processed")  # heuristic for the snack category

    if category == "snacks" and "ultra_processed" not in flags:
        flags.append("ultra_processed")

    return {
        "name": name,
        "price": price,
        "quantity": quantity,
        "category": category,
        "co2_kg": co2_kg,
        "sugar_g": sugar_g,
        "sodium_mg": sodium_mg,
        "nova_group": nova,
        "health_score": round(max(0.0, min(100.0, health))),
        "flags": flags,
    }
