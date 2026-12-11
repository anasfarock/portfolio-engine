"""
Insights Router — Attribution, Recommendations, Calendar analysis.
Purely additive: reuses the helpers and auth conventions of routers.portfolio.
"""
from fastapi import APIRouter, Depends, HTTPException, Response
from typing import Annotated
from datetime import date, timedelta
import time
import calendar as _cal

import models
from auth import get_current_user, db_dependency
from routers.portfolio import _map_symbols_for_yf, _extract_close
from services.news_service import TICKER_MAP
from services.attribution_service import compute_attribution, normalise_sector, BENCHMARK_SEGMENTS
from services.recommendation_service import generate_recommendations
from services import calendar_service

router = APIRouter(prefix="/insights", tags=["Insights"])

VALID_PERIODS = {"1w": "5d", "1mo": "1mo", "3mo": "3mo", "6mo": "6mo", "ytd": "ytd", "1y": "1y"}
_PRICE_CACHE: dict = {}
_TTL = 300


def _download(symbols: list, **kwargs):
    """yfinance download with a small in-memory TTL cache."""
    import yfinance as yf
    key = (tuple(sorted(symbols)), tuple(sorted(kwargs.items())))
    hit = _PRICE_CACHE.get(key)
    if hit and time.time() - hit[0] < _TTL:
        return hit[1]
    raw = yf.download(symbols, progress=False, **kwargs)
    if raw is not None and not raw.empty:
        _PRICE_CACHE[key] = (time.time(), raw)
    return raw


def _holdings(db, user):
    assets = db.query(models.Asset).filter(models.Asset.user_id == user.id).all()
    qty: dict = {}
    cls: dict = {}
    for a in assets:
        q = float(a.quantity or 0)
        if q > 0:
            qty[a.symbol] = qty.get(a.symbol, 0.0) + q
            cls[a.symbol] = a.asset_class
    return assets, qty, cls


def _sector_for(symbol: str, asset_class: str) -> str:
    clean = symbol.replace("-USD", "").replace("=X", "")
    return normalise_sector(TICKER_MAP.get(clean), asset_class)


def _attribution(db, user, period: str) -> dict:
    if period not in VALID_PERIODS:
        raise HTTPException(status_code=400, detail=f"period must be one of {list(VALID_PERIODS)}")
    assets, qty, cls = _holdings(db, user)
    if not qty:
        return {"empty": True, "period": period}

    yf_symbols, mapping = _map_symbols_for_yf(assets)
    etfs = sorted({v["etf"] for v in BENCHMARK_SEGMENTS.values()})
    try:
        raw = _download(sorted(set(yf_symbols + etfs)), period=VALID_PERIODS[period])
        if raw.empty:
            return {"empty": True, "period": period}
        close = _extract_close(raw, sorted(set(yf_symbols + etfs))).ffill()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Attribution price fetch failed: {e}")

    seg_bench = {}
    for seg, v in BENCHMARK_SEGMENTS.items():
        col = close.get(v["etf"])
        if col is not None:
            s = col.dropna()
            if len(s) >= 2 and s.iloc[0] > 0:
                seg_bench[seg] = float(s.iloc[-1] / s.iloc[0] - 1)

    positions = []
    for yf_sym, sym in mapping.items():
        if yf_sym not in close.columns or sym not in qty:
            continue
        s = close[yf_sym].dropna()
        if len(s) < 2 or s.iloc[0] <= 0:
            continue
        positions.append({
            "symbol": sym,
            "segment": _sector_for(sym, cls.get(sym)),
            "start_value": float(s.iloc[0]) * qty[sym],
            "ret": float(s.iloc[-1] / s.iloc[0] - 1),
        })
    result = compute_attribution(positions, seg_bench)
    result["period"] = period
    result["method"] = "Brinson-Fachler"
    result["benchmark_name"] = "S&P 500 sector proxy (SPDR sector ETFs)"
    return result


@router.get("/attribution")
def get_attribution(
    current_user: Annotated[models.User, Depends(get_current_user)],
    db: db_dependency,
    period: str = "3mo",
):
    return _attribution(db, current_user, period)


@router.get("/recommendations")
def get_recommendations(
    current_user: Annotated[models.User, Depends(get_current_user)],
    db: db_dependency,
    period: str = "3mo",
):
    attr = _attribution(db, current_user, period)
    if attr.get("empty"):
        out = generate_recommendations(attr, {})
        out["period"] = period
        return out
    from services.sentiment_service import get_holding_sentiment
    sentiments = {}
    for p in attr["positions"][:20]:
        try:
            s = get_holding_sentiment(p["symbol"], db)
            sentiments[p["symbol"]] = {"score": s.get("score"), "label": s.get("label", "Neutral")}
        except Exception:
            continue
    out = generate_recommendations(attr, sentiments)
    out["period"] = period
    out["effects"] = attr["effects"]
    out["portfolio_return"] = attr["portfolio_return"]
    out["benchmark_return"] = attr["benchmark_return"]
    return out


def _calendar(db, user, year: int, month: int) -> dict:
    if not 1 <= month <= 12 or not 2000 <= year <= 2100:
        raise HTTPException(status_code=400, detail="Invalid year/month")
    assets, qty, _ = _holdings(db, user)
    if not qty:
        return calendar_service.build_calendar([], year, month)
    yf_symbols, mapping = _map_symbols_for_yf(assets)
    first = date(year, month, 1)
    last = date(year, month, _cal.monthrange(year, month)[1])
    start = first - timedelta(days=10)  # prior close for the first day's change
    end = min(last, date.today()) + timedelta(days=1)
    if start > date.today():
        return calendar_service.build_calendar([], year, month)
    try:
        raw = _download(yf_symbols, start=start.isoformat(), end=end.isoformat())
        if raw.empty:
            return calendar_service.build_calendar([], year, month)
        close = _extract_close(raw, yf_symbols).rename(columns=mapping)
        close = close.dropna(axis=1, how="all").ffill()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Calendar price fetch failed: {e}")
    daily = calendar_service.compute_daily(close, qty)
    return calendar_service.build_calendar(daily, year, month)


@router.get("/calendar")
def get_calendar(
    current_user: Annotated[models.User, Depends(get_current_user)],
    db: db_dependency,
    year: int | None = None,
    month: int | None = None,
):
    today = date.today()
    return _calendar(db, current_user, year or today.year, month or today.month)


@router.get("/calendar/export")
def export_calendar(
    current_user: Annotated[models.User, Depends(get_current_user)],
    db: db_dependency,
    year: int,
    month: int,
    format: str = "csv",
):
    cal = _calendar(db, current_user, year, month)
    if format == "md":
        body, mime, ext = calendar_service.to_markdown(cal), "text/markdown", "md"
    elif format == "csv":
        body, mime, ext = calendar_service.to_csv(cal), "text/csv", "csv"
    else:
        raise HTTPException(status_code=400, detail="format must be csv or md")
    return Response(
        content=body,
        media_type=mime,
        headers={"Content-Disposition": f"attachment; filename=trading_journal_{year}-{month:02d}.{ext}"},
    )
