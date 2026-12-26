import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from categories import classify  # noqa: E402
from scoring import build_avoid, score_item  # noqa: E402
from swaps import build_swaps  # noqa: E402


def test_classify():
    assert classify("Beef Mince 500g") == "beef"
    assert classify("Lays Chips Salted") == "snacks"
    assert classify("Mystery Item") == "other"


def test_score_penalises_sugar_and_nova4():
    off = {"sugars_100g": 40, "salt_100g": 1.0, "nova_group": 4}
    item = score_item("Cola", 2.0, 1, off)
    assert item["health_score"] < 50
    assert "ultra_processed" in item["flags"]
    assert "high_sugar" in item["flags"]


def test_no_data_still_scores():
    item = score_item("Unknown thing", 3.0, 1, None)
    assert item["health_score"] == 100
    assert "no_nutrition_data" in item["flags"]


def test_beef_swap_is_cheaper_and_greener():
    items = [score_item("Beef Mince", 10.0, 1, None)]
    swaps = build_swaps(items)
    assert len(swaps) == 1
    assert swaps[0]["to"] == "lentils"
    assert swaps[0]["price_delta"] <= 0
    assert swaps[0]["co2_saved_kg"] > 0


def test_daily_percentages():
    item = score_item("Cola", 2.0, 1, {"sugars_100g": 25, "salt_100g": 0.5, "nova_group": 4})
    assert item["sugar_pct_daily"] == 50      # 25 g of a 50 g daily limit
    assert item["sodium_pct_daily"] == 10     # 0.5 g salt = 200 mg of 2000 mg


def test_additives_are_returned_and_grouped():
    off = {"sugars_100g": 1, "salt_100g": 0.1, "nova_group": 4, "additives": ["E330", "E621"]}
    items = [score_item("Fizzy Drink", 1.0, 1, off)]
    assert items[0]["additives"] == ["E330", "E621"]
    groups = build_avoid(items)
    assert any(g["flag"] == "additives" and "E330" in g["items"][0] for g in groups)
    assert any(g["flag"] == "ultra_processed" for g in groups)


def test_avoid_empty_for_healthy_item():
    items = [score_item("Lentils", 2.0, 1, {"sugars_100g": 1, "salt_100g": 0.01, "nova_group": 1})]
    assert build_avoid(items) == []
