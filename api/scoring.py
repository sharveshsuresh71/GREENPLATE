"""Step C: score each item for health and carbon.

Assumptions (also returned to the user in every response):
- Each receipt line is treated as `quantity` portions of 100 g (for nutrition).
- Each portion weighs ASSUMED_KG_PER_PORTION kg (for carbon).
- Health score starts at 100 and loses points for sugar, sodium and ultra-processing.
"""
from categories import CATEGORIES, DEFAULT, classify

ASSUMED_KG_PER_PORTION = 0.5
SODIUM_MG_PER_G_SALT = 400  # 1 g salt = 400 mg sodium

# WHO daily guidance for adults (used for the "% of daily limit" figures)
DAILY_SUGAR_G = 50.0
DAILY_SODIUM_MG = 2000.0

AVOID_GROUPS = [
    ("high_sugar", "High sugar"),
    ("high_sodium", "High salt"),
    ("ultra_processed", "Ultra-processed"),
]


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
    additives: list[str] = list((off or {}).get("additives") or [])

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
        "additives": additives,
        "sugar_pct_daily": round(sugar_g / DAILY_SUGAR_G * 100),
        "sodium_pct_daily": round(sodium_mg / DAILY_SODIUM_MG * 100),
        "health_score": round(max(0.0, min(100.0, health))),
        "flags": flags,
    }


def build_avoid(items: list[dict]) -> list[dict]:
    """Group the items to cut back on, using the flags and additives already computed."""
    groups = []
    for flag, label in AVOID_GROUPS:
        names = [i["name"] for i in items if flag in i["flags"]]
        if names:
            groups.append({"flag": flag, "label": label, "items": names})
    with_additives = [
        "{} ({})".format(i["name"], ", ".join(i["additives"])) for i in items if i["additives"]
    ]
    if with_additives:
        groups.append({"flag": "additives", "label": "Contains additives", "items": with_additives})
    return groups

