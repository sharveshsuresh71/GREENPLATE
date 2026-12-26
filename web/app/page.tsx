"use client";

import { useEffect, useMemo, useRef, useState } from "react";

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

function healthTone(score: number | null | undefined): "good" | "mid" | "bad" | "none" {
  if (score == null) return "none";
  if (score >= 70) return "good";
  if (score >= 40) return "mid";
  return "bad";
}

function ScoreRing({ value }: { value: number | null }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  const tone = healthTone(value);
  return (
    <div className={`ring ring-${tone}`} role="img" aria-label={`Health score ${value ?? "unknown"} out of 100`}>
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} className="ring-track" />
        <circle
          cx="60" cy="60" r={r} className="ring-fill"
          strokeDasharray={c}
          strokeDashoffset={c - (v / 100) * c}
        />
      </svg>
      <div className="ring-label">
        <b>{value ?? "–"}</b>
        <span>health</span>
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

  // API status + weekly impact
  useEffect(() => {
    fetch(`${API_URL}/health`).then((r) => setApiOnline(r.ok)).catch(() => setApiOnline(false));
    fetch(`${API_URL}/impact/weekly`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setWeekly(d)).catch(() => {});
  }, []);

  // Cycle progress labels while scanning
  useEffect(() => {
    if (!loading) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, SCAN_STEPS.length - 1)), 4000);
    return () => clearInterval(t);
  }, [loading]);

  // Free the object URL when the preview changes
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

  const visibleItems = useMemo(() => {
    if (!result) return [];
    return filter === "flagged"
      ? result.items.filter((i) => i.flags.length > 0 || healthTone(i.health_score) === "bad")
      : result.items;
  }, [result, filter]);

  return (
    <>
      <div className="bg-orbs" aria-hidden="true"><span /><span /></div>

      <header className="topbar">
        <a className="brand" href="#top">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 2c.7 6 5 10.3 10 11-5 .7-9.3 5-10 11-.7-6-5-10.3-10-11 5-.7 9.3-5 10-11z" /></svg>
          </span>
          GreenPlate
        </a>
        <nav className="topnav">
          <a href="#how">How it works</a>
          <a href="#impact">Impact</a>
          <span className={`status ${apiOnline === null ? "" : apiOnline ? "ok" : "down"}`}>
            <i /> {apiOnline === null ? "Checking API" : apiOnline ? "API online" : "API offline"}
          </span>
        </nav>
      </header>

      <main id="top" className="container">
        <section className="hero">
          <p className="eyebrow">Eat well · spend smart · leave less carbon</p>
          <h1>Your grocery receipt, <span className="grad">scored for health and carbon.</span></h1>
          <p className="lead">
            Upload a photo of your receipt. GreenPlate scores every item for sugar, sodium and ultra-processing, estimates its CO₂, and suggests same-or-cheaper swaps.
          </p>

          <div className="scanner glass">
            <label
              className={`drop ${dragging ? "dragging" : ""} ${preview ? "has-image" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files[0] ?? null); }}
            >
              <input
                ref={inputRef}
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
                  <span className="drop-icon" aria-hidden="true">⤒</span>
                  <b>Drop a receipt here</b>
                  <small>or click to choose · JPEG, PNG, WebP · up to {MAX_MB} MB</small>
                </span>
              )}
            </label>

            <div className="actions">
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
                <p>{SCAN_STEPS[step]}… first request after a quiet spell can take a minute.</p>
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
            <article className="step glass" key={n}>
              <span className="step-n">{n}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </section>

        {result && (
          <section id="results" className="results" aria-live="polite">
            <div className="summary glass">
              <div className="summary-head">
                <div>
                  <p className="eyebrow">Basket report</p>
                  <h2>{result.store ?? "Your basket"}</h2>
                  <p className="summary-text">{result.summary}</p>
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

            <div className="glass">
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
                    <span className={`chip chip-${healthTone(i.health_score)}`}>{i.health_score}</span>
                    <span className="item-co2">{i.co2_kg} kg</span>
                  </li>
                ))}
                {visibleItems.length === 0 && <li className="muted">Nothing flagged in this basket.</li>}
              </ul>
            </div>

            <div className="glass">
              <h2>Swaps</h2>
              {result.swaps.length === 0 ? (
                <p className="muted">No same-or-cheaper swaps found for this basket.</p>
              ) : (
                <div className="swap-grid">
                  {result.swaps.map((s, idx) => (
                    <article className="swap" key={idx}>
                      <div className="swap-pair"><span>{s.from}</span><i aria-hidden="true">→</i><span>{s.to}</span></div>
                      <div className="swap-meta">
                        <span className="pill-green">−{s.co2_saved_kg} kg CO₂</span>
                        <span className="pill-blue">−{s.sugar_g_saved} g sugar</span>
                        <span className="pill-muted">{s.price_delta > 0 ? "+" : ""}{s.price_delta} price</span>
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

        <section id="impact" className="impact glass">
          <div>
            <p className="eyebrow">Last 7 days</p>
            <h2>Community impact</h2>
            <p className="muted">Baskets scanned and the savings they point to.</p>
          </div>
          <div className="stats">
            <div><b>{weekly?.baskets ?? "–"}</b><span>baskets</span></div>
            <div><b>{weekly?.co2_saved_kg ?? "–"}</b><span>kg CO₂ saveable</span></div>
            <div><b>{weekly?.sugar_g_saved ?? "–"}</b><span>g sugar</span></div>
          </div>
        </section>

        <footer className="footer">
          <span>GreenPlate · scores are estimates</span>
          <span>Open Food Facts · Groq · Gemini</span>
        </footer>
      </main>
    </>
  );
}
