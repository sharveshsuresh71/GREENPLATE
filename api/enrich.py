"""Step B: look up nutrition for each item in Open Food Facts (free, no key needed)."""
import httpx

OFF_SEARCH = "https://world.openfoodfacts.org/cgi/search.pl"
HEADERS = {"User-Agent": "GreenPlate/0.1 (hackathon project)"}


async def lookup(name: str) -> dict | None:
    params = {
        "search_terms": name,
        "search_simple": 1,
        "action": "process",
        "json": 1,
        "page_size": 1,
        "fields": "product_name,nutriments,nova_group,categories_tags,additives_tags",
    }
    try:
        async with httpx.AsyncClient(timeout=10, headers=HEADERS) as client:
            resp = await client.get(OFF_SEARCH, params=params)
            resp.raise_for_status()
        products = resp.json().get("products") or []
    except (httpx.HTTPError, ValueError):
        return None

    if not products:
        return None

    p = products[0]
    nut = p.get("nutriments") or {}
    return {
        "product_name": p.get("product_name"),
        "sugars_100g": nut.get("sugars_100g"),
        "salt_100g": nut.get("salt_100g"),
        "nova_group": p.get("nova_group"),
        # OFF codes look like "en:e330"; show them as "E330"
        "additives": [a.split(":", 1)[-1].upper() for a in (p.get("additives_tags") or [])],
    }
