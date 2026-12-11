import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '../../contexts/AuthContext';
import { RefreshCw, CalendarDays, ChevronLeft, ChevronRight, Download, X } from 'lucide-react';

const BASE_URL = 'http://localhost:8000';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Same emerald/red language as PerformanceHeatmap
function pnlColor(pct, max) {
    if (pct === null || pct === undefined) return 'transparent';
    if (Math.abs(pct) < 0.02) return 'rgba(156,163,175,0.18)';
    const t = Math.min(1, Math.abs(pct) / Math.max(max, 0.5));
    const opacity = 0.18 + t * 0.62;
    return pct > 0 ? `rgba(16,185,129,${opacity})` : `rgba(239,68,68,${opacity})`;
}

const money = (v) => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v) => (v >= 0 ? 'text-emerald-500' : 'text-red-500');

function Stat({ label, value, sub, valueClass = 'text-gray-900 dark:text-white' }) {
    return (
        <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
            <p className={`text-xl font-extrabold mt-1 ${valueClass}`}>{value}</p>
            {sub && <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">{sub}</p>}
        </div>
    );
}

export default function CalendarPanel() {
    const { token } = useAuth();
    const now = new Date();
    const [year, setYear] = useState(now.getFullYear());
    const [month, setMonth] = useState(now.getMonth() + 1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selected, setSelected] = useState(null);
    const [exporting, setExporting] = useState(false);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            setSelected(null);
            try {
                const res = await axios.get(`${BASE_URL}/insights/calendar`, {
                    params: { year, month }, headers: { Authorization: `Bearer ${token}` },
                });
                if (!cancelled) setData(res.data);
            } catch (e) {
                if (!cancelled) setError(e.response?.data?.detail || 'Failed to load calendar.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [token, year, month]);

    const shift = (delta) => {
        const d = new Date(year, month - 1 + delta, 1);
        setYear(d.getFullYear());
        setMonth(d.getMonth() + 1);
    };

    const handleExport = useCallback(async (format) => {
        setExporting(true);
        try {
            const res = await axios.get(`${BASE_URL}/insights/calendar/export`, {
                params: { year, month, format },
                headers: { Authorization: `Bearer ${token}` },
                responseType: 'blob',
            });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = `trading_journal_${year}-${String(month).padStart(2, '0')}.${format}`;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            setError('Export failed.');
        } finally {
            setExporting(false);
        }
    }, [token, year, month]);

    const { cells, maxPct, byDate } = useMemo(() => {
        const byDate = Object.fromEntries((data?.days || []).map(d => [d.date, d]));
        const first = new Date(year, month - 1, 1);
        const lead = (first.getDay() + 6) % 7; // Monday-first
        const total = new Date(year, month, 0).getDate();
        const cells = [];
        for (let i = 0; i < lead; i++) cells.push(null);
        for (let d = 1; d <= total; d++) {
            const key = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ day: d, key, info: byDate[key] || null });
        }
        const maxPct = Math.max(0.5, ...(data?.days || []).map(d => Math.abs(d.pnl_pct)));
        return { cells, maxPct, byDate };
    }, [data, year, month]);

    const monthName = new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const ms = data?.month_summary;
    const sel = selected ? byDate[selected] : null;

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <CalendarDays className="w-5 h-5 text-primary-500" />
                    P&amp;L Calendar
                </h3>
                <div className="flex items-center gap-2">
                    <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-lg flex items-center text-xs">
                        <button onClick={() => shift(-1)} className="p-1 rounded-md text-gray-500 hover:text-gray-900 dark:hover:text-white" aria-label="Previous month"><ChevronLeft className="w-4 h-4" /></button>
                        <span className="px-3 font-medium text-gray-900 dark:text-white min-w-[8.5rem] text-center">{monthName}</span>
                        <button onClick={() => shift(1)} className="p-1 rounded-md text-gray-500 hover:text-gray-900 dark:hover:text-white" aria-label="Next month"><ChevronRight className="w-4 h-4" /></button>
                    </div>
                    {['csv', 'md'].map(f => (
                        <button key={f} onClick={() => handleExport(f)} disabled={exporting || loading || !data?.days?.length}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shadow-sm disabled:opacity-50">
                            <Download className="w-3.5 h-3.5" /> {f === 'csv' ? 'CSV' : 'Journal (MD)'}
                        </button>
                    ))}
                </div>
            </div>

            {loading ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 flex items-center justify-center h-80 shadow-sm">
                    <RefreshCw className="w-6 h-6 text-gray-400 animate-spin" />
                </div>
            ) : error ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 text-sm text-red-500 shadow-sm">{error}</div>
            ) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <Stat label="Month P&L" value={money(ms.pnl)} valueClass={tone(ms.pnl)} sub={`${ms.pnl_pct >= 0 ? '+' : ''}${ms.pnl_pct.toFixed(2)}%`} />
                        <Stat label="Win Rate" value={`${ms.win_rate}%`} sub={`${ms.win_days}W / ${ms.loss_days}L of ${ms.trading_days} days`} />
                        <Stat label="Best Day" value={ms.best_day ? money(ms.best_day.pnl) : '—'} valueClass="text-emerald-500" sub={ms.best_day?.date} />
                        <Stat label="Worst Day" value={ms.worst_day ? money(ms.worst_day.pnl) : '—'} valueClass="text-red-500" sub={ms.worst_day?.date} />
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                            <div className="grid grid-cols-7 gap-1 mb-1">
                                {WEEKDAYS.map(w => <div key={w} className="text-[10px] font-medium text-center text-gray-400 dark:text-gray-500">{w}</div>)}
                            </div>
                            <div className="grid grid-cols-7 gap-1">
                                {cells.map((c, i) => c === null ? <div key={`e${i}`} /> : (
                                    <button key={c.key} disabled={!c.info} onClick={() => setSelected(c.key)}
                                        style={{ background: c.info ? pnlColor(c.info.pnl_pct, maxPct) : 'transparent' }}
                                        className={`aspect-square sm:aspect-[4/3] rounded-md p-1 text-left flex flex-col justify-between transition-all border ${
                                            selected === c.key ? 'border-primary-500' : 'border-gray-100 dark:border-gray-800'
                                        } ${c.info ? 'cursor-pointer hover:brightness-110' : 'cursor-default opacity-60'}`}>
                                        <span className="text-[10px] text-gray-500 dark:text-gray-400">{c.day}</span>
                                        {c.info && (
                                            <span className="text-[10px] sm:text-xs font-bold text-gray-900 dark:text-white leading-tight">
                                                {c.info.pnl >= 0 ? '+' : '-'}${Math.abs(c.info.pnl) >= 1000 ? `${(Math.abs(c.info.pnl) / 1000).toFixed(1)}k` : Math.abs(c.info.pnl).toFixed(0)}
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>
                            <div className="mt-4 flex items-center justify-center gap-2 text-[10px] text-gray-400 dark:text-gray-500">
                                <span>Loss</span>
                                <div className="flex gap-px">
                                    {[-2, -1, -0.4, 0, 0.4, 1, 2].map(v => (
                                        <div key={v} style={{ width: 14, height: 10, background: pnlColor(v, 2), borderRadius: 2 }} />
                                    ))}
                                </div>
                                <span>Profit</span>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm h-fit">
                            {sel ? (
                                <>
                                    <div className="flex items-start justify-between">
                                        <div>
                                            <h4 className="text-sm font-bold text-gray-900 dark:text-white">{new Date(sel.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h4>
                                            <p className={`text-lg font-extrabold ${tone(sel.pnl)}`}>{money(sel.pnl)} <span className="text-xs font-semibold">({sel.pnl_pct >= 0 ? '+' : ''}{sel.pnl_pct.toFixed(2)}%)</span></p>
                                        </div>
                                        <button onClick={() => setSelected(null)} className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white" aria-label="Close"><X className="w-4 h-4" /></button>
                                    </div>
                                    <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-3 mb-2">Contribution by position</p>
                                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                                        {sel.positions.map(p => (
                                            <div key={p.symbol} className="flex justify-between text-xs">
                                                <span className="font-bold text-gray-700 dark:text-gray-200">{p.symbol.replace('-USD', '')}</span>
                                                <span className={tone(p.pnl)}>{money(p.pnl)} <span className="text-gray-400">({p.pct >= 0 ? '+' : ''}{p.pct.toFixed(2)}%)</span></span>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            ) : (
                                <>
                                    <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3">Position contribution — month</h4>
                                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                                        {data.position_contributions.map(p => (
                                            <div key={p.symbol} className="flex justify-between text-xs">
                                                <span className="font-bold text-gray-700 dark:text-gray-200">{p.symbol.replace('-USD', '')}</span>
                                                <span className={tone(p.pnl)}>{money(p.pnl)}</span>
                                            </div>
                                        ))}
                                        {data.position_contributions.length === 0 && <p className="text-sm text-gray-500">No trading data for this month.</p>}
                                    </div>
                                    <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-3">Select a day to see its breakdown.</p>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-3">Weekly Summary</h4>
                        {data.weeks.length === 0 ? <p className="text-sm text-gray-500">No data.</p> : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-left text-xs text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-800">
                                            <th className="py-2 pr-3 font-medium">Week</th>
                                            <th className="py-2 px-3 font-medium">Range</th>
                                            <th className="py-2 px-3 font-medium text-right">P&amp;L</th>
                                            <th className="py-2 px-3 font-medium text-right">Return</th>
                                            <th className="py-2 pl-3 font-medium text-right">Win rate</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.weeks.map(w => (
                                            <tr key={`${w.year}-${w.week}`} className="border-b border-gray-50 dark:border-gray-800/60 last:border-0">
                                                <td className="py-2.5 pr-3 font-semibold text-gray-900 dark:text-white">W{w.week}</td>
                                                <td className="py-2.5 px-3 text-gray-500 dark:text-gray-400">{w.start} → {w.end}</td>
                                                <td className={`py-2.5 px-3 text-right font-semibold ${tone(w.pnl)}`}>{money(w.pnl)}</td>
                                                <td className={`py-2.5 px-3 text-right ${tone(w.pnl_pct)}`}>{w.pnl_pct >= 0 ? '+' : ''}{w.pnl_pct.toFixed(2)}%</td>
                                                <td className="py-2.5 pl-3 text-right text-gray-600 dark:text-gray-300">{w.win_rate}%</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-4">Daily P&amp;L is reconstructed from current holdings and historical closing prices.</p>
                    </div>
                </>
            )}
        </div>
    );
}
