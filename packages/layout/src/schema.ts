import { DEFAULT_GPS_MAX_AGE_S, DEFAULT_STREAM_MAX_AGE_S } from "@sailboat/data-quality";
import { z } from "zod";
import { defaultRange, unitForPath, type QuantityUnit } from "./generic.js";

export const deviceClassSchema = z.enum(["phone", "tablet", "laptop", "tv"]);
export type DeviceClass = z.infer<typeof deviceClassSchema>;

export const nightSchema = z.enum(["follow", "off", "red", "dim"]);

export const bindingSchema = z.object({
  paths: z.array(z.string().min(1)).min(1),
  unit: z.enum(["kn", "m/s", "m", "ft", "deg", "rad", "V", "A", "W", "percent", "ratio", "C", "K", "hPa", "Pa"]).optional(),
  transform: z
    .object({
      op: z.enum(["avg", "min", "max", "sum", "difference", "derived"]),
      windowS: z.number().positive().optional(),
      derived: z.enum(["vmg"]).optional(),
    })
    .optional(),
  staleAfterS: z.number().positive().default(DEFAULT_STREAM_MAX_AGE_S),
  sourcePreference: z.array(z.string().min(1)).optional(),
});
export type Binding = z.infer<typeof bindingSchema>;

const widgetIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** One catalog entry whose insides are fixed. No per-field bindings. */
export const compoundTypeSchema = z.enum(["windDial", "alarms", "anchorWatch", "miniMap", "aisTargets", "houseBatteries"]);
export type CompoundType = z.infer<typeof compoundTypeSchema>;

const widgetFields = {
  id: widgetIdSchema,
  /** User-defined name shown above the widget. Empty means the catalog label, or a friendly path name. */
  header: z.string().optional(),
  title: z.string().optional(),
  night: nightSchema.default("follow"),
};

export const genericSettingsSchema = z
  .object({
    format: z.enum(["integer", "decimal", "percentage"]).default("decimal"),
    decimals: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
    style: z.enum(["number", "bar", "gauge"]).default("number"),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    warn: z.number().finite().optional(),
    alarm: z.number().finite().optional(),
    thresholdSide: z.enum(["low", "high"]).default("high"),
    sourceUnit: z.enum(["kn", "m/s", "m", "ft", "deg", "rad", "V", "A", "W", "percent", "ratio", "C", "K", "hPa", "Pa"]).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.min != null && value.max != null && !(value.min < value.max)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "min must be less than max", path: ["min"] });
    }
    if ((value.style === "bar" || value.style === "gauge") && (value.min == null || value.max == null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "bar and gauge need a min and a max", path: ["min"] });
    }
  });
export type GenericSettings = z.infer<typeof genericSettingsSchema>;

export const simpleWidgetSchema = z.object({
  ...widgetFields,
  kind: z.literal("simple"),
  type: z.literal("generic"),
  bindings: z.array(bindingSchema).max(1).default([]),
  settings: genericSettingsSchema.default({}),
});

export const compoundWidgetSchema = z.object({
  ...widgetFields,
  kind: z.literal("compound"),
  type: compoundTypeSchema,
  settings: z.record(z.unknown()).default({}),
});

export const widgetSchema = z.discriminatedUnion("kind", [simpleWidgetSchema, compoundWidgetSchema]);
export type Widget = z.infer<typeof widgetSchema>;

export function isCompoundType(type: string): type is CompoundType {
  return compoundTypeSchema.safeParse(type).success;
}

export const columnsPerRowSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);
export type ColumnsPerRow = z.infer<typeof columnsPerRowSchema>;

export const rowSchema = z.object({
  id: widgetIdSchema,
  /** Widgets across this row on a large screen. A phone uses at most 2, a tablet at most 3. */
  columns: columnsPerRowSchema.default(2),
  widgets: z.array(widgetSchema),
});
export type Row = z.infer<typeof rowSchema>;

export const pageSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
  night: nightSchema.default("follow"),
  rows: z.array(rowSchema),
});
export type Page = z.infer<typeof pageSchema>;

export const layoutSchema = z.object({
  layoutSchemaVersion: z.literal(5),
  pages: z.array(pageSchema).min(1),
  userTemplates: z
    .array(z.object({ id: z.string().min(1), name: z.string().min(1), page: pageSchema }))
    .default([]),
});
export type Layout = z.infer<typeof layoutSchema>;

export function formatLayoutError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("\n");
}

/**
 * Version 1 files have no header field and no kind. A non-empty title becomes
 * the header so a name the owner already set still shows. Wind, the alarm
 * lists, the map, and anchor watch become compound widgets and lose any
 * per-field bindings. The two old alarm widgets collapse into one.
 * Version 1 and 2 files can also name a layout per device. Those become one
 * layout: `columns` is the largest column count stored on the page. Version 3
 * still has the older templates. Single and stack become a grid of 1 column,
 * split becomes a grid of 2, and dashboard and tv become a dashboard. Version 4
 * Grid and Dashboard pages become rows. A grid is chunked into rows of N
 * widgets. Each dashboard top widget becomes its own 1-column row, then the
 * grid widgets are chunked into rows of N. The file is not required to change
 * on disk until the next save.
 */
export function migrateLayout(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const version = (input as { layoutSchemaVersion?: unknown }).layoutSchemaVersion;
  if (version === 5) return normalizeGenerics(input);
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4) return input;
  let current: unknown = input;
  if (version === 1) current = migrateV1(current);
  if (layoutVersion(current) === 2) current = collapseToSingleLayout(current);
  if (layoutVersion(current) === 3) current = toTwoTemplates(current);
  if (layoutVersion(current) === 4) current = toRows(current);
  return normalizeGenerics(current);
}

function layoutVersion(input: unknown): unknown {
  if (!input || typeof input !== "object") return undefined;
  return (input as { layoutSchemaVersion?: unknown }).layoutSchemaVersion;
}

function migrateV1(input: unknown): unknown {
  const raw = input as { pages?: unknown; userTemplates?: unknown };
  return {
    ...(input as object),
    layoutSchemaVersion: 2,
    pages: Array.isArray(raw.pages) ? raw.pages.map(migratePage) : raw.pages,
    userTemplates: Array.isArray(raw.userTemplates) ? raw.userTemplates.map(migrateTemplate) : raw.userTemplates,
  };
}

function collapseToSingleLayout(input: unknown): unknown {
  const raw = input as { pages?: unknown; userTemplates?: unknown };
  return {
    ...(input as object),
    layoutSchemaVersion: 3,
    pages: Array.isArray(raw.pages) ? raw.pages.map(collapsePage) : raw.pages,
    userTemplates: Array.isArray(raw.userTemplates) ? raw.userTemplates.map(collapseTemplate) : raw.userTemplates,
  };
}

function collapseTemplate(template: unknown): unknown {
  if (!template || typeof template !== "object") return template;
  const record = template as { page?: unknown };
  return { ...record, page: collapsePage(record.page) };
}

function collapsePage(page: unknown): unknown {
  if (!page || typeof page !== "object") return page;
  const record = { ...(page as Record<string, unknown>) };
  const columns = maxColumnCount(record);
  delete record.nav;
  delete record.phoneColumns;
  delete record.deviceOverride;
  return { ...record, columns };
}

function maxColumnCount(page: Record<string, unknown>): 2 | 3 | 4 {
  const found: number[] = [];
  pushColumn(found, page.columns);
  pushColumn(found, page.phoneColumns);
  const overrides = page.deviceOverride;
  if (overrides && typeof overrides === "object") {
    for (const value of Object.values(overrides as Record<string, unknown>)) {
      if (value && typeof value === "object") pushColumn(found, (value as { columns?: unknown }).columns);
    }
  }
  const max = found.reduce((best, value) => Math.max(best, value), 2);
  if (max >= 4) return 4;
  if (max === 3) return 3;
  return 2;
}

function pushColumn(found: number[], value: unknown): void {
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6) found.push(value);
}

function toTwoTemplates(input: unknown): unknown {
  const raw = input as { pages?: unknown; userTemplates?: unknown };
  return {
    ...(input as object),
    layoutSchemaVersion: 4,
    pages: Array.isArray(raw.pages) ? raw.pages.map(convertTemplate) : raw.pages,
    userTemplates: Array.isArray(raw.userTemplates) ? raw.userTemplates.map(convertTemplatePage) : raw.userTemplates,
  };
}

function convertTemplatePage(template: unknown): unknown {
  if (!template || typeof template !== "object") return template;
  const record = template as { page?: unknown };
  return { ...record, page: convertTemplate(record.page) };
}

function convertTemplate(page: unknown): unknown {
  if (!page || typeof page !== "object") return page;
  const record = { ...(page as Record<string, unknown>) };
  const template = record.template;
  const slots = record.slots;
  const stored = columnValue(record.columns, 2);
  if (template === "single" || template === "stack") {
    return { ...record, template: "grid", columns: 1, slots: { cells: allWidgets(slots, ["main", "list"]) } };
  }
  if (template === "split") {
    return { ...record, template: "grid", columns: 2, slots: { cells: allWidgets(slots, ["main", "side"]) } };
  }
  if (template === "tv") {
    const cells = allWidgets(slots, ["cells"]);
    return {
      ...record,
      template: "dashboard",
      columns: stored,
      slots: { top: cells.slice(0, 1), grid: cells.slice(1) },
    };
  }
  if (template === "dashboard") {
    const top = namedWidgets(slots, ["hero", "top"]);
    const grid = namedWidgets(slots, ["tiles", "grid"]);
    if (top.length === 0) {
      const all = allWidgets(slots, []);
      return { ...record, template: "dashboard", columns: stored, slots: { top: all.slice(0, 1), grid: all.slice(1) } };
    }
    return { ...record, template: "dashboard", columns: stored, slots: { top, grid } };
  }
  return { ...record, template: "grid", columns: stored, slots: { cells: allWidgets(slots, ["cells"]) } };
}

function toRows(input: unknown): unknown {
  const raw = input as { pages?: unknown; userTemplates?: unknown };
  return {
    ...(input as object),
    layoutSchemaVersion: 5,
    pages: Array.isArray(raw.pages) ? raw.pages.map(pageToRows) : raw.pages,
    userTemplates: Array.isArray(raw.userTemplates) ? raw.userTemplates.map(templateToRows) : raw.userTemplates,
  };
}

function templateToRows(template: unknown): unknown {
  if (!template || typeof template !== "object") return template;
  const record = template as { page?: unknown };
  return { ...record, page: pageToRows(record.page) };
}

function pageToRows(page: unknown): unknown {
  if (!page || typeof page !== "object") return page;
  const record = { ...(page as Record<string, unknown>) };
  const template = record.template;
  const columns = columnValue(record.columns, 2);
  const slots = record.slots;
  delete record.template;
  delete record.columns;
  delete record.slots;
  const ids = { n: 0 };
  const rows =
    template === "dashboard"
      ? [
          ...widgetList(slots, ["top", "hero"]).map((widget) => singleRow(widget, ids)),
          ...chunkRows(widgetsExcept(slots, new Set(["top", "hero"]), ["grid", "tiles"]), columns, ids),
        ]
      : chunkRows(allWidgets(slots, ["cells"]), columns, ids);
  return { ...record, rows };
}

function singleRow(widget: unknown, ids: { n: number }): unknown {
  ids.n += 1;
  return { id: `r${ids.n}`, columns: 1, widgets: [widget] };
}

function chunkRows(widgets: unknown[], columns: 1 | 2 | 3 | 4 | 5 | 6, ids: { n: number }): unknown[] {
  if (widgets.length === 0) return [];
  const rows: unknown[] = [];
  for (let index = 0; index < widgets.length; index += columns) {
    ids.n += 1;
    rows.push({ id: `r${ids.n}`, columns, widgets: widgets.slice(index, index + columns) });
  }
  return rows;
}

function widgetList(slots: unknown, keys: string[]): unknown[] {
  return namedWidgets(slots, keys);
}

function widgetsExcept(slots: unknown, skip: Set<string>, first: string[]): unknown[] {
  if (!slots || typeof slots !== "object") return [];
  const record = slots as Record<string, unknown>;
  const seen = new Set<string>(skip);
  const widgets: unknown[] = [];
  const take = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const list = record[key];
    if (Array.isArray(list)) widgets.push(...list);
  };
  for (const key of first) take(key);
  for (const key of Object.keys(record)) take(key);
  return widgets;
}

function columnValue(value: unknown, fallback: 1 | 2 | 3 | 4 | 5 | 6): 1 | 2 | 3 | 4 | 5 | 6 {
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6) return value;
  return fallback;
}

function namedWidgets(slots: unknown, keys: string[]): unknown[] {
  if (!slots || typeof slots !== "object") return [];
  const record = slots as Record<string, unknown>;
  const widgets: unknown[] = [];
  for (const key of keys) {
    const list = record[key];
    if (Array.isArray(list)) widgets.push(...list);
  }
  return widgets;
}

function allWidgets(slots: unknown, first: string[]): unknown[] {
  if (!slots || typeof slots !== "object") return [];
  const record = slots as Record<string, unknown>;
  const seen = new Set<string>();
  const widgets: unknown[] = [];
  const take = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const list = record[key];
    if (Array.isArray(list)) widgets.push(...list);
  };
  for (const key of first) take(key);
  for (const key of Object.keys(record)) take(key);
  return widgets;
}

function migratePage(page: unknown): unknown {
  if (!page || typeof page !== "object") return page;
  const record = page as { slots?: unknown; deviceOverride?: unknown };
  return {
    ...record,
    slots: migrateSlots(record.slots),
    deviceOverride: migrateOverrides(record.deviceOverride),
  };
}

function migrateTemplate(template: unknown): unknown {
  if (!template || typeof template !== "object") return template;
  const record = template as { page?: unknown };
  return { ...record, page: migratePage(record.page) };
}

function migrateOverrides(overrides: unknown): unknown {
  if (!overrides || typeof overrides !== "object") return overrides;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(overrides)) {
    if (!value || typeof value !== "object") {
      next[key] = value;
      continue;
    }
    const record = value as { slots?: unknown };
    next[key] = { ...record, slots: migrateSlots(record.slots) };
  }
  return next;
}

function migrateSlots(slots: unknown): unknown {
  if (!slots || typeof slots !== "object") return slots;
  const next: Record<string, unknown> = {};
  for (const [key, widgets] of Object.entries(slots)) {
    if (!Array.isArray(widgets)) {
      next[key] = widgets;
      continue;
    }
    const migrated = widgets.map(migrateWidget);
    let keptAlarms = false;
    next[key] = migrated.filter((widget) => {
      if (!widget || typeof widget !== "object") return true;
      const record = widget as { kind?: unknown; type?: unknown };
      if (record.kind === "compound" && record.type === "alarms") {
        if (keptAlarms) return false;
        keptAlarms = true;
      }
      return true;
    });
  }
  return next;
}

const BAR_TYPES = new Set(["socBattery", "linearBar", "tankLevel"]);
const GAUGE_TYPES = new Set(["roundDial", "analogNeedle", "rpm", "rudderAngle", "attitude"]);

function normalizeGenerics(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const raw = input as { pages?: unknown; userTemplates?: unknown };
  return {
    ...(input as object),
    pages: Array.isArray(raw.pages) ? raw.pages.map(normalizePage) : raw.pages,
    userTemplates: Array.isArray(raw.userTemplates) ? raw.userTemplates.map(normalizeTemplate) : raw.userTemplates,
  };
}

function normalizeTemplate(template: unknown): unknown {
  if (!template || typeof template !== "object") return template;
  const record = template as { page?: unknown };
  return { ...record, page: normalizePage(record.page) };
}

function normalizePage(page: unknown): unknown {
  if (!page || typeof page !== "object") return page;
  const record = page as { rows?: unknown };
  if (!Array.isArray(record.rows)) return page;
  return {
    ...(page as object),
    rows: record.rows.map((row) => {
      if (!row || typeof row !== "object") return row;
      const widgets = (row as { widgets?: unknown }).widgets;
      return { ...(row as object), widgets: Array.isArray(widgets) ? widgets.map(migrateWidget) : widgets };
    }),
  };
}

function migrateWidget(widget: unknown): unknown {
  if (!widget || typeof widget !== "object") return widget;
  const record = { ...(widget as Record<string, unknown>) };
  let type = typeof record.type === "string" ? record.type : "";
  if (type === "activeAlarms" || type === "alarmHistory") type = "alarms";
  const header =
    typeof record.header === "string"
      ? record.header
      : typeof record.title === "string" && record.title.trim()
        ? record.title
        : undefined;
  if (isCompoundType(type)) {
    delete record.bindings;
    return { ...record, type, kind: "compound", header };
  }
  if (type === "generic") return { ...record, type: "generic", kind: "simple", header };
  return legacyToGeneric(record, type, header);
}

function legacyToGeneric(record: Record<string, unknown>, type: string, header: string | undefined): unknown {
  const settings = record.settings && typeof record.settings === "object" ? (record.settings as Record<string, unknown>) : {};
  const bindings = Array.isArray(record.bindings) ? record.bindings.slice(0, 1) : [];
  const first = bindings[0] && typeof bindings[0] === "object" ? (bindings[0] as Record<string, unknown>) : undefined;
  const paths = Array.isArray(first?.paths) ? first.paths.filter((path): path is string => typeof path === "string" && path.length > 0) : [];
  const path = paths[0];
  const displayUnit = isQuantityUnit(first?.unit) ? first.unit : undefined;
  const sourceUnit = path ? unitForPath(path) : undefined;
  const decimals = settings.decimals === 2 || settings.decimals === 3 ? settings.decimals : 1;
  let format: "integer" | "decimal" | "percentage" = "decimal";
  if (type === "compass" || displayUnit === "deg" || sourceUnit === "rad") format = "integer";
  if (type === "socBattery" || displayUnit === "percent" || sourceUnit === "ratio") format = "percentage";
  let style: "number" | "bar" | "gauge" = "number";
  if (BAR_TYPES.has(type)) style = "bar";
  if (GAUGE_TYPES.has(type)) style = "gauge";
  let min = typeof settings.min === "number" ? settings.min : undefined;
  let max = typeof settings.max === "number" ? settings.max : undefined;
  if (style === "bar" || style === "gauge") {
    const range = defaultRange(format, displayUnit, sourceUnit);
    min = min ?? range.min;
    max = max ?? range.max;
    if (!(typeof min === "number" && typeof max === "number" && min < max)) {
      min = range.min;
      max = range.max;
    }
  }
  const staleAfterS = typeof first?.staleAfterS === "number" && first.staleAfterS > 0 ? first.staleAfterS : DEFAULT_STREAM_MAX_AGE_S;
  return {
    id: record.id,
    header,
    title: typeof record.title === "string" ? record.title : undefined,
    night: record.night,
    kind: "simple",
    type: "generic",
    bindings: path ? [{ paths: [path], unit: displayUnit, staleAfterS }] : [],
    settings: {
      format,
      decimals,
      style,
      ...(min != null ? { min } : {}),
      ...(max != null ? { max } : {}),
      thresholdSide: format === "percentage" || type === "socBattery" ? "low" : "high",
      ...(sourceUnit ? { sourceUnit } : {}),
    },
  };
}

function isQuantityUnit(value: unknown): value is QuantityUnit {
  return (
    value === "kn" ||
    value === "m/s" ||
    value === "m" ||
    value === "ft" ||
    value === "deg" ||
    value === "rad" ||
    value === "V" ||
    value === "A" ||
    value === "W" ||
    value === "percent" ||
    value === "ratio" ||
    value === "C" ||
    value === "K" ||
    value === "hPa" ||
    value === "Pa"
  );
}

/** A valid layout, or the built-in pages when the file cannot be trusted. */
export function loadLayout(input: unknown): { layout: Layout; fallback: boolean; error?: string } {
  const parsed = layoutSchema.safeParse(migrateLayout(input));
  if (!parsed.success) {
    return { layout: defaultLayout(), fallback: true, error: formatLayoutError(parsed.error) };
  }
  return { layout: parsed.data, fallback: false };
}

export function defaultLayout(): Layout {
  return layoutSchema.parse(defaultLayoutInput);
}

const defaultLayoutInput = {
  layoutSchemaVersion: 5,
  pages: [
    {
      id: "now",
      name: "Now",
      icon: "boat",
      order: 0,
      rows: [
        {
          id: "now-wide",
          columns: 1,
          widgets: [
            {
              id: "position",
              type: "generic",
              kind: "simple",
              title: "Position",
              bindings: [{ paths: ["navigation.position"], staleAfterS: DEFAULT_GPS_MAX_AGE_S }],
              settings: { format: "decimal", decimals: 1, style: "number", thresholdSide: "high" },
            },
          ],
        },
        {
          id: "now-tiles",
          columns: 2,
          widgets: [
            {
              id: "depth",
              type: "generic",
              kind: "simple",
              title: "Depth",
              bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
              settings: { format: "decimal", decimals: 1, style: "number", thresholdSide: "low", sourceUnit: "m" },
            },
            {
              id: "soc",
              type: "generic",
              kind: "simple",
              title: "House battery",
              bindings: [{ paths: ["electrical.batteries.house.capacity.stateOfCharge"], unit: "percent", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
              settings: {
                format: "percentage",
                decimals: 1,
                style: "gauge",
                min: 0,
                max: 100,
                thresholdSide: "low",
                warn: 30,
                alarm: 20,
                sourceUnit: "ratio",
              },
            },
            {
              id: "starter",
              type: "generic",
              kind: "simple",
              title: "Starter battery",
              bindings: [{ paths: ["electrical.batteries.starter.voltage"], unit: "V", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
              settings: {
                format: "decimal",
                decimals: 2,
                style: "bar",
                min: 10,
                max: 15,
                thresholdSide: "low",
                warn: 12.2,
                alarm: 11.8,
                sourceUnit: "V",
              },
            },
          ],
        },
        {
          id: "now-batteries",
          columns: 1,
          widgets: [{ id: "house-batteries", type: "houseBatteries", title: "House current", kind: "compound" }],
        },
        {
          id: "now-tanks",
          columns: 2,
          widgets: [fuelWidget("main-fuel", "Main fuel", "tanks.fuel.main.currentLevel"), fuelWidget("day-fuel", "Day fuel", "tanks.fuel.day.currentLevel")],
        },
      ],
    },
    {
      id: "wind",
      name: "Wind",
      icon: "wind",
      order: 1,
      rows: [{ id: "wind-row", columns: 1, widgets: [{ id: "wind-dial", type: "windDial", title: "Wind", kind: "compound" }] }],
    },
    {
      id: "alarms",
      name: "Alarms",
      icon: "alarm",
      order: 2,
      rows: [
        { id: "alarms-row", columns: 1, widgets: [{ id: "alarms", type: "alarms", title: "Alarms", kind: "compound" }] },
        { id: "ais-row", columns: 1, widgets: [{ id: "ais", type: "aisTargets", title: "AIS targets", kind: "compound" }] },
      ],
    },
    {
      id: "nav",
      name: "Nav",
      icon: "map",
      order: 4,
      rows: [{ id: "nav-row", columns: 1, widgets: [{ id: "chart", type: "miniMap", title: "Chart", kind: "compound" }] }],
    },
    {
      id: "anchor",
      name: "Anchor",
      icon: "anchor",
      order: 3,
      rows: [{ id: "anchor-row", columns: 1, widgets: [{ id: "watch", type: "anchorWatch", title: "Anchor watch", kind: "compound" }] }],
    },
    {
      id: "engine",
      name: "Engine",
      icon: "engine",
      order: 5,
      rows: [
        {
          id: "engine-temps",
          columns: 2,
          widgets: [
            tempWidget("engine-room", "Engine room", "environment.inside.engineRoom.temperature", 0, 80, 55, 65),
            tempWidget("battery-temp", "Battery temperature", "electrical.batteries.house.temperature", -10, 60, 45, 55),
          ],
        },
        {
          id: "engine-power",
          columns: 2,
          widgets: [
            {
              id: "bow-thruster",
              type: "generic",
              kind: "simple",
              title: "Bow thruster battery",
              bindings: [{ paths: ["electrical.batteries.bowThruster.voltage"], unit: "V", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
              settings: {
                format: "decimal",
                decimals: 2,
                style: "number",
                thresholdSide: "low",
                warn: 12.2,
                alarm: 11.8,
                sourceUnit: "V",
              },
            },
            tempWidget("inverter-temp", "Inverter temperature", "electrical.inverters.main.dc.temperature", 0, 90, 65, 75),
          ],
        },
      ],
    },
  ],
};

function fuelWidget(id: string, title: string, path: string) {
  return {
    id,
    type: "generic",
    kind: "simple",
    title,
    bindings: [{ paths: [path], unit: "percent", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
    settings: {
      format: "percentage",
      decimals: 1,
      style: "bar",
      min: 0,
      max: 100,
      thresholdSide: "low",
      warn: 25,
      alarm: 10,
      sourceUnit: "ratio",
    },
  };
}

function tempWidget(id: string, title: string, path: string, min: number, max: number, warn: number, alarm: number) {
  return {
    id,
    type: "generic",
    kind: "simple",
    title,
    bindings: [{ paths: [path], unit: "C", staleAfterS: DEFAULT_STREAM_MAX_AGE_S }],
    settings: {
      format: "decimal",
      decimals: 1,
      style: "gauge",
      min,
      max,
      thresholdSide: "high",
      warn,
      alarm,
      sourceUnit: "K",
    },
  };
}
