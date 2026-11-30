// Cálculos do rodapé das colunas (estilo Notion/ClickUp): contar, somar, média etc. Funções puras.

export type CalcKind =
  | "none"
  | "count"
  | "filled"
  | "empty"
  | "percentFilled"
  | "unique"
  | "sum"
  | "avg"
  | "median"
  | "min"
  | "max"
  | "range"
  | "earliest"
  | "latest"
  | "checked"
  | "percentChecked";

/** Natureza dos valores de uma coluna; define quais cálculos fazem sentido. */
export type CalcDomain = "any" | "number" | "money" | "date" | "checkbox";

export const CALC_LABEL: Record<CalcKind, string> = {
  none: "Nenhum",
  count: "Contar tudo",
  filled: "Contar preenchidos",
  empty: "Contar vazios",
  percentFilled: "% preenchido",
  unique: "Valores únicos",
  sum: "Soma",
  avg: "Média",
  median: "Mediana",
  min: "Mínimo",
  max: "Máximo",
  range: "Amplitude",
  earliest: "Mais antiga",
  latest: "Mais recente",
  checked: "Marcados",
  percentChecked: "% marcados",
};

const BASE: CalcKind[] = ["none", "count", "filled", "empty", "percentFilled", "unique"];
const NUMERIC: CalcKind[] = ["sum", "avg", "median", "min", "max", "range"];

export function calcOptions(domain: CalcDomain): CalcKind[] {
  if (domain === "number" || domain === "money") return [...BASE, ...NUMERIC];
  if (domain === "date") return [...BASE, "earliest", "latest"];
  if (domain === "checkbox") return ["none", "count", "checked", "percentChecked"];
  return BASE;
}

const isFilled = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0) && v !== false;

export type CalcResult = { kind: CalcKind; value: number | string | null; format: "int" | "percent" | "number" | "money" | "date" };

/** Calcula `kind` sobre os valores de uma coluna (um por tarefa; vazio = null/undefined/[]). */
export function computeCalc(kind: CalcKind, values: unknown[], domain: CalcDomain): CalcResult {
  const filled = values.filter(isFilled);
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const numFormat = domain === "money" ? "money" : "number";
  const sorted = [...nums].sort((a, b) => a - b);
  switch (kind) {
    case "none":
      return { kind, value: null, format: "int" };
    case "count":
      return { kind, value: values.length, format: "int" };
    case "filled":
      return { kind, value: filled.length, format: "int" };
    case "empty":
      return { kind, value: values.length - filled.length, format: "int" };
    case "percentFilled":
      return { kind, value: values.length ? (filled.length / values.length) * 100 : 0, format: "percent" };
    case "unique":
      return { kind, value: new Set(filled.map((v) => (Array.isArray(v) ? [...v].sort().join("|") : String(v)))).size, format: "int" };
    case "sum":
      return { kind, value: nums.reduce((a, b) => a + b, 0), format: numFormat };
    case "avg":
      return { kind, value: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null, format: numFormat };
    case "median": {
      if (!sorted.length) return { kind, value: null, format: numFormat };
      const m = Math.floor(sorted.length / 2);
      return { kind, value: sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2, format: numFormat };
    }
    case "min":
      return { kind, value: sorted.length ? sorted[0] : null, format: numFormat };
    case "max":
      return { kind, value: sorted.length ? sorted[sorted.length - 1] : null, format: numFormat };
    case "range":
      return { kind, value: sorted.length ? sorted[sorted.length - 1] - sorted[0] : null, format: numFormat };
    case "earliest":
    case "latest": {
      const ds = filled.map((v) => String(v)).filter((s) => !Number.isNaN(new Date(s).getTime())).sort();
      return { kind, value: ds.length ? (kind === "earliest" ? ds[0] : ds[ds.length - 1]) : null, format: "date" };
    }
    case "checked":
      return { kind, value: values.filter((v) => v === true).length, format: "int" };
    case "percentChecked":
      return { kind, value: values.length ? (values.filter((v) => v === true).length / values.length) * 100 : 0, format: "percent" };
  }
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function formatCalc(r: CalcResult): string {
  if (r.value === null) return "—";
  switch (r.format) {
    case "money":
      return brl.format(r.value as number);
    case "percent":
      return `${Math.round(r.value as number)}%`;
    case "number":
      return (r.value as number).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    case "date":
      return new Date(String(r.value)).toLocaleDateString("pt-BR");
    default:
      return String(r.value);
  }
}
