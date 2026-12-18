import { brand } from "@brand";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

type L = { en?: unknown };
const en = (v: L | undefined) => v?.en;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Dashboard banner weather from Environment Canada (free, open data): current temperature and
 * condition, plus today's high. Cached 1 hour.
 */
export async function GET() {
  if (!(await currentUser())) return Response.json({ error: "Not signed in" }, { status: 401 });
  const city = (brand as { weatherCity?: string }).weatherCity;
  if (!city) return Response.json({ off: true });
  try {
    const res = await fetch(`https://api.weather.gc.ca/collections/citypageweather-realtime/items/${encodeURIComponent(city)}?f=json&lang=en`, { next: { revalidate: 3600 } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const p = (await res.json()).properties as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const cc = p.currentConditions ?? {};
    const temp = num(en(cc.temperature?.value));
    const tz = brand.timeZone;
    const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
    const today = day(new Date());
    const weekday = new Date().toLocaleDateString("en-US", { timeZone: tz, weekday: "long" });
    // Today's high: the daytime forecast for today if it's still listed, else the warmest hour left today.
    const forecasts: any[] = p.forecastGroup?.forecasts ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
    const todayFc = forecasts.find((f) => en(f.period?.value) === weekday);
    const fcHigh = num(en(todayFc?.temperatures?.temperature?.find?.((t: { class?: L }) => en(t.class) === "high")?.value));
    const hourly: number[] = (p.hourlyForecastGroup?.hourlyForecasts ?? [])
      .filter((h: { timestamp?: string }) => h.timestamp && day(new Date(h.timestamp)) === today)
      .map((h: { temperature?: { value?: L } }) => num(en(h.temperature?.value)))
      .filter((n: number | null): n is number => n !== null);
    const candidates = [fcHigh, temp, ...hourly].filter((n): n is number => n !== null);
    const high = fcHigh ?? (candidates.length ? Math.max(...candidates) : null);
    const condition = (en(cc.condition) as string | undefined) ?? null;
    const hour = Number(new Date().toLocaleString("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }));
    return Response.json({
      kind: weatherKind(condition, hour >= 7 && hour < 18),
      city: en(p.name) ?? null,
      temp,
      high,
      condition,
      icon: typeof cc.iconCode?.value === "number" ? `https://weather.gc.ca/weathericons/${String(cc.iconCode.value).padStart(2, "0")}.gif` : null,
    });
  } catch (err) {
    console.error("[weather]", err);
    return Response.json({ error: "Weather unavailable" }, { status: 502 });
  }
}

/** Banner background: sunny, cloudy, rain, snow, or night (clear after dark). */
function weatherKind(condition: string | null, daytime: boolean) {
  const c = (condition ?? "").toLowerCase();
  if (/snow|flurr|blizzard|ice pellet|hail/.test(c)) return "snow";
  if (/rain|drizzle|shower|thunder/.test(c)) return "rain";
  if (/cloud|overcast|fog|mist|haze|smoke/.test(c) && !/mainly sunny|mainly clear|few clouds/.test(c)) return "cloudy";
  return daytime ? "sunny" : "night";
}
