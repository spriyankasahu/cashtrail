import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMinor } from '../shared/money.ts';
import type { CurrencyCode } from '../shared/types.ts';
import type {
  BalanceTrendPoint,
  CashFlowBucket,
  CategorySlice,
  PeriodComparisonPoint,
} from '../local/analytics.ts';

const DARK_TOOLTIP_STYLE = {
  backgroundColor: '#18181B',
  border: '1px solid #27272A',
  borderRadius: '8px',
  color: '#FAFAFA',
  fontSize: '12px',
};

export function SpendingDonutChart({
  slices,
  currency,
  selectedCategoryId,
  onSelectCategory,
}: {
  slices: CategorySlice[];
  currency: CurrencyCode;
  selectedCategoryId: string | null;
  onSelectCategory: (catId: string | null) => void;
}) {
  return (
    <div className="relative h-36 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={slices}
            dataKey="amountMajor"
            nameKey="name"
            innerRadius={44}
            outerRadius={62}
            paddingAngle={2}
            onClick={(entry) => {
              const catId =
                (entry?.payload as { categoryId?: string } | undefined)?.categoryId ??
                (entry as { categoryId?: string } | undefined)?.categoryId;
              if (!catId) return;
              onSelectCategory(selectedCategoryId === catId ? null : catId);
            }}
            className="cursor-pointer"
          >
            {slices.map((entry) => (
              <Cell key={entry.categoryId} fill={entry.color} stroke="none" />
            ))}
          </Pie>
          <Tooltip
            formatter={(val: unknown) => [formatMinor(Math.round(Number(val) * 100), currency), 'Spent']}
            contentStyle={DARK_TOOLTIP_STYLE}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CashFlowBarChart({
  buckets,
  currency,
}: {
  buckets: CashFlowBucket[];
  currency: CurrencyCode;
}) {
  return (
    <div className="h-48 w-full mt-auto">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={buckets} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.18)" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fontSize: 10, fill: '#94A3B8' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => formatMinor(Math.round(v * 100), currency, { compact: true })}
          />
          <Tooltip
            formatter={(val: unknown, name: unknown) => [
              formatMinor(Math.round(Number(val) * 100), currency),
              name === 'incomeMajor' ? 'Income' : 'Expenses',
            ]}
            contentStyle={DARK_TOOLTIP_STYLE}
          />
          <Bar dataKey="incomeMajor" name="Income" fill="#10B981" radius={[3, 3, 0, 0]} maxBarSize={18} />
          <Bar dataKey="expenseMajor" name="Expenses" fill="#F43F5E" radius={[3, 3, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BalanceTrendAreaChart({
  data,
  currency,
}: {
  data: BalanceTrendPoint[];
  currency: CurrencyCode;
}) {
  return (
    <div className="h-44 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="cl-bal-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#059669" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#059669" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.18)" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} minTickGap={22} />
          <YAxis
            tick={{ fontSize: 10, fill: '#94A3B8' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => formatMinor(Math.round(v * 100), currency, { compact: true })}
          />
          <Tooltip
            formatter={(val: unknown) => [formatMinor(Math.round(Number(val) * 100), currency), 'Net Balance']}
            contentStyle={DARK_TOOLTIP_STYLE}
          />
          <Area
            type="monotone"
            dataKey="balanceMajor"
            stroke="#059669"
            strokeWidth={2}
            fill="url(#cl-bal-fill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PeriodComparisonLineChart({
  data,
  currency,
}: {
  data: PeriodComparisonPoint[];
  currency: CurrencyCode;
}) {
  return (
    <div className="h-44 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 6, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.18)" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} minTickGap={22} />
          <YAxis
            tick={{ fontSize: 10, fill: '#94A3B8' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => formatMinor(Math.round(v * 100), currency, { compact: true })}
          />
          <Tooltip
            formatter={(val: unknown, name: unknown) => [
              formatMinor(Math.round(Number(val) * 100), currency),
              String(name),
            ]}
            contentStyle={DARK_TOOLTIP_STYLE}
          />
          <Line type="monotone" dataKey="currentMajor" name="Current" stroke="#0EA5E9" strokeWidth={2} dot={false} connectNulls={false} />
          <Line type="monotone" dataKey="previousMajor" name="Previous" stroke="#94A3B8" strokeWidth={1.6} dot={false} />
          <Line type="monotone" dataKey="yearAgoMajor" name="Year ago" stroke="#F59E0B" strokeWidth={1.6} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
