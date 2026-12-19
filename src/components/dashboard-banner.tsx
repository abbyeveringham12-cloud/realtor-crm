"use client";

import { brand } from "@brand";
import { useEffect, useMemo, useState } from "react";

type Kind = "sunny" | "cloudy" | "rain" | "snow" | "night";
type Weather = { kind?: Kind; city: string | null; temp: number | null; high: number | null; condition: string | null; icon: string | null };

const deg = (n: number | null) => (n === null ? "--" : `${Math.round(n)}°C`);

const BG: Record<Kind, string> = {
  sunny: "linear-gradient(110deg,#f59e0b,#fde047,#fbbf24,#fb923c,#f59e0b)",
  cloudy: "linear-gradient(110deg,#4b5563,#9ca3af,#6b7280,#94a3b8,#4b5563)",
  rain: "linear-gradient(180deg,#1e293b,#334155)",
  snow: "linear-gradient(180deg,#1e3a5f,#475569)",
  night: "",
};

const CSS = `
.wx-pan{background-size:300% 100%;animation:wx-pan 18s ease-in-out infinite alternate}
@keyframes wx-pan{from{background-position:0% 50%}to{background-position:100% 50%}}
.wx-rays{position:absolute;inset:-150% -10%;background:repeating-conic-gradient(from 0deg at 85% 50%,rgba(255,255,255,.22) 0 6deg,transparent 6deg 18deg);animation:wx-spin 40s linear infinite;transform-origin:85% 50%}
@keyframes wx-spin{to{transform:rotate(360deg)}}
.wx-cloud{position:absolute;border-radius:9999px;background:rgba(255,255,255,.18);filter:blur(6px);animation:wx-drift linear infinite}
@keyframes wx-drift{from{transform:translateX(-30vw)}to{transform:translateX(110vw)}}
.wx-drop{position:absolute;top:-20px;width:1.5px;height:14px;background:linear-gradient(transparent,rgba(186,230,253,.85));animation:wx-fall linear infinite}
@keyframes wx-fall{to{transform:translate(-10px,90px)}}
.wx-flake{position:absolute;top:-10px;border-radius:9999px;background:#fff;opacity:.85;animation:wx-snow linear infinite}
@keyframes wx-snow{0%{transform:translate(0,0)}25%{transform:translate(6px,20px)}50%{transform:translate(-4px,40px)}75%{transform:translate(5px,60px)}100%{transform:translate(0,80px)}}
@media (prefers-reduced-motion:reduce){.wx-pan,.wx-rays,.wx-cloud,.wx-drop,.wx-flake{animation:none}}
`;

/** Animated weather layer behind the banner content. */
function WeatherBackdrop({ kind }: { kind: Kind }) {
  // Random positions are made once per kind, on the client only (weather loads after mount).
  const bits = useMemo(() => Array.from({ length: kind === "rain" ? 70 : 45 }, () => [Math.random(), Math.random(), Math.random()]), [kind]);
  if (kind === "night") return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`absolute inset-0 ${kind === "sunny" || kind === "cloudy" ? "wx-pan" : ""}`} style={{ backgroundImage: BG[kind] }} />
      {kind === "sunny" && <div className="wx-rays" />}
      {kind === "cloudy" &&
        [0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="wx-cloud" style={{ top: `${(i * 23) % 70 - 10}%`, width: 120 + i * 30, height: 34 + (i % 3) * 10, animationDuration: `${30 + i * 9}s`, animationDelay: `${-i * 11}s` }} />
        ))}
      {kind === "rain" &&
        bits.map(([x, d, s], i) => <span key={i} className="wx-drop" style={{ left: `${x * 104}%`, animationDuration: `${0.55 + s * 0.4}s`, animationDelay: `${-d * 1.5}s` }} />)}
      {kind === "snow" &&
        bits.map(([x, d, s], i) => {
          const size = 2 + s * 3;
          return <span key={i} className="wx-flake" style={{ left: `${x * 100}%`, width: size, height: size, animationDuration: `${4 + (1 - s) * 5}s`, animationDelay: `${-d * 9}s` }} />;
        })}
    </div>
  );
}

/** Thin banner at the top of the dashboard: live clock and date, current temperature and today's high, over a background that shows the weather. */
export function DashboardBanner() {
  const [now, setNow] = useState<Date | null>(null);
  const [w, setW] = useState<Weather | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    const load = () =>
      fetch("/api/weather")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          // ?wx=sunny|cloudy|rain|snow|night previews a background.
          const force = new URLSearchParams(window.location.search).get("wx");
          if (d && !d.off) setW(force ? { ...d, kind: force } : d);
        })
        .catch(() => {});
    load();
    const wt = setInterval(load, 60 * 60_000); // hourly
    return () => {
      clearInterval(t);
      clearInterval(wt);
    };
  }, []);

  const tz = brand.timeZone;
  const kind: Kind = w?.kind ?? "night";
  const sunny = kind === "sunny";
  const sub = sunny ? "text-brand-navy/75" : "text-white/80";
  return (
    <div className={`relative isolate overflow-hidden rounded-xl bg-brand-navy shadow-sm ${sunny ? "text-brand-navy" : "text-white"}`}>
      <style>{CSS}</style>
      <WeatherBackdrop kind={kind} />
      <div className="relative flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 [text-shadow:0_1px_2px_rgba(0,0,0,.25)]" style={sunny ? { textShadow: "0 1px 1px rgba(255,255,255,.4)" } : undefined}>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{now ? now.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }) : "--:--"}</span>
          <span className={`text-sm ${sub}`}>{now ? now.toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }) : ""}</span>
        </div>
        {w && (
          <div className="flex items-center gap-3 sm:ml-auto">
            {w.icon && <img src={w.icon} alt="" width={30} height={30} className="size-7 rounded bg-white/90 p-0.5" />}
            <span className="text-2xl font-semibold tabular-nums">{deg(w.temp)}</span>
            <span className={`text-sm leading-tight ${sub}`}>
              {w.condition ?? ""}
              <br />
              High {deg(w.high)}{w.city ? ` · ${w.city}` : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
