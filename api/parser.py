"""Step A: read the receipt photo with a Gemini vision model and return structured items."""
import asyncio
import base64
import json
import os

import httpx

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
GEMINI_FALLBACK_MODEL = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-2.5-flash")
RETRYABLE = {429, 500, 503, 504}

PROMPT = (
    "You read grocery receipts. Return JSON only, shaped as "
    '{"store": string or null, "items": [{"name": string, "price": number, "quantity": number}]}. '
    "Include only food and drink products. Skip discounts, tax, subtotals, totals and payment lines. "
    "Expand abbreviations where you are confident. price is the line total as printed. "
    'If the image is not a readable receipt, return {"store": null, "items": []}.'
)


async def _call_gemini(body: dict, api_key: str) -> dict:
    """Try the main model, retrying on overload errors, then fall back to a second model."""
    last_exc: Exception | None = None
    async with httpx.AsyncClient(timeout=60) as client:
        for model in dict.fromkeys([GEMINI_MODEL, GEMINI_FALLBACK_MODEL]):
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            for attempt in range(3):
                try:
                    resp = await client.post(url, params={"key": api_key}, json=body)
                except httpx.HTTPError as exc:
                    last_exc = exc
                    await asyncio.sleep(2 ** attempt)
                    continue
                if resp.status_code in RETRYABLE:
                    last_exc = httpx.HTTPStatusError(f"{resp.status_code} from {model}", request=resp.request, response=resp)
                    await asyncio.sleep(2 ** attempt * 2)
                    continue
                resp.raise_for_status()
                return resp.json()
    raise last_exc or RuntimeError("Gemini request failed")


async def parse_receipt(image_bytes: bytes, mime_type: str) -> dict:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set")

    body = {
        "contents": [{
            "parts": [
                {"text": PROMPT},
                {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(image_bytes).decode()}},
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
    }

    payload = await _call_gemini(body, api_key)
    text = payload["candidates"][0]["content"]["parts"][0]["text"]
    data = json.loads(text)

    items = []
    for raw in data.get("items", []):
        name = str(raw.get("name", "")).strip()
        if not name:
            continue
        try:
            price = float(raw.get("price") or 0)
            qty = float(raw.get("quantity") or 1)
        except (TypeError, ValueError):
            continue
        items.append({"name": name, "price": round(price, 2), "quantity": max(qty, 1.0)})

    return {"store": data.get("store"), "items": items}
