// The charts of Štatistiky, drawn with Recharts. Each Fuel keeps its own color on every chart, and every value in a
// tooltip, an axis or a legend is formatted the sk-SK way.
import { Notice, Section } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCost } from '../format';
import type { Fuel } from '../generated/prisma/enums';
import { formatConsumption, formatUnitPrice } from '../refuelings/refuelings-format';
import { FUELS } from '../vehicles/fuel';
import type { CategoryCost, MonthStatistics } from './statistics';

/**
 * The categorical colors in their fixed, colorblind-checked order. A Fuel takes the slot of its place in the fixed list,
 * so it has the same color on every Vehicle and chart.
 */
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
/** Expenses of the Categories past the last color, folded together. */
const OTHER = '#9ca3af';
const GRID = '#e5e7eb';
const AXIS_TEXT = '#57585c';
const TEXT = '#222';

/** A legend entry in the text color: the colored mark beside it carries the series. */
const legendText = (value: string) => <span style={{ color: TEXT }}>{value}</span>;

/** A tooltip value in EUR. */
const costTooltip = (value: unknown) => (typeof value === 'number' ? formatCost(value.toFixed(2)) : String(value));

const fuelColor = (fuel: Fuel) => SERIES[FUELS.indexOf(fuel)];

const axisNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 2 });

/** A chart's box: full width, never taller than a phone screen. */
const CHART_STYLE = { width: '100%', aspectRatio: 1.6, maxHeight: '22rem' };

const AXIS_PROPS = { tick: { fill: AXIS_TEXT, fontSize: 12 }, stroke: GRID, tickLine: false } as const;

/** `2026-03` as `mar 2026`. */
function useMonthLabel() {
    const { t } = useTranslation();
    return (month: string) => `${t(`statistics.months.${month.slice(5, 7)}`)} ${month.slice(0, 4)}`;
}

/** One line per Fuel over the months, of the figure `pick` takes from each month; a month without it leaves a gap. */
function FuelLinesChart({
    testId,
    title,
    months,
    fuels,
    pick,
    format,
    empty
}: Readonly<{
    testId: string;
    title: string;
    months: MonthStatistics[];
    fuels: Fuel[];
    pick: (month: MonthStatistics) => Partial<Record<Fuel, string>>;
    format: (value: string, fuel: Fuel) => string;
    empty: string;
}>) {
    const { t } = useTranslation();
    const monthLabel = useMonthLabel();
    const data = months.map((month) => ({
        month: monthLabel(month.month),
        ...Object.fromEntries(fuels.map((fuel) => [fuel, pick(month)[fuel] === undefined ? null : Number(pick(month)[fuel])]))
    }));
    const shown = fuels.filter((fuel) => months.some((month) => pick(month)[fuel] !== undefined));
    return (
        <Section title={title}>
            {shown.length === 0 ? (
                <Notice data-testid={`${testId}-empty`}>{empty}</Notice>
            ) : (
                <div data-testid={testId}>
                    <LineChart
                        responsive
                        style={CHART_STYLE}
                        data={data}
                        margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
                    >
                        <CartesianGrid
                            stroke={GRID}
                            vertical={false}
                        />
                        <XAxis
                            dataKey='month'
                            // Keeps the first and last points clear of the chart's edges.
                            padding={{ left: 16, right: 16 }}
                            {...AXIS_PROPS}
                        />
                        <YAxis
                            {...AXIS_PROPS}
                            axisLine={false}
                            tickFormatter={(value: number) => axisNumber.format(value)}
                        />
                        <Tooltip
                            formatter={(value, _name, item) =>
                                typeof value === 'number' ? format(String(value), item.dataKey as Fuel) : value
                            }
                        />
                        {shown.length > 1 && <Legend formatter={legendText} />}
                        {shown.map((fuel) => (
                            <Line
                                key={fuel}
                                type='monotone'
                                dataKey={fuel}
                                name={t(`vehicles.fuel.${fuel}`)}
                                stroke={fuelColor(fuel)}
                                strokeWidth={2}
                                dot={{ r: 4, fill: fuelColor(fuel), strokeWidth: 0 }}
                                activeDot={{ r: 5 }}
                                connectNulls
                            />
                        ))}
                    </LineChart>
                </div>
            )}
        </Section>
    );
}

/** Consumption by month, one line per Fuel. */
export function ConsumptionChart({ months, fuels, estimate }: Readonly<{ months: MonthStatistics[]; fuels: Fuel[]; estimate: boolean }>) {
    const { t } = useTranslation();
    return (
        <FuelLinesChart
            testId='statistics-consumption'
            title={t(estimate ? 'statistics.charts.consumptionEstimate' : 'statistics.charts.consumption')}
            months={months}
            fuels={fuels}
            pick={(month) => month.consumption}
            format={formatConsumption}
            empty={t('statistics.charts.noConsumption')}
        />
    );
}

/** The amount-weighted average Unit price by month, one line per Fuel. */
export function UnitPriceChart({ months, fuels }: Readonly<{ months: MonthStatistics[]; fuels: Fuel[] }>) {
    const { t } = useTranslation();
    return (
        <FuelLinesChart
            testId='statistics-unit-price'
            title={t('statistics.charts.unitPrice')}
            months={months}
            fuels={fuels}
            pick={(month) => month.unitPrice}
            format={formatUnitPrice}
            empty={t('statistics.charts.noRefuelings')}
        />
    );
}

/** The most Categories with a color of their own; the rest are folded into one slice. */
const MAX_CATEGORY_SLICES = SERIES.length - 1;

/** Expenses by Category as a donut. */
export function ExpensesByCategoryChart({ categories }: Readonly<{ categories: CategoryCost[] }>) {
    const { t } = useTranslation();
    // The largest Categories keep a slice of their own, colored in the order of their names.
    const largest = new Set(
        [...categories]
            .sort((a, b) => Number(b.cost) - Number(a.cost))
            .slice(0, categories.length > SERIES.length ? MAX_CATEGORY_SLICES : SERIES.length)
            .map(({ categoryId }) => categoryId)
    );
    const own = categories.filter(({ categoryId }) => largest.has(categoryId));
    const rest = categories.filter(({ categoryId }) => !largest.has(categoryId));
    const data = [
        ...own.map(({ name, cost }, index) => ({ name, value: Number(cost), fill: SERIES[index] })),
        ...(rest.length > 0
            ? [{ name: t('statistics.charts.otherCategories'), value: rest.reduce((sum, { cost }) => sum + Number(cost), 0), fill: OTHER }]
            : [])
    ];
    return (
        <Section title={t('statistics.charts.expensesByCategory')}>
            {data.length === 0 ? (
                <Notice data-testid='statistics-expenses-by-category-empty'>{t('statistics.charts.noExpenses')}</Notice>
            ) : (
                <div data-testid='statistics-expenses-by-category'>
                    <PieChart
                        responsive
                        style={CHART_STYLE}
                    >
                        <Pie
                            data={data}
                            dataKey='value'
                            nameKey='name'
                            innerRadius='55%'
                            outerRadius='85%'
                            stroke='#fff'
                            strokeWidth={2}
                        />
                        <Tooltip formatter={costTooltip} />
                        <Legend formatter={legendText} />
                    </PieChart>
                </div>
            )}
        </Section>
    );
}

/** Monthly Refueling and Expense costs as stacked bars. */
export function MonthlyCostsChart({ months }: Readonly<{ months: MonthStatistics[] }>) {
    const { t } = useTranslation();
    const monthLabel = useMonthLabel();
    const data = months.map((month) => ({
        month: monthLabel(month.month),
        refuelings: Number(month.refuelingCost),
        expenses: Number(month.expenseCost)
    }));
    return (
        <Section title={t('statistics.charts.monthlyCosts')}>
            <div data-testid='statistics-monthly-costs'>
                <BarChart
                    responsive
                    style={CHART_STYLE}
                    data={data}
                    margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
                >
                    <CartesianGrid
                        stroke={GRID}
                        vertical={false}
                    />
                    <XAxis
                        dataKey='month'
                        {...AXIS_PROPS}
                    />
                    <YAxis
                        {...AXIS_PROPS}
                        axisLine={false}
                        tickFormatter={(value: number) => axisNumber.format(value)}
                    />
                    <Tooltip
                        cursor={{ fill: GRID, fillOpacity: 0.5 }}
                        formatter={costTooltip}
                    />
                    <Legend formatter={legendText} />
                    <Bar
                        dataKey='refuelings'
                        name={t('statistics.charts.refuelings')}
                        stackId='costs'
                        maxBarSize={48}
                        fill={SERIES[0]}
                        stroke='#fff'
                        strokeWidth={1}
                    />
                    <Bar
                        dataKey='expenses'
                        name={t('statistics.charts.expenses')}
                        stackId='costs'
                        maxBarSize={48}
                        fill={SERIES[1]}
                        stroke='#fff'
                        strokeWidth={1}
                        radius={[4, 4, 0, 0]}
                    />
                </BarChart>
            </div>
        </Section>
    );
}
