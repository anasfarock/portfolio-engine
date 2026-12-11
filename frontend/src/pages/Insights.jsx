import React, { useState } from 'react';
import { Layers, Lightbulb, CalendarDays, Sparkles } from 'lucide-react';
import AttributionPanel from '../components/insights/AttributionPanel';
import RecommendationsPanel from '../components/insights/RecommendationsPanel';
import CalendarPanel from '../components/insights/CalendarPanel';

const TABS = [
  { id: 'attribution',     label: 'Attribution',     icon: Layers },
  { id: 'recommendations', label: 'Recommendations', icon: Lightbulb },
  { id: 'calendar',        label: 'P&L Calendar',    icon: CalendarDays },
];

export default function Insights() {
  const [activeTab, setActiveTab] = useState('attribution');

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
          <Sparkles className="w-7 h-7 text-primary-500" />
          Portfolio Insights
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          Performance attribution, evidence-based recommendations and your daily P&amp;L journal.
        </p>
      </div>

      <div className="flex overflow-x-auto border-b border-gray-100 dark:border-gray-800 mb-6 scrollbar-hide">
        {TABS.map((tab) => {
          const TabIcon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-3 font-semibold text-sm border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
              }`}
            >
              <TabIcon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'attribution' && <AttributionPanel />}
      {activeTab === 'recommendations' && <RecommendationsPanel />}
      {activeTab === 'calendar' && <CalendarPanel />}
    </div>
  );
}
