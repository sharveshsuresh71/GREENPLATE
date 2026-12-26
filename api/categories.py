"""Category table: CO2 factor (kg CO2e per kg, rough public averages) and
a relative price per kg in your currency (EDIT THESE for your market).
Keywords are matched against the lowercase product name, first match wins."""

CATEGORIES = {
    "beef":       {"kw": ["beef", "steak", "mince", "buff"],       "co2": 27.0, "price": 12.0},
    "lamb":       {"kw": ["lamb", "mutton", "goat"],               "co2": 24.0, "price": 14.0},
    "pork":       {"kw": ["pork", "bacon", "ham", "sausage"],      "co2": 7.2,  "price": 7.0},
    "chicken":    {"kw": ["chicken", "turkey"],                    "co2": 6.9,  "price": 6.0},
    "fish":       {"kw": ["fish", "salmon", "tuna", "prawn", "shrimp"], "co2": 5.0, "price": 11.0},
    "cheese":     {"kw": ["cheese", "paneer"],                     "co2": 13.5, "price": 10.0},
    "milk":       {"kw": ["milk", "curd", "yogurt", "yoghurt"],    "co2": 3.0,  "price": 1.5},
    "eggs":       {"kw": ["egg"],                                  "co2": 4.5,  "price": 6.0},
    "rice":       {"kw": ["rice"],                                 "co2": 4.0,  "price": 2.0},
    "lentils":    {"kw": ["lentil", "dal", "chickpea", "chana", "bean"], "co2": 1.8, "price": 2.5},
    "tofu":       {"kw": ["tofu", "tempeh"],                       "co2": 2.0,  "price": 4.0},
    "bread":      {"kw": ["bread", "bun", "roti", "pav", "tortilla"], "co2": 1.3, "price": 2.5},
    "vegetables": {"kw": ["vegetable", "potato", "onion", "tomato", "carrot", "spinach", "cabbage"], "co2": 0.5, "price": 2.0},
    "fruit":      {"kw": ["apple", "banana", "orange", "fruit", "mango", "grape"], "co2": 0.8, "price": 3.0},
    "snacks":     {"kw": ["chips", "cookie", "biscuit", "candy", "chocolate", "soda", "cola", "cake"], "co2": 2.5, "price": 5.0},
}

DEFAULT = {"co2": 2.0, "price": 4.0}


def classify(name: str) -> str:
    n = name.lower()
    for cat, meta in CATEGORIES.items():
        if any(k in n for k in meta["kw"]):
            return cat
    return "other"
