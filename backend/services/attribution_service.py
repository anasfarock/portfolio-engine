"""
Portfolio Attribution Engine (Brinson-Fachler).

Pure-math functions (no I/O) live at the top so they can be unit-tested; the
`build_attribution` helper at the bottom wires them to price history.

Segments are sectors (see services.news_service.TICKER_MAP). The benchmark is a
sector-weighted S&P 500 proxy built from SPDR sector ETFs. Segments that do not
exist in the benchmark (Crypto, Forex, ...) get benchmark weight 0 and use the
total benchmark return as their reference return, so their contribution shows up
entirely as interaction (a pure "active bet" outside the benchmark universe).

Per segment i (weights w, segment returns r, total benchmark return Rb):
    Allocation   A_i = (wp_i - wb_i) * (rb_i - Rb)
    Selection    S_i =  wb_i * (rp_i - rb_i)
    Interaction  I_i = (wp_i - wb_i) * (rp_i - rb_i)
    A + S + I summed over segments == Rp - Rb  (exact).

Position j in segment s (u = wp_j / wp_s):
    allocation_j  = u * A_s
    selection_j   = wb_s * u * (r_j - rb_s)
    interaction_j = (wp_s - wb_s) * u * (r_j - rb_s)
    Summed over j in s these equal A_s, S_s and I_s.
"""
from __future__ import annotations

# Normalise the app's finer sector tags onto benchmark segments
SECTOR_NORMALISE = {
    "Technology": "Technology",
    "Financial": "Financial",
    "Consumer": "Consumer",
    "Retail": "Consumer",
    "Automotive": "Consumer",
    "Crypto": "Crypto",
    "Forex": "Forex",
    "Macro": "Other",
}

# Approximate S&P 500 sector weights -> SPDR sector ETF proxy
BENCHMARK_SEGMENTS = {
    "Technology": {"etf": "XLK", "weight": 0.32},
    "Financial": {"etf": "XLF", "weight": 0.13},
    "Consumer": {"etf": "XLY", "weight": 0.11},
    "Healthcare": {"etf": "XLV", "weight": 0.11},
    "Communication": {"etf": "XLC", "weight": 0.09},
    "Industrials": {"etf": "XLI", "weight": 0.09},
    "Staples": {"etf": "XLP", "weight": 0.06},
    "Energy": {"etf": "XLE", "weight": 0.04},
    "Other": {"etf": "SPY", "weight": 0.05},
}


def normalise_sector(sector: str | None, asset_class: str | None = None) -> str:
    if (asset_class or "").lower() == "crypto":
        return "Crypto"
    return SECTOR_NORMALISE.get(sector or "", "Other")


def benchmark_weights() -> dict:
    total = sum(v["weight"] for v in BENCHMARK_SEGMENTS.values())
    return {k: v["weight"] / total for k, v in BENCHMARK_SEGMENTS.items()}


def brinson_fachler(segments: dict, total_bench_return: float) -> dict:
    """
    segments: {name: {wp, wb, rp, rb}} with returns as decimals (0.05 = 5%).
    Returns per-segment effects and totals (all decimals).
    """
    rows = []
    tot_a = tot_s = tot_i = 0.0
    for name, s in segments.items():
        wp, wb, rp, rb = s["wp"], s["wb"], s["rp"], s["rb"]
        a = (wp - wb) * (rb - total_bench_return)
        sel = wb * (rp - rb)
        inter = (wp - wb) * (rp - rb)
        rows.append({
            "segment": name,
            "portfolio_weight": wp,
            "benchmark_weight": wb,
            "portfolio_return": rp,
            "benchmark_return": rb,
            "allocation": a,
            "selection": sel,
            "interaction": inter,
            "total": a + sel + inter,
        })
        tot_a += a
        tot_s += sel
        tot_i += inter
    return {
        "segments": rows,
        "allocation": tot_a,
        "selection": tot_s,
        "interaction": tot_i,
        "total_active": tot_a + tot_s + tot_i,
    }


def position_attribution(positions: list, seg_effects: dict) -> list:
    """
    positions: [{symbol, segment, weight, ret}]  (weight = share of total portfolio)
    seg_effects: {segment: {wp, wb, rb, allocation}}
    """
    out = []
    for p in positions:
        s = seg_effects.get(p["segment"])
        if not s or s["wp"] <= 0:
            continue
        u = p["weight"] / s["wp"]
        excess = p["ret"] - s["rb"]
        alloc = u * s["allocation"]
        sel = s["wb"] * u * excess
        inter = (s["wp"] - s["wb"]) * u * excess
        out.append({
            "symbol": p["symbol"],
            "segment": p["segment"],
            "weight": p["weight"],
            "return": p["ret"],
            "contribution": p["weight"] * p["ret"],
            "allocation": alloc,
            "selection": sel,
            "interaction": inter,
            "total": alloc + sel + inter,
        })
    return out


def _r(v, n=4):
    return round(float(v), n)


def compute_attribution(positions_in: list, seg_bench_returns: dict) -> dict:
    """
    positions_in: [{symbol, segment, start_value, ret}]  (ret decimal over period)
    seg_bench_returns: {benchmark segment: decimal return}
    """
    total_start = sum(p["start_value"] for p in positions_in)
    if total_start <= 0:
        return {"empty": True}

    bw = benchmark_weights()
    # Weighted S&P proxy return
    bench_total = sum(bw[k] * seg_bench_returns.get(k, 0.0) for k in bw)

    # Portfolio segment aggregation
    seg_val: dict = {}
    seg_ret_num: dict = {}
    for p in positions_in:
        seg_val[p["segment"]] = seg_val.get(p["segment"], 0.0) + p["start_value"]
        seg_ret_num[p["segment"]] = seg_ret_num.get(p["segment"], 0.0) + p["start_value"] * p["ret"]

    all_segments = set(seg_val) | set(bw)
    segments = {}
    for name in all_segments:
        wp = seg_val.get(name, 0.0) / total_start
        rp = (seg_ret_num[name] / seg_val[name]) if seg_val.get(name) else 0.0
        wb = bw.get(name, 0.0)
        # Outside-benchmark segments (Crypto/Forex) reference the total benchmark return
        rb = seg_bench_returns.get(name, bench_total) if name in bw else bench_total
        # No holdings: portfolio return in segment defaults to benchmark segment return
        if not seg_val.get(name):
            rp = rb
        segments[name] = {"wp": wp, "wb": wb, "rp": rp, "rb": rb}

    port_total = sum(s["wp"] * s["rp"] for s in segments.values())
    bf = brinson_fachler(segments, bench_total)

    positions = [{
        "symbol": p["symbol"],
        "segment": p["segment"],
        "weight": p["start_value"] / total_start,
        "ret": p["ret"],
    } for p in positions_in]
    seg_effects = {
        r["segment"]: {
            "wp": r["portfolio_weight"], "wb": r["benchmark_weight"],
            "rb": r["benchmark_return"], "allocation": r["allocation"],
        } for r in bf["segments"]
    }
    pos_rows = position_attribution(positions, seg_effects)

    seg_rows = [r for r in bf["segments"] if r["portfolio_weight"] > 0 or r["benchmark_weight"] > 0]
    seg_rows.sort(key=lambda r: abs(r["total"]), reverse=True)
    pos_rows.sort(key=lambda r: r["total"], reverse=True)

    def pct(v):  # decimal -> percent, rounded
        return _r(v * 100, 3)

    return {
        "empty": False,
        "portfolio_return": pct(port_total),
        "benchmark_return": pct(bench_total),
        "active_return": pct(port_total - bench_total),
        "effects": {
            "allocation": pct(bf["allocation"]),
            "selection": pct(bf["selection"]),
            "interaction": pct(bf["interaction"]),
            "total": pct(bf["total_active"]),
        },
        "segments": [{
            "segment": r["segment"],
            "portfolio_weight": pct(r["portfolio_weight"]),
            "benchmark_weight": pct(r["benchmark_weight"]),
            "portfolio_return": pct(r["portfolio_return"]),
            "benchmark_return": pct(r["benchmark_return"]),
            "allocation": pct(r["allocation"]),
            "selection": pct(r["selection"]),
            "interaction": pct(r["interaction"]),
            "total": pct(r["total"]),
        } for r in seg_rows],
        "positions": [{
            "symbol": r["symbol"],
            "segment": r["segment"],
            "weight": pct(r["weight"]),
            "return": pct(r["return"]),
            "contribution": pct(r["contribution"]),
            "allocation": pct(r["allocation"]),
            "selection": pct(r["selection"]),
            "interaction": pct(r["interaction"]),
            "total": pct(r["total"]),
        } for r in pos_rows],
    }
