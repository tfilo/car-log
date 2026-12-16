// The charts of Štatistiky, drawn with Recharts. Each Fuel keeps its own color on every chart, and every value in a
// tooltip, an axis or a legend is formatted the sk-SK way.
import { Notice, Section } from '@tfilo/tope-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCost, NBSP } from '../format';
import type { Fuel } from '../generated/prisma/enums';
import { formatConsumption, formatUnitPrice } from '../refuelings/refuelings-format';
import { FUEL_UNIT, FUELS } from '../vehicles/fuel';
import type { CategoryCost, MonthStatistics } from './statistics';

/**
 * The categorical colors in their fixed, colorblind-checked order. A Fuel takes the slot of its place in the fixed list,
 * so it has the same color on every Vehicle and chart.
 */
const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
/** Expenses of the Categories past the last color, folded together. */
const OTHER = '#9ca3af';
const GRID = '#e5e7eb';
const AXIS_TEXT = '#57585c';
const TEXT = '#222';

/** A legend entry in the text color: the colored mark beside it carries the series. */
const legendText = (value: string) => <span style={{ color: TEXT }}>{value}</span>;

/** A tooltip value in EUR. */
const costTooltip = (value: unknown) => (typeof value === 'number' ? formatCost(value.toFixed(2)) : String(value));

const fuelColor = (fuel: Fuel) => SERIES_COLORS[FUELS.indexOf(fuel)];

const axisNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 2 });

/** A chart's box: full width, never taller than a phone screen. */
const CHART_STYLE = { width: '100%', aspectRatio: 1.6, maxHeight: '22rem' };

/** The room around a chart with month axes. */
const CHART_MARGIN = { top: 8, right: 16, bottom: 0, left: 0 };

const AXIS_PROPS = { tick: { fill: AXIS_TEXT, fontSize: 12 }, stroke: GRID, tickLine: false } as const;

/** The value axis: as wide as its labels, each a number in `unit` when the chart has one. */
function valueAxisProps(unit: string | null) {
    return {
        ...AXIS_PROPS,
        width: 'auto',
        axisLine: false,
        tickFormatter: (value: number) => (unit === null ? axisNumber.format(value) : `${axisNumber.format(value)}${NBSP}${unit}`)
    } as const;
}

/** The month axis and tooltip title: `2026-03` as `mar 2026` on the axis and as `Marec 2026` in the tooltip. */
function useMonthProps() {
    const { t } = useTranslation();
    return {
        axis: { dataKey: 'month', tickFormatter: (month: string) => `${t(`statistics.months.${month.slice(5, 7)}`)} ${month.slice(0, 4)}` },
        labelFormatter: (month: ReactNode) =>
            typeof month === 'string' ? `${t(`statistics.monthNames.${month.slice(5, 7)}`)} ${month.slice(0, 4)}` : month
    };
}

/** One line per Fuel over the months, of the figure `pick` takes from each month; a month without it leaves a gap. */
function FuelLinesChart({
    testId,
    title,
    months,
    fuels,
    pick,
    format,
    unit,
    empty
}: Readonly<{
    testId: string;
    title: string;
    months: MonthStatistics[];
    fuels: Fuel[];
    pick: (month: MonthStatistics) => Partial<Record<Fuel, string>>;
    format: (value: string, fuel: Fuel) => string;
    unit: (fuel: Fuel) => string;
    empty: string;
}>) {
    const { t } = useTranslation();
    const monthProps = useMonthProps();
    const data = months.map((month) => ({
        month: month.month,
        ...Object.fromEntries(fuels.map((fuel) => [fuel, pick(month)[fuel] === undefined ? null : Number(pick(month)[fuel])]))
    }));
    const shown = fuels.filter((fuel) => months.some((month) => pick(month)[fuel] !== undefined));
    // Fuels in different units share the axis, so its labels then show numbers only; the tooltip still has the units.
    const units = new Set(shown.map(unit));
    const axisUnit = units.size === 1 ? [...units][0] : null;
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
                        margin={CHART_MARGIN}
                    >
                        <CartesianGrid
                            stroke={GRID}
                            vertical={false}
                        />
                        <XAxis
                            {...monthProps.axis}
                            // Keeps the first and last points clear of the chart's edges.
                            padding={{ left: 16, right: 16 }}
                            {...AXIS_PROPS}
                        />
                        <YAxis {...valueAxisProps(axisUnit)} />
                        <Tooltip
                            labelFormatter={monthProps.labelFormatter}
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
            unit={(fuel) => `${FUEL_UNIT[fuel]}/100${NBSP}km`}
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
            unit={(fuel) => `€/${FUEL_UNIT[fuel]}`}
            empty={t('statistics.charts.noRefuelings')}
        />
    );
}

/** The most Categories with a color of their own; the rest are folded into one slice. */
const MAX_CATEGORY_SLICES = SERIES_COLORS.length - 1;

/** Expenses by Category as a donut. */
export function ExpensesByCategoryChart({ categories }: Readonly<{ categories: CategoryCost[] }>) {
    const { t } = useTranslation();
    // The largest Categories keep a slice of their own, colored in the order of their names.
    const largest = new Set(
        [...categories]
            .sort((a, b) => Number(b.cost) - Number(a.cost))
            .slice(0, categories.length > SERIES_COLORS.length ? MAX_CATEGORY_SLICES : SERIES_COLORS.length)
            .map(({ categoryId }) => categoryId)
    );
    const withSlice = categories.filter(({ categoryId }) => largest.has(categoryId));
    const folded = categories.filter(({ categoryId }) => !largest.has(categoryId));
    const data = [
        ...withSlice.map(({ name, cost }, index) => ({ name, value: Number(cost), fill: SERIES_COLORS[index] })),
        ...(folded.length > 0
            ? [
                  {
                      name: t('statistics.charts.otherCategories'),
                      value: folded.reduce((sum, { cost }) => sum + Number(cost), 0),
                      fill: OTHER
                  }
              ]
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
    const monthProps = useMonthProps();
    const data = months.map((month) => ({
        month: month.month,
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
                    margin={CHART_MARGIN}
                >
                    <CartesianGrid
                        stroke={GRID}
                        vertical={false}
                    />
                    <XAxis
                        {...monthProps.axis}
                        {...AXIS_PROPS}
                    />
                    <YAxis {...valueAxisProps('€')} />
                    <Tooltip
                        labelFormatter={monthProps.labelFormatter}
                        cursor={{ fill: GRID, fillOpacity: 0.5 }}
                        formatter={costTooltip}
                    />
                    <Legend formatter={legendText} />
                    <Bar
                        dataKey='refuelings'
                        name={t('statistics.charts.refuelings')}
                        stackId='costs'
                        maxBarSize={48}
                        fill={SERIES_COLORS[0]}
                        stroke='#fff'
                        strokeWidth={1}
                    />
                    <Bar
                        dataKey='expenses'
                        name={t('statistics.charts.expenses')}
                        stackId='costs'
                        maxBarSize={48}
                        fill={SERIES_COLORS[1]}
                        stroke='#fff'
                        strokeWidth={1}
                        radius={[4, 4, 0, 0]}
                    />
                </BarChart>
            </div>
        </Section>
    );
}
