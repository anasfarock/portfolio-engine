"""
Calendar-Based Analysis.

Reconstructs daily P&L from daily close prices and current holdings quantities
(same backcast method as /portfolio/analytics/performance). Pure functions:
the router supplies a price DataFrame (index=dates, columns=symbols).
"""
from __future__ import annotations

import csv
import io
from datetime import date


def _f(v, n=2):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return 0.0
    if v != v or v in (float("inf"), float("-inf")):
        return 0.0
    return round(v, n)


def compute_daily(close, quantities: dict) -> list:
    """
    close: DataFrame of closes (ffilled). quantities: {symbol: qty}.
    Returns one row per trading day with per-position contribution.
    """
    syms = [s for s in quantities if s in close.columns]
    if not syms or len(close) < 2:
        return []
    diff = close[syms].diff()
    prev = close[syms].shift(1)
    rows = []
    for idx in range(1, len(close)):
        d = close.index[idx]
        positions = []
        pnl = 0.0
        prev_value = 0.0
        for s in syms:
            q = quantities[s]
            p0 = prev[s].iloc[idx]
            dp = diff[s].iloc[idx]
            if p0 != p0 or dp != dp:  # NaN
                continue
            c = float(dp) * q
            pnl += c
            prev_value += float(p0) * q
            positions.append({
                "symbol": s,
                "pnl": _f(c),
                "pct": _f(float(dp) / float(p0) * 100 if p0 else 0.0),
            })
        positions.sort(key=lambda x: abs(x["pnl"]), reverse=True)
        rows.append({
            "date": d.strftime("%Y-%m-%d"),
            "pnl": _f(pnl),
            "pnl_pct": _f(pnl / prev_value * 100 if prev_value else 0.0, 3),
            "positions": positions,
        })
    return rows


def _summarise(days: list) -> dict:
    if not days:
        return {"pnl": 0.0, "pnl_pct": 0.0, "trading_days": 0, "win_days": 0,
                "loss_days": 0, "win_rate": 0.0, "best_day": None, "worst_day": None}
    wins = [d for d in days if d["pnl"] > 0]
    losses = [d for d in days if d["pnl"] < 0]
    # Compounded % return over the span
    growth = 1.0
    for d in days:
        growth *= 1 + d["pnl_pct"] / 100
    best = max(days, key=lambda d: d["pnl"])
    worst = min(days, key=lambda d: d["pnl"])
    return {
        "pnl": _f(sum(d["pnl"] for d in days)),
        "pnl_pct": _f((growth - 1) * 100, 3),
        "trading_days": len(days),
        "win_days": len(wins),
        "loss_days": len(losses),
        "win_rate": _f(len(wins) / len(days) * 100, 1),
        "best_day": {"date": best["date"], "pnl": best["pnl"]},
        "worst_day": {"date": worst["date"], "pnl": worst["pnl"]},
    }


def build_calendar(daily: list, year: int, month: int) -> dict:
    """Filter to a month and add weekly + monthly summaries."""
    prefix = f"{year:04d}-{month:02d}-"
    days = [d for d in daily if d["date"].startswith(prefix)]

    weeks: dict = {}
    for d in days:
        y, w, _ = date.fromisoformat(d["date"]).isocalendar()
        weeks.setdefault((y, w), []).append(d)
    week_rows = []
    for (y, w), ds in sorted(weeks.items()):
        s = _summarise(ds)
        s.update({"week": w, "year": y, "start": ds[0]["date"], "end": ds[-1]["date"]})
        week_rows.append(s)

    # Aggregate position contribution across the month
    contrib: dict = {}
    for d in days:
        for p in d["positions"]:
            contrib[p["symbol"]] = contrib.get(p["symbol"], 0.0) + p["pnl"]
    contributions = sorted(
        [{"symbol": k, "pnl": _f(v)} for k, v in contrib.items()],
        key=lambda x: x["pnl"], reverse=True,
    )

    return {
        "year": year,
        "month": month,
        "days": days,
        "weeks": week_rows,
        "month_summary": _summarise(days),
        "position_contributions": contributions,
    }


def to_csv(cal: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Date", "Day P&L", "Day P&L %", "Top Contributors", "Top Detractors", "Journal Notes"])
    for d in cal["days"]:
        pos = d["positions"]
        top = ", ".join(f"{p['symbol']} {p['pnl']:+.2f}" for p in sorted(pos, key=lambda x: -x["pnl"])[:3] if p["pnl"] > 0)
        bot = ", ".join(f"{p['symbol']} {p['pnl']:+.2f}" for p in sorted(pos, key=lambda x: x["pnl"])[:3] if p["pnl"] < 0)
        w.writerow([d["date"], f"{d['pnl']:.2f}", f"{d['pnl_pct']:.3f}", top, bot, ""])
    return buf.getvalue()


def to_markdown(cal: dict) -> str:
    m = cal["month_summary"]
    title = date(cal["year"], cal["month"], 1).strftime("%B %Y")
    lines = [f"# Trading Journal - {title}", ""]
    lines += [
        "## Monthly Summary", "",
        f"- Net P&L: **{m['pnl']:+.2f}** ({m['pnl_pct']:+.2f}%)",
        f"- Trading days: {m['trading_days']} (wins {m['win_days']}, losses {m['loss_days']}, win rate {m['win_rate']}%)",
    ]
    if m["best_day"]:
        lines.append(f"- Best day: {m['best_day']['date']} ({m['best_day']['pnl']:+.2f})")
        lines.append(f"- Worst day: {m['worst_day']['date']} ({m['worst_day']['pnl']:+.2f})")
    lines += ["", "## Weekly Summary", "", "| Week | Range | P&L | % | Win rate |", "|---|---|---|---|---|"]
    for w in cal["weeks"]:
        lines.append(f"| W{w['week']} | {w['start']} - {w['end']} | {w['pnl']:+.2f} | {w['pnl_pct']:+.2f}% | {w['win_rate']}% |")
    lines += ["", "## Daily Log", ""]
    for d in cal["days"]:
        lines.append(f"### {d['date']}  ({d['pnl']:+.2f} / {d['pnl_pct']:+.2f}%)")
        for p in d["positions"][:5]:
            lines.append(f"- {p['symbol']}: {p['pnl']:+.2f} ({p['pct']:+.2f}%)")
        lines += ["", "**Notes:** ", ""]
    return "\n".join(lines)
