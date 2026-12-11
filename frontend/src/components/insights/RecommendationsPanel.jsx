import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../../contexts/AuthContext';
import { RefreshCw, Lightbulb, AlertTriangle, TrendingDown, TrendingUp, PieChart, Eye, CheckCircle2 } from 'lucide-react';
import { PeriodToggle } from './AttributionPanel';

const BASE_URL = 'http://localhost:8000';

const SEVERITY = {
    high:   'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400',
    medium: 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400',
    low:    'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400',
};
const TYPE_ICON = {
    overweight: PieChart, underweight: TrendingUp, underperformer: TrendingDown,
    winner: CheckCircle2, concentration: AlertTriangle, divergence: Eye,
};

function scoreColor(s) {
    if (s >= 65) return 'bg-emerald-500';
    if (s >= 40) return 'bg-amber-500';
    return 'bg-red-500';
}

export default function RecommendationsPanel() {
    const { token } = useAuth();
    const [period, setPeriod] = useState('3mo');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await axios.get(`${BASE_URL}/insights/recommendations`, {
                    params: { period }, headers: { Authorization: `Bearer ${token}` },
                });
                if (!cancelled) setData(res.data);
            } catch (e) {
                if (!cancelled) setError(e.response?.data?.detail || 'Failed to load recommendations.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [token, period]);

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Lightbulb className="w-5 h-5 text-amber-500" />
                    Recommendations
                </h3>
                <PeriodToggle period={period} setPeriod={setPeriod} />
            </div>

            {loading ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 flex items-center justify-center h-64 shadow-sm">
                    <RefreshCw className="w-6 h-6 text-gray-400 animate-spin" />
                </div>
            ) : error ? (
                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 text-sm text-red-500 shadow-sm">{error}</div>
            ) : (
                <>
                    <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Attribution Summary</p>
                        <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{data.summary}</p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 space-y-3">
                            {data.recommendations.length === 0 ? (
                                <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 flex flex-col items-center justify-center h-48 text-gray-500 shadow-sm">
                                    <CheckCircle2 className="w-10 h-10 mb-3 opacity-20" />
                                    <p className="text-sm">No recommendations — portfolio looks balanced</p>
                                </div>
                            ) : data.recommendations.map(r => {
                                const Icon = TYPE_ICON[r.type] || Lightbulb;
                                return (
                                    <div key={r.id} className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-start gap-3">
                                                <div className={`p-2 rounded-lg ${SEVERITY[r.severity]}`}><Icon className="w-4 h-4" /></div>
                                                <div>
                                                    <p className="font-semibold text-gray-900 dark:text-white text-sm">{r.title}</p>
                                                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{r.reason}</p>
                                                </div>
                                            </div>
                                            <span className={`shrink-0 text-[11px] font-semibold px-2 py-1 rounded-md ${SEVERITY[r.severity]}`}>{r.action}</span>
                                        </div>
                                        <ul className="mt-3 flex flex-wrap gap-2">
                                            {r.evidence.map((e, i) => (
                                                <li key={i} className="text-[11px] px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">{e}</li>
                                            ))}
                                        </ul>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="bg-white dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm h-fit">
                            <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-1">Sentiment Alignment</h4>
                            <p className="text-[11px] text-gray-400 dark:text-gray-500 mb-4">How well each holding agrees with current sentiment and trend (0–100).</p>
                            <div className="space-y-3">
                                {data.alignment.map(a => (
                                    <div key={a.symbol}>
                                        <div className="flex justify-between text-xs mb-1">
                                            <span className="font-bold text-gray-700 dark:text-gray-200">{a.symbol.replace('-USD', '')}
                                                <span className="font-normal text-gray-400 ml-1">{a.sentiment_label}</span></span>
                                            <span className="text-gray-500 dark:text-gray-400">{a.score}</span>
                                        </div>
                                        <div className="h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full">
                                            <div className={`h-full rounded-full ${scoreColor(a.score)}`} style={{ width: `${a.score}%` }} />
                                        </div>
                                    </div>
                                ))}
                                {data.alignment.length === 0 && <p className="text-sm text-gray-500">No holdings.</p>}
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
