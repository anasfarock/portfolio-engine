"""
Recommendation Engine.

Consumes the attribution output plus per-symbol sentiment and produces
evidence-based recommendations and a short narrative summary. Pure functions;
the router supplies attribution and sentiment so this module does no I/O.
"""
from __future__ import annotations

OVERWEIGHT_PP = 5.0        # segment overweight vs benchmark, percentage points
CONCENTRATION_PCT = 25.0   # single position share of portfolio
UNDERPERFORM_PP = 1.0      # position total active effect below -1pp


def alignment_score(position_return_pct: float, sentiment_score: float | None) -> float:
    """
    0-100: how well a holding agrees with prevailing sentiment/trend.
    Sentiment (0-100, 50 neutral) and period return are mapped to [-1, 1];
    agreement raises the score, disagreement lowers it.
    """
    s = 0.0 if sentiment_score is None else max(-1.0, min(1.0, (sentiment_score - 50.0) / 50.0))
    t = max(-1.0, min(1.0, position_return_pct / 10.0))
    if sentiment_score is None:
        return round(50 + 50 * t * 0.5, 1)  # trend only, damped
    agreement = 1.0 - abs(s - t) / 2.0       # 1 = same, 0 = opposite
    strength = (abs(s) + abs(t)) / 2.0
    direction = 1 if (s + t) >= 0 else -1
    return round(max(0.0, min(100.0, 50 + direction * 50 * strength * agreement + (agreement - 0.5) * 10)), 1)


def _fmt(v: float) -> str:
    return f"{v:+.2f}%"


def generate_recommendations(attr: dict, sentiments: dict) -> dict:
    """
    attr: output of compute_attribution (percent units)
    sentiments: {symbol: {"score": float, "label": str}}
    """
    if attr.get("empty"):
        return {"recommendations": [], "alignment": [], "summary": "No holdings to analyse yet."}

    recs = []
    positions = attr["positions"]
    segments = attr["segments"]

    # ---- Alignment scoring per position
    alignment = []
    for p in positions:
        sent = sentiments.get(p["symbol"]) or {}
        score = alignment_score(p["return"], sent.get("score"))
        alignment.append({
            "symbol": p["symbol"],
            "score": score,
            "sentiment_score": sent.get("score"),
            "sentiment_label": sent.get("label", "N/A"),
            "return": p["return"],
        })
    align_map = {a["symbol"]: a for a in alignment}

    # ---- Overweight segments dragging performance
    for s in segments:
        over = s["portfolio_weight"] - s["benchmark_weight"]
        if over >= OVERWEIGHT_PP:
            drag = s["allocation"] < 0 or s["benchmark_return"] < attr["benchmark_return"]
            recs.append({
                "type": "overweight",
                "severity": "high" if drag else "medium",
                "action": "Reduce" if drag else "Monitor",
                "target": s["segment"],
                "title": f"{s['segment']} is overweight by {over:.1f}pp",
                "reason": (
                    f"Portfolio holds {s['portfolio_weight']:.1f}% vs {s['benchmark_weight']:.1f}% benchmark. "
                    f"Allocation effect {_fmt(s['allocation'])}; segment benchmark return "
                    f"{_fmt(s['benchmark_return'])} vs total {_fmt(attr['benchmark_return'])}."
                ),
                "evidence": [
                    f"Weight gap: {over:+.1f}pp",
                    f"Allocation effect: {_fmt(s['allocation'])}",
                    f"Interaction effect: {_fmt(s['interaction'])}",
                ],
            })

    # ---- Underweight segments that are beating the benchmark
    for s in segments:
        under = s["benchmark_weight"] - s["portfolio_weight"]
        if under >= OVERWEIGHT_PP and s["benchmark_return"] > attr["benchmark_return"]:
            recs.append({
                "type": "underweight",
                "severity": "low",
                "action": "Consider adding",
                "target": s["segment"],
                "title": f"{s['segment']} is underweight but outperforming",
                "reason": (
                    f"Benchmark {s['segment']} returned {_fmt(s['benchmark_return'])} vs "
                    f"{_fmt(attr['benchmark_return'])} overall; you hold {s['portfolio_weight']:.1f}% "
                    f"vs {s['benchmark_weight']:.1f}%. Missed allocation effect {_fmt(s['allocation'])}."
                ),
                "evidence": [
                    f"Weight gap: {-under:+.1f}pp",
                    f"Segment excess vs benchmark: {_fmt(s['benchmark_return'] - attr['benchmark_return'])}",
                ],
            })

    # ---- Position-level: underperformers and concentration
    for p in positions:
        a = align_map.get(p["symbol"], {})
        sent_txt = (
            f"sentiment {a['sentiment_label']} ({a['sentiment_score']:.0f}/100)"
            if a.get("sentiment_score") is not None else "no sentiment data"
        )
        if p["total"] <= -UNDERPERFORM_PP:
            bearish = a.get("sentiment_score") is not None and a["sentiment_score"] < 45
            recs.append({
                "type": "underperformer",
                "severity": "high" if bearish else "medium",
                "action": "Review / trim" if bearish else "Review",
                "target": p["symbol"],
                "title": f"{p['symbol']} is dragging performance",
                "reason": (
                    f"{p['symbol']} returned {_fmt(p['return'])} and cost {_fmt(p['total'])} of active return "
                    f"(selection {_fmt(p['selection'])}, interaction {_fmt(p['interaction'])}). "
                    f"Current {sent_txt}."
                ),
                "evidence": [
                    f"Weight: {p['weight']:.1f}%",
                    f"Total active effect: {_fmt(p['total'])}",
                    f"Alignment score: {a.get('score', 'N/A')}/100",
                ],
            })
        elif p["total"] >= UNDERPERFORM_PP and a.get("score", 0) >= 60:
            recs.append({
                "type": "winner",
                "severity": "low",
                "action": "Hold",
                "target": p["symbol"],
                "title": f"{p['symbol']} is a confirmed winner",
                "reason": (
                    f"{p['symbol']} added {_fmt(p['total'])} of active return and is supported by {sent_txt}."
                ),
                "evidence": [f"Return: {_fmt(p['return'])}", f"Alignment score: {a['score']}/100"],
            })
        if p["weight"] >= CONCENTRATION_PCT:
            recs.append({
                "type": "concentration",
                "severity": "high" if p["weight"] >= 40 else "medium",
                "action": "Diversify",
                "target": p["symbol"],
                "title": f"{p['symbol']} is {p['weight']:.0f}% of the portfolio",
                "reason": (
                    f"A single position above {CONCENTRATION_PCT:.0f}% makes results depend on one name. "
                    f"It contributed {_fmt(p['contribution'])} to the portfolio return."
                ),
                "evidence": [f"Weight: {p['weight']:.1f}%", f"Contribution: {_fmt(p['contribution'])}"],
            })
        # Sentiment/trend divergence
        if a.get("sentiment_score") is not None and a["score"] < 35 and p["total"] > -UNDERPERFORM_PP:
            recs.append({
                "type": "divergence",
                "severity": "medium",
                "action": "Watch",
                "target": p["symbol"],
                "title": f"{p['symbol']} trend and sentiment disagree",
                "reason": f"Period return {_fmt(p['return'])} conflicts with {sent_txt}; alignment {a['score']}/100.",
                "evidence": [f"Alignment score: {a['score']}/100"],
            })

    order = {"high": 0, "medium": 1, "low": 2}
    recs.sort(key=lambda r: order[r["severity"]])
    for i, r in enumerate(recs, 1):
        r["id"] = i

    return {
        "recommendations": recs,
        "alignment": sorted(alignment, key=lambda a: a["score"], reverse=True),
        "summary": build_summary(attr, recs),
    }


def build_summary(attr: dict, recs: list) -> str:
    if attr.get("empty"):
        return "No holdings to analyse yet."
    e = attr["effects"]
    parts = [
        f"Your portfolio returned {_fmt(attr['portfolio_return'])} versus {_fmt(attr['benchmark_return'])} "
        f"for the benchmark, an active return of {_fmt(attr['active_return'])}."
    ]
    drivers = sorted(
        [("allocation (sector weighting)", e["allocation"]),
         ("selection (stock picking)", e["selection"]),
         ("interaction", e["interaction"])],
        key=lambda kv: abs(kv[1]), reverse=True,
    )
    parts.append(f"The largest driver was {drivers[0][0]} at {_fmt(drivers[0][1])}.")
    if attr["positions"]:
        best, worst = attr["positions"][0], attr["positions"][-1]
        parts.append(f"Best position: {best['symbol']} ({_fmt(best['total'])}); weakest: {worst['symbol']} ({_fmt(worst['total'])}).")
    high = sum(1 for r in recs if r["severity"] == "high")
    parts.append(f"{high} high-priority action(s) flagged." if high else "No high-priority issues detected.")
    return " ".join(parts)
