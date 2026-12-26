"use client";

import { useEffect, useRef, useState } from "react";
import Lenis from "lenis";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const MAX_MB = 8;
const HERO_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261205_061330_6f7ef758-7bc7-48b9-a65e-31c47deb6927.mp4";
const HERO_POSTER =
  "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261205_061154_818fb339-eea3-4c90-abc3-5274eb8ef6c2.png&w=1080&q=85";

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

const PARTNERS = [
  { name: "Open Food Facts", mark: <path d="M22 4c-6 4-10 9-10 16 0 3 1 5 2 6 1-6 5-11 10-14-5 4-7 8-7 12 0 0 0 1 0 1 6-2 13-7 13-17 0-1-1-3-3-4z" /> },
  { name: "Google Gemini", mark: <path d="M22 4c.9 9.1 8.9 17.1 18 18-9.1.9-17.1 8.9-18 18-.9-9.1-8.9-17.1-18-18 9.1-.9 17.1-8.9 18-18z" /> },
  { name: "Groq", mark: <><circle cx="22" cy="22" r="14" /><path d="M22 14v8h8" /></> },
  { name: "Render", mark: <><rect x="6" y="6" width="32" height="10" rx="3" /><rect x="6" y="20" width="32" height="10" rx="3" /><rect x="6" y="34" width="32" height="6" rx="3" /></> },
  { name: "Vercel", mark: <path d="M22 6 40 38H4z" /> },
];

const SERVICES = [
  { n: "/01", title: "Scan", text: "Snap a receipt. We read every food item in seconds." },
  { n: "/02", title: "Score", text: "Health and carbon scores for each product, from Open Food Facts data." },
  { n: "/03", title: "Swap", text: "Same-or-cheaper swaps that cut sugar and CO₂ for your basket." },
];

const ICONS = [
  // scan: receipt with lines
  <svg key="s" viewBox="0 0 80 80" fill="none" stroke="#c4c1fb" strokeWidth="3" strokeLinecap="round"><path d="M22 10h36v60l-6-4-6 4-6-4-6 4-6-4-6 4z" /><path d="M30 26h20M30 36h20M30 46h14" /></svg>,
  // score: leaf
  <svg key="c" viewBox="0 0 80 80" fill="none" stroke="#c4c1fb" strokeWidth="3" strokeLinecap="round"><path d="M18 62C18 34 34 18 62 18c0 28-16 44-44 44z" /><path d="M18 62 46 34" /></svg>,
  // swap: two arrows
  <svg key="w" viewBox="0 0 80 80" fill="none" stroke="#c4c1fb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M14 28h46l-10-10M66 52H20l10 10" /></svg>,
];

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [crazy, setCrazy] = useState<"on" | "off">("on");
  const trackRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLVideoElement>(null);

  // Smooth scroll (Lenis) with one rAF loop
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ lerp: 0.067, wheelMultiplier: 1, smoothWheel: true, autoRaf: false } as ConstructorParameters<typeof Lenis>[0]);
    let raf = 0;
    const loop = (t: number) => {
      lenis.raf(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, []);

  // Partners marquee: constant 90px/s, wraps seamlessly
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    let x = 0;
    let last = performance.now();
    let raf = 0;
    const setWidth = () => track.scrollWidth / 4; // 4 identical sets
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      x -= 90 * dt;
      const w = setWidth();
      if (w > 0 && -x >= w) x += w;
      track.style.transform = `translate3d(${x}px,0,0)`;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Hero video: play, and crossfade back to start at the loop seam
  useEffect(() => {
    const v = heroRef.current;
    if (!v) return;
    v.playbackRate = 1.04;
    const tryPlay = () => v.play().catch(() => {});
    v.addEventListener("ended", () => { v.currentTime = 0; tryPlay(); });
    tryPlay();
  }, []);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setError(null);
    setResult(null);
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setError("Please choose a JPEG, PNG or WebP photo.");
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`Photo must be under ${MAX_MB} MB.`);
      return;
    }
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
      document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <header className="frame" id="top">
        <div className="stage">
          <video ref={heroRef} className="hero-video" src={HERO_VIDEO} poster={HERO_POSTER} muted playsInline preload="auto" aria-hidden="true" />
          <div className="tab-logo" />
          <div className="tab-right" />

          <a className="logo" href="#top">
            <span className="logo-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z" /></svg>
            </span>
            GREENPLATE
          </a>

          <nav className="nav" aria-label="Main">
            <a href="#services">Services</a>
            <a href="#top">Pricing</a>
            <a href="#partners">About</a>
            <a href="#contact">Contact us</a>
          </nav>

          <div className="right-pills">
            <button className="pill pill-outline">English
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="#fff" strokeWidth="1.4"><path d="M2 3.5l3 3 3-3" /></svg>
            </button>
            <a className="pill pill-connect" href="#contact">
              <span className="pill-dot"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg></span>
              Let&apos;s Connect
            </a>
          </div>

          <section className="upload" aria-label="Upload receipt">
            <label className="drop">
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onPick} hidden />
              {preview ? <img src={preview} alt="Receipt preview" /> : <span>Choose a receipt photo</span>}
            </label>
            <button className="scan-btn" onClick={onScan} disabled={!file || loading}>
              {loading ? "Scanning… (first request can take a minute)" : "Scan receipt"}
            </button>
            {error && <p className="upload-error">{error}</p>}
          </section>

          <div className="hero-copy">
            <h1 aria-label="Eat well, spend smart.">
              <span style={{ display: "block" }}>Eat well,</span>
              <span className="row">
                spend smart.
              </span>
            </h1>
            <p className="lead">
              GreenPlate reads your grocery receipt, scores your basket for sugar, sodium, ultra-processing and carbon, then suggests cheaper, greener swaps.
            </p>
            <a className="cta" href="#services">
              <span className="arrow-circle"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg></span>
              How it works
            </a>
          </div>

          <div className="score-badge" role="group" aria-label="Crazy mode">
            Crazy mode{" "}
            <button aria-pressed={crazy === "on"} onClick={() => setCrazy("on")} className="pill pill-outline" style={{ height: 36, padding: "0 16px", marginLeft: 8, background: crazy === "on" ? "var(--lilac)" : "transparent", color: crazy === "on" ? "var(--ink)" : "#fff" }}>On</button>{" "}
            <button aria-pressed={crazy === "off"} onClick={() => setCrazy("off")} className="pill pill-outline" style={{ height: 36, padding: "0 16px", background: crazy === "off" ? "var(--lilac)" : "transparent", color: crazy === "off" ? "var(--ink)" : "#fff" }}>Off</button>
          </div>
        </div>
      </header>

      <section className="panel panel-partners" id="partners">
        <div className="panel-title"><h2>Built with</h2></div>
        <div className="hair" style={{ position: "absolute", left: 66, right: 67, top: 187 }} />
        <p className="panel-p" style={{ position: "absolute", left: 66, top: 213 }}>
          We use open food data and fast AI models to make healthy, low-carbon shopping simple, transparent and affordable.
        </p>
        <a className="link-white" href="#contact" style={{ position: "absolute", left: 66, top: 343 }} id="contact">
          <span className="arrow-circle"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg></span>
          Contact Us
        </a>
        <div className="marquee">
          <div className="marquee-track" ref={trackRef}>
            {[0, 1, 2, 3].map((set) =>
              PARTNERS.map((p) => (
                <div className="logo-card" key={`${set}-${p.name}`} aria-hidden={set > 0 ? true : undefined}>
                  <svg viewBox="0 0 44 44" aria-hidden="true">{p.mark}</svg>
                  <span>{p.name}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <section className="panel panel-services" id="services">
        <div className="services-head">
          <div className="panel-title"><h2>How can GreenPlate help?</h2></div>
          <div className="hair" />
          <p className="panel-p">From a photo to a healthier, greener basket in three steps. No accounts needed to try it.</p>
          <a className="link-white" href="#services">
            <span className="arrow-circle"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg></span>
            Services
          </a>
        </div>
        <div className="cards">
          {SERVICES.map((s, i) => (
            <article
              className="card"
              tabIndex={0}
              key={s.n}
              onClick={(e) => e.currentTarget.classList.toggle("on")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.currentTarget.classList.toggle("on");
                }
              }}
            >
              <span className="card-num">{s.n}</span>
              <div className="card-icon" aria-hidden="true">{ICONS[i]}</div>
              <div className="card-body">
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                <span className="card-more">
                  Learn more
                  <span className="dot" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg></span>
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {result && (
        <section className="results" id="results" aria-live="polite">
          <div className="card-box">
            <h3>{result.store ?? "Your basket"}</h3>
            <p>{result.summary}</p>
            <div className="stats">
              <div><b>{result.totals.avg_health_score ?? "–"}</b><span>health /100</span></div>
              <div><b>{result.totals.co2_kg}</b><span>kg CO₂</span></div>
              <div><b>{result.totals.ultra_processed_count}</b><span>ultra-processed</span></div>
            </div>
          </div>

          <div className="card-box">
            <h3>Items</h3>
            <ul className="list">
              {result.items.map((i, idx) => (
                <li key={idx}>
                  <span>{i.name}</span>
                  <span>{i.price} · health {i.health_score} · {i.co2_kg} kg CO₂</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card-box">
            <h3>Swaps</h3>
            {result.swaps.length === 0 && <p className="muted">No same-or-cheaper swaps found for this basket.</p>}
            <ul className="list">
              {result.swaps.map((s, idx) => (
                <li key={idx}>
                  <span>{s.from} → {s.to}</span>
                  <span>−{s.co2_saved_kg} kg CO₂ · {s.sugar_g_saved} g sugar · price {s.price_delta > 0 ? "+" : ""}{s.price_delta}</span>
                </li>
              ))}
            </ul>
            <p className="muted small">Estimates use Open Food Facts (per 100 g) and rough category CO₂ factors. Not exact.</p>
          </div>
          <p className="muted small">Basket ID: <code>{result.basket_id}</code></p>
        </section>
      )}
    </>
  );
}
