import React, { useEffect, useMemo, useState } from "react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { csvParse } from "d3-dsv";

const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString() : "–");
const num = (v) => {
  if (v == null) return NaN;
  const s = String(v).replace(/,/g, "").trim();
  const x = Number(s);
  return Number.isFinite(x) ? x : NaN;
};

// Palette
const COLORS = {
  bev: "#4f46e5",     // indigo-600
  phev: "#06b6d4",    // cyan-500
  all: "#f59e0b",     // amber-500 
  grid: "#e5e7eb",    // gray-200
  barFrom: "#0ea5e9", // sky-500
  barTo: "#0369a1",   // sky-800
};

// Data loading with IEA-style support 
function useCsvData(url) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const parsed = csvParse(text);

        const cols = parsed.columns.map((c) => c.toLowerCase());
        const isIEA =
          cols.includes("region") &&
          cols.includes("category") &&
          cols.includes("parameter") &&
          cols.includes("powertrain") &&
          cols.includes("year") &&
          cols.includes("unit") &&
          cols.includes("value");

        const hasTidy =
          (cols.includes("powertrain") || cols.includes("drivetrain") || cols.includes("type")) &&
          (cols.includes("sales") || cols.includes("units") || cols.includes("value") || cols.includes("ev_sales"));

        const hasWide = cols.includes("bev") || cols.includes("phev");

        let rows = [];

        if (isIEA) {
          rows = parsed
            .filter(
              (r) =>
                String(r.category).toLowerCase() === "historical" &&
                String(r.parameter).toLowerCase() === "ev sales" &&
                /vehicle/i.test(String(r.unit)) &&
                /^(bev|phev)$/i.test(String(r.powertrain))
            )
            .map((r) => ({
              year: num(r.year),
              region: String(r.region ?? "World"),
              country: String(r.region ?? "Unknown"),
              powertrain: String(r.powertrain).toUpperCase(),
              sales: num(r.value),
            }));
        } else if (hasTidy) {
          rows = parsed.map((r) => {
            let pt = String(
              r.Powertrain ?? r.powertrain ?? r.Drivetrain ?? r.Fuel ?? r.Type ?? ""
            ).toUpperCase();
            if (/BATTERY/.test(pt) || /^BEV$/.test(pt)) pt = "BEV";
            else if (/PLUG/.test(pt) || /^PHEV$/.test(pt)) pt = "PHEV";
            const year =
              num(r.Year ?? r.year) ||
              (r.Date ? num(String(r.Date).slice(0, 4)) : NaN);
            const units = num(
              r.Sales ?? r.sales ?? r.Units ?? r.units ?? r.Value ?? r.value ?? r.EV_Sales
            );
            return {
              year,
              region: String(r.Region ?? r.region ?? "World"),
              country: String(r.Country ?? r.country ?? r.Market ?? r.market ?? r.Region ?? r.region ?? "Unknown"),
              powertrain: pt,
              sales: units,
            };
          });
        } else if (hasWide) {
          rows = parsed.flatMap((r) => {
            const year =
              num(r.Year ?? r.year) ||
              (r.Date ? num(String(r.Date).slice(0, 4)) : NaN);
            const region = String(r.Region ?? r.region ?? "World");
            const country = String(r.Country ?? r.country ?? r.Market ?? r.market ?? region);
            const bev = num(r.BEV ?? r.bev);
            const phev = num(r.PHEV ?? r.phev);
            const out = [];
            if (Number.isFinite(bev)) out.push({ year, region, country, powertrain: "BEV", sales: bev });
            if (Number.isFinite(phev)) out.push({ year, region, country, powertrain: "PHEV", sales: phev });
            return out;
          });
        } else {
          rows = [];
        }

        rows = rows
          .filter((d) => d.powertrain === "BEV" || d.powertrain === "PHEV")
          .filter((d) => Number.isFinite(d.year) && Number.isFinite(d.sales))
          .map((d) => ({ ...d, sales: d.sales / 1000 })); // thousands

        if (alive) setData(rows);
      } catch {
        if (alive) setData([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [url]);

  return data;
}

function usePrepared(data) {
  return useMemo(() => {
    if (!data || !data.length) {
      return {
        years: [],
        totalsByYear: [],
        latest: null,
        latestTotals: 0,
        yoy: 0,
        latestShares: [],
        byCountryLatest: [],
        stackedArea: [],
      };
    }
    const uniq = (arr) => [...new Set(arr)];
    const years = uniq(data.map((d) => d.year)).sort((a, b) => a - b);
    const countries = uniq(data.map((d) => d.country));
    const powertrains = uniq(data.map((d) => d.powertrain));

    const totalsByYear = years.map((y) => ({
      year: y,
      total: data.filter((d) => d.year === y).reduce((s, d) => s + d.sales, 0),
      BEV: data.filter((d) => d.year === y && d.powertrain === "BEV").reduce((s, d) => s + d.sales, 0),
      PHEV: data.filter((d) => d.year === y && d.powertrain === "PHEV").reduce((s, d) => s + d.sales, 0),
    }));

    const latest = years[years.length - 1] ?? null;
    const prev = years[years.length - 2] ?? null;
    const latestTotals = latest ? totalsByYear.find((r) => r.year === latest)?.total || 0 : 0;
    const prevTotals = prev ? totalsByYear.find((r) => r.year === prev)?.total || 0 : 0;
    const yoy = prevTotals ? ((latestTotals - prevTotals) / prevTotals) * 100 : 0;

    const latestShares = powertrains.map((p) => ({
      name: p,
      value: latest ? data.filter((d) => d.year === latest && d.powertrain === p).reduce((s, d) => s + d.sales, 0) : 0,
    }));

    const byCountryLatest = latest
      ? countries
          .map((c) => ({
            country: c,
            sales: data.filter((d) => d.year === latest && d.country === c).reduce((s, d) => s + d.sales, 0),
          }))
          .sort((a, b) => b.sales - a.sales)
          .slice(0, 8)
      : [];

    const stackedArea = years.map((y) => ({
      year: y,
      BEV: data.filter((d) => d.year === y && d.powertrain === "BEV").reduce((s, d) => s + d.sales, 0),
      PHEV: data.filter((d) => d.year === y && d.powertrain === "PHEV").reduce((s, d) => s + d.sales, 0),
    }));

    return { years, totalsByYear, latest, latestTotals, yoy, latestShares, byCountryLatest, stackedArea };
  }, [data]);
}

// ---------- UI bits ----------
function KPI({ label, value, sub, color = "border-indigo-500" }) {
  return (
    <div className={`p-4 rounded-2xl bg-white shadow-sm border border-gray-100 ${"border-l-4"} ${color}`}>
      <div className="text-sm text-gray-500">{label}</div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-1">{sub}</div>}
    </div>
  );
}

function SectionCard({ title, desc, children }) {
  return (
    <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold">{title}</h3>
        {desc && <p className="text-xs text-gray-500 max-w-[60ch] text-right">{desc}</p>}
      </div>
      {children}
    </div>
  );
}

export default function App() {
  const raw = useCsvData("/data/ev_sales.csv");
  const loading = raw === null;
  const { totalsByYear, latest, latestTotals, yoy, latestShares, byCountryLatest, stackedArea } = usePrepared(raw || []);
  const [ptFilter, setPtFilter] = useState("All");

  const pieTotal = latestShares.reduce((s, d) => s + d.value, 0);
  const trendData =
    ptFilter === "All"
      ? totalsByYear.map(({ year, total }) => ({ year, value: total }))
      : stackedArea.map((r) => ({ year: r.year, value: r[ptFilter] }));

  const trendColor =
    ptFilter === "BEV" ? COLORS.bev : ptFilter === "PHEV" ? COLORS.phev : COLORS.all;

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 text-gray-900">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <header className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">Global EV Adoption</h1>
          <p className="text-sm text-gray-600 mt-1">
            A concise story of EV momentum{latest ? ` (latest year ${latest})` : ""}.
          </p>
        </header>

        {loading ? (
          <div className="min-h-[50vh] grid place-items-center text-gray-600">
            <div className="text-sm">Loading EV data…</div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <section className="lg:col-span-5">
                <SectionCard title="Latest at a Glance" desc="Primary KPIs anchored at top-left for fast comprehension.">
                  <div className="grid grid-cols-2 gap-3">
                    <KPI
                      label="EV sales (thousands)"
                      value={fmt(latestTotals)}
                      sub={latest ? `Year: ${latest}` : ""}
                      color="border-amber-500"
                    />
                    <KPI
                      label="YoY growth"
                      value={`${yoy > 0 ? "+" : ""}${yoy.toFixed(1)}%`}
                      sub={latest ? `vs. ${latest - 1}` : ""}
                      color="border-sky-500"
                    />
                    <KPI
                      label="BEV share"
                      value={pieTotal ? `${(((latestShares.find((s) => s.name === "BEV")?.value || 0) / pieTotal) * 100).toFixed(1)}%` : "–"}
                      sub="of latest EV sales"
                      color="border-indigo-600"
                    />
                    <KPI
                      label="Top market"
                      value={byCountryLatest[0]?.country || "–"}
                      sub="by latest-year volume"
                      color="border-cyan-500"
                    />
                  </div>
                  <p className="text-sm text-gray-600 mt-3">Adoption is accelerating with BEVs leading volume.</p>
                </SectionCard>
              </section>

              <section className="lg:col-span-7">
                <SectionCard title="Adoption Trend" desc="Toggle to compare trajectories. Clean axes and minimal gridlines.">
                  <div className="flex items-center gap-2 text-sm">
                    {["All", "BEV", "PHEV"].map((k) => (
                      <button
                        key={k}
                        onClick={() => setPtFilter(k)}
                        className={`px-3 py-1.5 rounded-full border text-xs ${
                          ptFilter === k ? "bg-gray-900 text-white border-gray-900" : "bg-white border-gray-200"
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trendData} margin={{ top: 10, right: 10, bottom: 0, left: -10 }}>
                        <defs>
                          <linearGradient id="trendGrad" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor={trendColor} stopOpacity="0.2" />
                            <stop offset="100%" stopColor={trendColor} stopOpacity="1" />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="value" stroke="url(#trendGrad)" strokeWidth={3} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </SectionCard>
              </section>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mt-4">
              <section className="lg:col-span-5">
                <SectionCard title={`Powertrain Mix${latest ? ` (${latest})` : ""}`} desc="Quick share snapshot for latest year.">
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={latestShares} dataKey="value" nameKey="name" outerRadius={95}>
                          {latestShares.map((entry, i) => {
                            const name = entry.name?.toUpperCase?.() || "";
                            const fill = name === "BEV" ? COLORS.bev : COLORS.phev;
                            return <Cell key={i} fill={fill} />;
                          })}
                        </Pie>
                        <Legend
                          verticalAlign="bottom"
                          height={36}
                          formatter={(v) => (
                            <span style={{ fontSize: 12 }}>
                              {v === "BEV" ? "BEV" : "PHEV"}
                            </span>
                          )}
                        />
                        <Tooltip formatter={(v) => fmt(v)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </SectionCard>
              </section>

              <section className="lg:col-span-7">
                <SectionCard title="Market Leaders (Top 8, latest year)" desc="Sorted bars reduce scan effort; tooltips for exact values.">
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={byCountryLatest} margin={{ top: 10, right: 10, bottom: 0, left: -10 }}>
                        <defs>
                          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={COLORS.barFrom} />
                            <stop offset="100%" stopColor={COLORS.barTo} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="country" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip formatter={(v) => fmt(v)} />
                        <Bar dataKey="sales" fill="url(#barGrad)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </SectionCard>
              </section>
            </div>

            <section className="mt-4">
              <SectionCard title="What this means" desc="Human-centered takeaways to close the scan path.">
                <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">
                  <li><span className="font-medium">Acceleration:</span> Growth since 2021 suggests entry into early-majority markets.</li>
                  <li><span className="font-medium">BEV leadership:</span> BEVs outpace PHEVs, reflecting range gains and charging buildout.</li>
                  <li><span className="font-medium">Concentration risk:</span> Reliance on top markets implies sensitivity to policy and supply shifts.</li>
                </ul>
              </SectionCard>
            </section>
          </>
        )}

        <footer className="text-[11px] text-gray-500 mt-6">Built with React, Recharts, Tailwind, and d3-dsv.</footer>
      </div>
    </div>
  );
}
