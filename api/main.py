import logging
import os
import uuid

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from agent import run_pipeline
from storage import load_basket, recent_baskets, save_basket

logger = logging.getLogger("greenplate")
app = FastAPI(title="GreenPlate API")

origins = [o.strip() for o in os.getenv("CORS_ORIGIN", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=os.getenv("CORS_ORIGIN_REGEX", r"https://.*\.vercel\.app"),
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_BYTES = 8 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}


@app.get("/health")
def health():
    db_ok = True
    try:
        recent_baskets(days=1)
    except Exception:
        db_ok = False
    return {
        "status": "ok",
        "database_ok": db_ok,
        "groq_key_set": bool(os.getenv("GROQ_API_KEY")),
        "gemini_key_set": bool(os.getenv("GEMINI_API_KEY")),
        "database_set": bool(os.getenv("DATABASE_URL")),
    }


@app.post("/scan")
async def scan(file: UploadFile = File(...)):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="Upload a JPEG, PNG or WebP receipt photo.")
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB.")
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(status_code=503, detail="Server is missing GEMINI_API_KEY.")

    try:
        result = await run_pipeline(data, file.content_type)
    except Exception as exc:  # network / model / JSON errors
        raise HTTPException(status_code=502, detail=f"Could not read this receipt: {exc}")

    if not result["items"]:
        raise HTTPException(status_code=422, detail="No food items found. Try a flatter, sharper photo.")

    basket_id = str(uuid.uuid4())
    result["basket_id"] = basket_id
    try:
        save_basket(basket_id, result)
    except Exception:  # still return the report if the database is unavailable
        logger.exception("could not save basket %s", basket_id)
    return result


@app.get("/baskets/{basket_id}")
def get_basket(basket_id: str):
    basket = load_basket(basket_id)
    if not basket:
        raise HTTPException(status_code=404, detail="Basket not found.")
    return basket


@app.get("/baskets/{basket_id}/swaps")
def get_swaps(basket_id: str):
    basket = load_basket(basket_id)
    if not basket:
        raise HTTPException(status_code=404, detail="Basket not found.")
    return {"basket_id": basket_id, "swaps": basket["swaps"], "savings": basket["savings"]}


@app.get("/impact/weekly")
def weekly_impact():
    try:
        baskets = recent_baskets(days=7)
    except Exception:  # database down or misconfigured: return zeros instead of a 500 (which breaks CORS)
        logger.exception("weekly impact: database unavailable")
        baskets = []
    return {
        "baskets": len(baskets),
        "co2_saved_kg": round(sum(b["savings"]["co2_saved_kg"] for b in baskets), 2),
        "sugar_g_saved": round(sum(b["savings"]["sugar_g_saved"] for b in baskets), 1),
        "price_delta": round(sum(b["savings"]["price_delta"] for b in baskets), 2),
    }
