"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import LiquidHero from "../components/LiquidHero";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const MAX_MB = 8;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTOS = 30;
const SCAN_STEPS = ["Reading receipt", "Looking up products", "Scoring basket", "Finding swaps"];

type Item = {
  name: string; price: number; category: string; co2_kg: number; sugar_g: number; sodium_mg: number;
  health_score: number; flags: string[]; nova_group: number | null; additives: string[];
  sugar_pct_daily: number; sodium_pct_daily: number;
};
type Swap = { from: string; to: string; price_delta: number; co2_saved_kg: number; sugar_g_saved: number };
type Result = {
  basket_id: string;
  store: string | null;
  items: Item[];
  swaps: Swap[];
  totals: {
    total_price: number; co2_kg: number; sugar_g: number; sodium_mg: number; avg_health_score: number | null;
    ultra_processed_count: number; sugar_pct_daily: number; sodium_pct_daily: number;
  };
  savings: { co2_saved_kg: number; sugar_g_saved: number; price_delta: number };
  avoid: { flag: string; label: string; items: string[] }[];
  summary: string;
};
type Weekly = { baskets: number; co2_saved_kg: number; sugar_g_saved: number; price_delta: number };

const FLAG_LABELS: Record<string, string> = {
  high_sugar: "high sugar",
  high_sodium: "high salt",
  ultra_processed: "ultra-processed",
  no_nutrition_data: "no nutrition data",
};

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

type Entry = {
  id: string;
  name: string;
  url: string;
  file: File;
  status: "queued" | "scanning" | "done" | "error";
  result?: Result;
  error?: string;
};

let uid = 0;

function extractError(data: unknown, fallback: string) {
  const d = (data as { detail?: unknown })?.detail;
  return typeof d === "string" ? d : fallback;
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [weekly, setWeekly] = useState<Weekly | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const entriesRef = useRef<Entry[]>([]);
  entriesRef.current = entries;

  useEffect(() => {
    fetch(`${API_URL}/health`).then((r) => setApiOnline(r.ok)).catch(() => setApiOnline(false));
    fetch(`${API_URL}/impact/weekly`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setWeekly(d)).catch(() => {});
  }, []);

  // free object URLs when the component unmounts
  useEffect(() => () => entriesRef.current.forEach((e) => URL.revokeObjectURL(e.url)), []);

  function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    const problems: string[] = [];
    const fresh: Entry[] = [];
    for (const f of files) {
      if (entriesRef.current.length + fresh.length >= MAX_PHOTOS) {
        problems.push(`Limit is ${MAX_PHOTOS} photos at a time.`);
        break;
      }
      if (!ACCEPTED.includes(f.type)) { problems.push(`${f.name}: use JPEG, PNG or WebP.`); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { problems.push(`${f.name}: over ${MAX_MB} MB.`); continue; }
      fresh.push({ id: String(++uid), name: f.name, url: URL.createObjectURL(f), file: f, status: "queued" });
    }
    if (fresh.length) setEntries((prev) => [...prev, ...fresh]);
    setNotice(problems.length ? problems.join(" ") : null);
  }

  function removeEntry(id: string) {
    setEntries((prev) => {
      const e = prev.find((x) => x.id === id);
      if (e) URL.revokeObjectURL(e.url);
      return prev.filter((x) => x.id !== id);
    });
  }

  function clearAll() {
    entriesRef.current.forEach((e) => URL.revokeObjectURL(e.url));
    setEntries([]);
    setProgress(null);
    setNotice(null);
  }

  function setStatus(id: string, patch: Partial<Entry>) {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }

  async function scanOne(e: Entry): Promise<void> {
    setStatus(e.id, { status: "scanning", error: undefined });
    try {
      const body = new FormData();
      body.append("file", e.file);
      const res = await fetch(`${API_URL}/scan`, { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(extractError(data, `Server error ${res.status}`));
      setStatus(e.id, { status: "done", result: data as Result });
    } catch (err) {
      setStatus(e.id, { status: "error", error: err instanceof Error ? err.message : "Something went wrong." });
    }
  }

  async function scanPending(onlyFailed = false) {
    const queue = entriesRef.current.filter((e) => (onlyFailed ? e.status === "error" : e.status !== "done"));
    if (!queue.length || running) return;
    setRunning(true);
    setNotice(null);
    setProgress({ done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      await scanOne(queue[i]);
      setProgress({ done: i + 1, total: queue.length });
    }
    setRunning(false);
  }

  const done = entries.filter((e) => e.status === "done" && e.result);
  const totals = useMemo(() => {
    const rs = done.map((e) => e.result!);
    const items = rs.reduce((n, r) => n + r.items.length, 0);
    const price = rs.reduce((n, r) => n + r.totals.total_price, 0);
    const co2 = rs.reduce((n, r) => n + r.totals.co2_kg, 0);
    const saved = rs.reduce((n, r) => n + r.savings.co2_saved_kg, 0);
    const sugar = rs.reduce((n, r) => n + r.savings.sugar_g_saved, 0);
    const scores = rs.map((r) => r.totals.avg_health_score).filter((v): v is number => v != null);
    const health = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    return { receipts: rs.length, items, price: Math.round(price * 100) / 100, co2: Math.round(co2 * 100) / 100, saved: Math.round(saved * 100) / 100, sugar: Math.round(sugar * 10) / 10, health };
  }, [done]);

  const pendingCount = entries.filter((e) => e.status !== "done").length;
  const failedCount = entries.filter((e) => e.status === "error").length;

  function openPicker() {
    document.getElementById("scan")?.scrollIntoView({ behavior: "smooth" });
    setTimeout(() => inputRef.current?.click(), 450);
  }

  return (
    <main id="top">
      <LiquidHero onCta={openPicker} />

      <div className="page">
        <section id="scan" className="scan-section">
          <p className="eyebrow">01 · Scan</p>
          <h2>Add your receipts</h2>
          <p className="muted small">Select one or many photos. They're scanned one by one, and the results appear below.</p>

          <label
            className={`drop ${dragging ? "dragging" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
          >
            <input
              ref={inputRef}
              id="file-input"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }}
              hidden
            />
            <span className="drop-empty">
              <b>Drop receipts here</b>
              <small>or click to choose · up to {MAX_PHOTOS} photos · JPEG, PNG, WebP · {MAX_MB} MB each</small>
            </span>
          </label>

          <div className="actions wrap">
            <button className="btn ghost" onClick={() => setCamOpen(true)} disabled={running}>Use camera</button>
            <button className="btn ghost" onClick={() => inputRef.current?.click()} disabled={running}>Add photos</button>
            <button className="btn primary" onClick={() => scanPending(false)} disabled={running || pendingCount === 0}>
              {running ? "Scanning…" : `Scan ${pendingCount || ""} ${pendingCount === 1 ? "receipt" : "receipts"}`.replace("  ", " ")}
            </button>
            {failedCount > 0 && !running && (
              <button className="btn ghost" onClick={() => scanPending(true)}>Retry {failedCount} failed</button>
            )}
            {entries.length > 0 && !running && (
              <button className="btn ghost" onClick={clearAll}>Clear all</button>
            )}
          </div>

          {progress && running && (
            <div className="progress" aria-live="polite">
              <div className="bar"><span style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
              <p>Scanning {Math.min(progress.done + 1, progress.total)} of {progress.total}… each receipt takes about 10–30 seconds.</p>
            </div>
          )}
          {notice && <p className="error" role="alert">{notice}</p>}

          {entries.length > 0 && (
            <ul className="thumbs">
              {entries.map((e) => (
                <li key={e.id} className={`thumb ${e.status}`}>
                  <img src={e.url} alt={e.name} />
                  <span className="thumb-badge">
                    {e.status === "queued" && "Queued"}
                    {e.status === "scanning" && "Scanning"}
                    {e.status === "done" && "Done"}
                    {e.status === "error" && "Failed"}
                  </span>
                  {!running && (
                    <button className="thumb-x" aria-label={`Remove ${e.name}`} onClick={() => removeEntry(e.id)}>×</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {done.length > 0 && (
          <section id="results" className="results" aria-live="polite">
            <div className="card summary">
              <p className="eyebrow">Combined report · {totals.receipts} receipt{totals.receipts === 1 ? "" : "s"}</p>
              <div className="summary-head">
                <div>
                  <h2>Your baskets</h2>
                  <p className="muted">Totals across every receipt you scanned.</p>
                </div>
                <ScoreRing value={totals.health} />
              </div>
              <div className="stats">
                <div><b>{totals.items}</b><span>items</span></div>
                <div><b>{totals.price}</b><span>total spent</span></div>
                <div><b>{totals.co2}</b><span>kg CO₂</span></div>
                <div className="accent"><b>−{totals.saved}</b><span>kg CO₂ potential savings</span></div>
              </div>
            </div>

            <div className="card">
              <h2>Receipts</h2>
              <ul className="receipts">
                {done.map((e) => (
                  <li key={e.id}>
                    <details>
                      <summary>
                        <img src={e.url} alt="" />
                        <span className="r-name">
                          <b>{e.result!.store ?? e.name}</b>
                          <small>{e.result!.items.length} items · {e.result!.totals.total_price} total</small>
                        </span>
                        <span className={`chip chip-${tone(e.result!.totals.avg_health_score)}`}>
                          {e.result!.totals.avg_health_score ?? "–"}
                        </span>
                      </summary>
                      <p className="muted small r-sum">{e.result!.summary}</p>
                      <div className="daily small">
                        <b>{e.result!.totals.sugar_pct_daily}%</b> of daily sugar (WHO 50 g) ·{" "}
                        <b>{e.result!.totals.sodium_pct_daily}%</b> of daily sodium (2,000 mg)
                      </div>
                      <table className="mini">
                        <thead><tr><th>Item</th><th>Price</th><th>Health</th><th>Sugar</th><th>Sodium</th><th>NOVA</th><th>CO₂ kg</th></tr></thead>
                        <tbody>
                          {e.result!.items.map((i, idx) => {
                            const notes = [
                              ...i.flags.map((fl) => FLAG_LABELS[fl] ?? fl),
                              ...(i.additives.length ? [`${i.additives.length} additive${i.additives.length === 1 ? "" : "s"}`] : []),
                            ];
                            return (
                              <tr key={idx}>
                                <td>
                                  {i.name}
                                  {notes.length > 0 && <small className="tag-line">{notes.join(" · ")}</small>}
                                </td>
                                <td>{i.price}</td>
                                <td><span className={`chip chip-${tone(i.health_score)}`}>{i.health_score}</span></td>
                                <td>{i.sugar_pct_daily}%</td>
                                <td>{i.sodium_pct_daily}%</td>
                                <td>{i.nova_group ?? "–"}</td>
                                <td>{i.co2_kg}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {e.result!.swaps.length > 0 && (
                        <ul className="swap-lines">
                          {e.result!.swaps.map((s, idx) => (
                            <li key={idx}>{s.from} → {s.to} · −{s.co2_saved_kg} kg CO₂ · −{s.sugar_g_saved} g sugar</li>
                          ))}
                        </ul>
                      )}
                      {e.result!.avoid.length > 0 && (
                        <div className="avoid">
                          <h3>What to avoid</h3>
                          <ul className="swap-lines">
                            {e.result!.avoid.map((a, idx) => (
                              <li key={idx}><b>{a.label}:</b> {a.items.join(", ")}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
              <p className="muted small">Estimates use Open Food Facts (per 100 g) and rough category CO₂ factors. Not exact. Savings come from suggested swaps; food waste is not tracked.</p>
            </div>
          </section>
        )}

        {entries.some((e) => e.status === "error") && (
          <section className="card">
            <h2>Failed receipts</h2>
            <ul className="errors">
              {entries.filter((e) => e.status === "error").map((e) => (
                <li key={e.id}><b>{e.name}</b> · {e.error}</li>
              ))}
            </ul>
          </section>
        )}

        <section id="how" className="how">
          {[
            ["01", "Scan", "Add one or many receipt photos, or use the camera. Each food line is read automatically."],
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
          onCapture={(f) => { setCamOpen(false); addFiles([f]); }}
        />
      )}
    </main>
  );
}
