import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../../contexts/AuthContext';
import { RefreshCw, Layers } from 'lucide-react';

const BASE_URL = 'http://localhost:8000';
const PERIODS = ['1w', '1mo', '3mo', '6mo', 'ytd', '1y'];

const fmt = (v) => `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
const tone = (v) => (v >= 0 ? 'text-emerald-500' : 'text-red-500');

export function PeriodToggle({ period, setPeriod }) {
    return (
        <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-lg flex text-xs">
            {PERIODS.map(p => (
                <button key={p} onClick={() => setPeriod(p)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        period === p
                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                    }`}>
                    {p}
                </button>
            ))}
        </div>
    );
}

function EffectCard({ label, hint, value }) {
    return (
        <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
            <p className={`text-2xl font-extrabold mt-1 ${tone(value)}`}>{fmt(value)}</p>
            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">{hint}</p>
        </div>
    );
}

function EffectBar({ value, max }) {
    const w = max > 0 ? Math.min(50, (Math.abs(value) / max) * 50) : 0;
    return (
        <div className="relative h-2 w-28 bg-gray-100 dark:bg-gray-800 rounded-full">
            <div className="absolute inset-y-0 left-1/2 w-px bg-gray-300 dark:bg-gray-600" />
            <div className={`absolute inset-y-0 rounded-full ${value >= 0 ? 'bg-emerald-500' : 'bg-red-500'}`}
                style={value >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
        </div>
    );
}

export default function AttributionPanel() {
    const { token } = useAuth();
    const [period, setPeriod] = useState('3mo');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [view, setView] = useState('segments');

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await axios.get(`${BASE_URL}/insights/attribution`, {
                    params: { period }, headers: { Authorization: `Bearer ${token}` },
                });
                if (!cancelled) setData(res.data);
            } catch (e) {
                if (!cancelled) setError(e.response?.data?.detail || 'Failed to load attribution.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [token, period]);

    const rows = view === 'segments' ? data?.segments : data?.positions;
    const max = rows ? Math.max(0.0001, ...rows.map(r => Math.abs(r.total))) : 1;

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-primary-500" />
                    Portfolio Attribution <span className="text-xs font-medium text-gray-400">Brinson-Fachler</span>
                </h3>
                <PeriodToggle period={period} setPeriod={setPeriod} />
            </div>

            {loading ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 flex items-center justify-center h-64 shadow-sm">
                    <RefreshCw className="w-6 h-6 text-gray-400 animate-spin" />
                </div>
            ) : error ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 text-sm text-red-500 shadow-sm">{error}</div>
            ) : !data || data.empty ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 flex flex-col items-center justify-center h-64 text-gray-500 shadow-sm">
                    <Layers className="w-10 h-10 mb-3 opacity-20" />
                    <p className="text-sm">No attribution data available</p>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <EffectCard label="Portfolio Return" hint={`Benchmark ${fmt(data.benchmark_return)}`} value={data.portfolio_return} />
                        <EffectCard label="Allocation Effect" hint="Sector weighting decisions" value={data.effects.allocation} />
                        <EffectCard label="Selection Effect" hint="Stock picking within sectors" value={data.effects.selection} />
                        <EffectCard label="Interaction Effect" hint="Weighting × selection combined" value={data.effects.interaction} />
                    </div>

                    <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                                Active return <span className={`font-bold ${tone(data.active_return)}`}>{fmt(data.active_return)}</span>
                                {' '}= allocation + selection + interaction
                            </p>
                            <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-lg flex text-xs">
                                {['segments', 'positions'].map(v => (
                                    <button key={v} onClick={() => setView(v)}
                                        className={`px-2.5 py-1 rounded-md font-medium capitalize transition-colors ${
                                            view === v
                                                ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                                        }`}>
                                        By {v === 'segments' ? 'sector' : 'position'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-left text-xs text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-800">
                                        <th className="py-2 pr-3 font-medium">{view === 'segments' ? 'Sector' : 'Position'}</th>
                                        <th className="py-2 px-3 font-medium text-right">{view === 'segments' ? 'Wt (P / B)' : 'Weight'}</th>
                                        <th className="py-2 px-3 font-medium text-right">{view === 'segments' ? 'Return (P / B)' : 'Return'}</th>
                                        {view === 'positions' && <th className="py-2 px-3 font-medium text-right">Contribution</th>}
                                        <th className="py-2 px-3 font-medium text-right">Alloc</th>
                                        <th className="py-2 px-3 font-medium text-right">Select</th>
                                        <th className="py-2 px-3 font-medium text-right">Interact</th>
                                        <th className="py-2 px-3 font-medium text-right">Total</th>
                                        <th className="py-2 pl-3 font-medium"></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map(r => (
                                        <tr key={r.segment + (r.symbol || '')} className="border-b border-gray-50 dark:border-gray-800/60 last:border-0">
                                            <td className="py-2.5 pr-3 font-semibold text-gray-900 dark:text-white">
                                                {view === 'segments' ? r.segment : (
                                                    <>{r.symbol.replace('-USD', '')} <span className="text-[10px] font-normal text-gray-400">{r.segment}</span></>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3 text-right text-gray-600 dark:text-gray-300">
                                                {view === 'segments'
                                                    ? `${r.portfolio_weight.toFixed(1)}% / ${r.benchmark_weight.toFixed(1)}%`
                                                    : `${r.weight.toFixed(1)}%`}
                                            </td>
                                            <td className="py-2.5 px-3 text-right text-gray-600 dark:text-gray-300">
                                                {view === 'segments'
                                                    ? `${fmt(r.portfolio_return)} / ${fmt(r.benchmark_return)}`
                                                    : <span className={tone(r.return)}>{fmt(r.return)}</span>}
                                            </td>
                                            {view === 'positions' && (
                                                <td className={`py-2.5 px-3 text-right ${tone(r.contribution)}`}>{fmt(r.contribution)}</td>
                                            )}
                                            <td className={`py-2.5 px-3 text-right ${tone(r.allocation)}`}>{fmt(r.allocation)}</td>
                                            <td className={`py-2.5 px-3 text-right ${tone(r.selection)}`}>{fmt(r.selection)}</td>
                                            <td className={`py-2.5 px-3 text-right ${tone(r.interaction)}`}>{fmt(r.interaction)}</td>
                                            <td className={`py-2.5 px-3 text-right font-bold ${tone(r.total)}`}>{fmt(r.total)}</td>
                                            <td className="py-2.5 pl-3"><EffectBar value={r.total} max={max} /></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-4">
                            Benchmark: {data.benchmark_name}. Segments outside the benchmark (e.g. Crypto) are measured against the total benchmark return.
                        </p>
                    </div>
                </>
            )}
        </div>
    );
}
