type Plot = { x: number; y: number; width: number; height: number };

export function chartScale(values: readonly number[], integer = false, intervals = 4) {
  const max = values.reduce((largest, value) => Math.max(largest, value), 0);
  const raw = max / intervals;
  const power = raw > 0 ? 10 ** Math.floor(Math.log10(raw)) : 1;
  const step = Math.max(integer ? 1 : 0.01,
    max === 0 ? (integer ? 1 : 0.25) : ([1, 2, 2.5, 5, 10].find((n) =>
      n >= raw / power && (!integer || Number.isInteger(n * power))) ?? 10) * power);
  const count = max === 0 ? intervals : Math.ceil(max / step);
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
}

// Ambos extremos se incluyen; repartir índices evita dos etiquetas juntas al final.
export function lineLabelIndices(count: number, usableWidth: number, minSpacing = 46) {
  if (count <= 1 || usableWidth < minSpacing) return count > 0 ? [0] : [];
  const indexStep = Math.ceil(minSpacing * (count - 1) / usableWidth);
  const intervals = Math.floor((count - 1) / indexStep);
  return Array.from({ length: intervals + 1 }, (_, index) => Math.round(index * (count - 1) / intervals));
}

export function lineGeometry(values: readonly number[], plot: Plot, max: number) {
  const points = values.map((value, index) => ({
    x: plot.x + (values.length === 1 ? plot.width / 2 : index * plot.width / (values.length - 1)),
    y: plot.y + plot.height * (1 - value / (max || 1)),
  }));
  return {
    points,
    path: points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" "),
  };
}

export function groupedBarGeometry(groups: readonly (readonly number[])[], plot: Plot, max: number) {
  const slotWidth = plot.width / Math.max(groups.length, 1);
  return groups.map((values, index) => {
    const center = plot.x + slotWidth * (index + 0.5);
    const step = Math.min(42, slotWidth * 0.88 / Math.max(values.length, 1));
    const width = Math.max(1, step - 5);
    return {
      center,
      bars: values.map((value, series) => {
        const height = value * plot.height / (max || 1);
        return { x: center + (series - (values.length - 1) / 2) * step - width / 2,
          y: plot.y + plot.height - height, width, height };
      }),
    };
  });
}

export function donutGeometry(values: readonly number[], center: number, outer: number, inner: number) {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  const point = (angle: number, radius: number) =>
    `${center + radius * Math.cos(angle)} ${center + radius * Math.sin(angle)}`;
  const origin = -Math.PI / 2;
  let accumulated = 0;
  return values.flatMap<{ index: number; path: string | null }>((value, index) => {
    if (value <= 0) return [];
    if (value === total) return [{ index, path: null }];
    const start = origin + 2 * Math.PI * accumulated / total;
    accumulated += value;
    const end = origin + 2 * Math.PI * accumulated / total;
    const large = value > total / 2 ? 1 : 0;
    const path = `M ${point(start, outer)} A ${outer} ${outer} 0 ${large} 1 ${point(end, outer)}`
      + ` L ${point(end, inner)} A ${inner} ${inner} 0 ${large} 0 ${point(start, inner)} Z`;
    return [{ index, path }];
  });
}

export function reasonSliceKey(slice: { esOtros: boolean; motivoId: string | null }) {
  return slice.esOtros ? "sintetico:otros" : slice.motivoId === null ? "sin-motivo" : `motivo:${slice.motivoId}`;
}
