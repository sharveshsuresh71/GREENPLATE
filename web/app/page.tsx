"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import LiquidHero from "../components/LiquidHero";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const MAX_MB = 8;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const SCAN_STEPS = ["Reading receipt", "Looking up products", "Scoring basket", "Finding swaps"];

type Item = { name: string; price: number; category: string; co2_kg: number; sugar_g: number; health_score: number; flags: string[] };
type Swap = { from: string; to: string; price_delta: number; co2_saved_kg: number; sugar_g_saved: number };
type Result = {
  basket_id: string;
  store: string | null;
  items: Item[];
  swaps: Swap[];
  totals: { total_price: number; co2_kg: number; avg_health_score: number | null; ultra_processed_count: number };
  savings: { co2_saved_kg: number; sugar_g_saved: number; price_delta: number };
  summary: string;
};
type Weekly = { baskets: number; co2_saved_kg: number; sugar_g_saved: number; price_delta: number };

function tone(score: number | null | undefined): "good" | "mid" | "bad" | "none" {
  if (score == null) return "none";
  if (score >= 70) return "good";
  if (score >= 40) return "mid";
  return "bad";
}

function ScoreRing({ value }: { value: number | null }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className="ring" role="img" aria-label={`Health score ${value ?? "unknown"} out of 100`}>
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} className="ring-track" />
        <circle cx="60" cy="60" r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c - (v / 100) * c} />
      </svg>
      <div className="ring-label">
        <b>{value ?? "–"}</b>
        <span>health</span>
      </div>
    </div>
  );
}

function CameraCapture({ onCapture, onClose }: { onCapture: (f: File) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
      })
      .catch(() => setErr("Camera unavailable. Allow camera access, or upload a photo instead."));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function snap() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    c.toBlob(
      (b) => { if (b) onCapture(new File([b], "receipt.jpg", { type: "image/jpeg" })); },
      "image/jpeg",
      0.92,
    );
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Scan receipt with camera" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>Point the camera at the receipt</b>
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        {err ? (
          <p className="error">{err}</p>
        ) : (
          <video ref={videoRef} className="cam" playsInline muted autoPlay />
        )}
        <div className="actions">
          <button className="btn primary" onClick={snap} disabled={!!err}>Capture</button>
        </div>
        <p className="muted small">Keep the receipt flat, in good light, and fill the frame.</p>
      </div>
    </div>
  );
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<"all" | "flagged">("all");
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [weekly, setWeekly] = useState<Weekly | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [camOpen, setCamOpen] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/health`).then((r) => setApiOnline(r.ok)).catch(() => setApiOnline(false));
    fetch(`${API_URL}/impact/weekly`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setWeekly(d)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!loading) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, SCAN_STEPS.length - 1)), 4000);
    return () => clearInterval(t);
  }, [loading]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(f: File | null) {
    setError(null);
    setResult(null);
    if (!f) return;
    if (!ACCEPTED.includes(f.type)) return setError("Please choose a JPEG, PNG or WebP photo.");
    if (f.size > MAX_MB * 1024 * 1024) return setError(`Photo must be under ${MAX_MB} MB.`);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function onScan() {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`${API_URL}/scan`, { method: "POST", body });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail ?? `Server error ${res.status}`);
      }
      setResult(await res.json());
      setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function openPicker() {
    document.getElementById("scan")?.scrollIntoView({ behavior: "smooth" });
    setTimeout(() => inputRef.current?.click(), 450);
  }

  const visibleItems = useMemo(() => {
    if (!result) return [];
    return filter === "flagged"
      ? result.items.filter((i) => i.flags.length > 0 || tone(i.health_score) === "bad")
      : result.items;
  }, [result, filter]);

  return (
    <main id="top">
      <LiquidHero onCta={openPicker} />

      <div className="page">
        <section id="scan" className="scan-section">
          <p className="eyebrow">01 · Scan</p>
          <h2>Add your receipt</h2>
          <div className="scanner">
            <label
              className={`drop ${dragging ? "dragging" : ""} ${preview ? "has-image" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files[0] ?? null); }}
            >
              <input
                ref={inputRef}
                id="file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={(e) => choose(e.target.files?.[0] ?? null)}
                hidden
              />
              {preview ? (
                <img src={preview} alt="Receipt preview" />
              ) : (
                <span className="drop-empty">
                  <b>Drop a receipt here</b>
                  <small>or click to choose · JPEG, PNG, WebP · up to {MAX_MB} MB</small>
                </span>
              )}
            </label>

            <div className="actions">
              {!loading && (
                <button className="btn ghost" onClick={() => setCamOpen(true)}>Use camera</button>
              )}
              {preview && !loading && (
                <button className="btn ghost" onClick={() => inputRef.current?.click()}>Change photo</button>
              )}
              <button className="btn primary" onClick={onScan} disabled={!file || loading}>
                {loading ? "Scanning…" : "Scan receipt"}
              </button>
            </div>

            {loading && (
              <div className="progress" aria-live="polite">
                <div className="bar"><span /></div>
                <p>{SCAN_STEPS[step]}… the first request after a quiet spell can take a minute.</p>
              </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </section>

        <section id="how" className="how">
          {[
            ["01", "Scan", "Snap or upload a receipt. Each food line is read automatically."],
            ["02", "Score", "Health and carbon per product, from Open Food Facts nutrition data."],
            ["03", "Swap", "Same-or-cheaper alternatives that cut sugar and CO₂ in your basket."],
          ].map(([n, t, d]) => (
            <article className="step" key={n}>
              <span className="step-n">{n}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </section>

        {result && (
          <section id="results" className="results" aria-live="polite">
            <div className="card summary">
              <div className="summary-head">
                <div>
                  <p className="eyebrow">Basket report</p>
                  <h2>{result.store ?? "Your basket"}</h2>
                  <p className="muted">{result.summary}</p>
                </div>
                <ScoreRing value={result.totals.avg_health_score} />
              </div>
              <div className="stats">
                <div><b>{result.totals.co2_kg}</b><span>kg CO₂</span></div>
                <div><b>{result.totals.ultra_processed_count}</b><span>ultra-processed</span></div>
                <div><b>{result.totals.total_price}</b><span>total price</span></div>
                <div className="accent"><b>−{result.savings.co2_saved_kg}</b><span>kg CO₂ saveable</span></div>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2>Items <small>{result.items.length}</small></h2>
                <div className="seg" role="group" aria-label="Filter items">
                  <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>All</button>
                  <button className={filter === "flagged" ? "on" : ""} onClick={() => setFilter("flagged")}>Flagged</button>
                </div>
              </div>
              <ul className="items">
                {visibleItems.map((i, idx) => (
                  <li key={idx}>
                    <div className="item-name">
                      <span>{i.name}</span>
                      <small>{i.category}{i.flags.length ? ` · ${i.flags.join(", ").replace(/_/g, " ")}` : ""}</small>
                    </div>
                    <span className="item-price">{i.price}</span>
                    <span className={`chip chip-${tone(i.health_score)}`}>{i.health_score}</span>
                    <span className="item-co2">{i.co2_kg} kg</span>
                  </li>
                ))}
                {visibleItems.length === 0 && <li className="muted">Nothing flagged in this basket.</li>}
              </ul>
            </div>

            <div className="card" id="swaps">
              <h2>Swaps</h2>
              {result.swaps.length === 0 ? (
                <p className="muted">No same-or-cheaper swaps found for this basket.</p>
              ) : (
                <div className="swap-grid">
                  {result.swaps.map((s, idx) => (
                    <article className="swap" key={idx}>
                      <div className="swap-pair"><span>{s.from}</span><i aria-hidden="true">→</i><span>{s.to}</span></div>
                      <div className="swap-meta">
                        <span className="pill">−{s.co2_saved_kg} kg CO₂</span>
                        <span className="pill">−{s.sugar_g_saved} g sugar</span>
                        <span className="pill muted-pill">{s.price_delta > 0 ? "+" : ""}{s.price_delta} price</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <p className="muted small">Estimates use Open Food Facts (per 100 g) and rough category CO₂ factors. Not exact.</p>
            </div>

            <p className="muted small center">Basket ID <code>{result.basket_id}</code></p>
          </section>
        )}

        <section id="scoring" className="scoring card">
          <p className="eyebrow">How we score</p>
          <p className="muted">
            Health scores weigh sugar, sodium, fibre and ultra-processing. Carbon uses rough category factors per item.
            Both are estimates, meant to compare options, not to judge a basket.
          </p>
        </section>

        <section id="impact" className="impact card">
          <div>
            <p className="eyebrow">Last 7 days</p>
            <h2>Community impact</h2>
            <p className="muted">Baskets scanned and the savings they point to.</p>
          </div>
          <div className="stats">
            <div><b>{weekly?.baskets ?? "–"}</b><span>baskets</span></div>
            <div><b>{weekly?.co2_saved_kg ?? "–"}</b><span>kg CO₂</span></div>
            <div><b>{weekly?.sugar_g_saved ?? "–"}</b><span>g sugar</span></div>
          </div>
        </section>

        <footer className="footer">
          <span>GreenPlate · scores are estimates</span>
          <span className={`status ${apiOnline === null ? "" : apiOnline ? "ok" : "down"}`}>
            {apiOnline === null ? "Checking API" : apiOnline ? "API online" : "API offline"}
          </span>
        </footer>
      </div>

      {camOpen && (
        <CameraCapture
          onClose={() => setCamOpen(false)}
          onCapture={(f) => { setCamOpen(false); choose(f); }}
        />
      )}
    </main>
  );
}
