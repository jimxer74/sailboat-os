import { z } from "zod";

export const deviceClassSchema = z.enum(["phone", "tablet", "laptop", "tv"]);
export type DeviceClass = z.infer<typeof deviceClassSchema>;

export const templateSchema = z.enum(["grid", "dashboard"]);
export type TemplateId = z.infer<typeof templateSchema>;

export const nightSchema = z.enum(["follow", "off", "red", "dim"]);

export const bindingSchema = z.object({
  paths: z.array(z.string().min(1)).min(1),
  unit: z.enum(["kn", "m/s", "m", "ft", "deg", "V", "A", "W", "percent", "C", "hPa"]).optional(),
  transform: z
    .object({
      op: z.enum(["avg", "min", "max", "sum", "difference", "derived"]),
      windowS: z.number().positive().optional(),
      derived: z.enum(["vmg"]).optional(),
    })
    .optional(),
  staleAfterS: z.number().positive().default(15),
  sourcePreference: z.array(z.string().min(1)).optional(),
});
export type Binding = z.infer<typeof bindingSchema>;

const widgetIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** One catalog entry whose insides are fixed. No per-field bindings. */
export const compoundTypeSchema = z.enum(["windDial", "alarms", "anchorWatch", "miniMap", "aisTargets"]);
export type CompoundType = z.infer<typeof compoundTypeSchema>;

const widgetFields = {
  id: widgetIdSchema,
  /** User-defined name shown above the widget. Empty means the catalog label. */
  header: z.string().optional(),
  title: z.string().optional(),
  settings: z.record(z.unknown()).default({}),
  night: nightSchema.default("follow"),
};

export const simpleWidgetSchema = z.object({
  ...widgetFields,
  kind: z.literal("simple"),
  type: z.string().min(1),
  bindings: z.array(bindingSchema).default([]),
});

export const compoundWidgetSchema = z.object({
  ...widgetFields,
  kind: z.literal("compound"),
  type: compoundTypeSchema,
});

export const widgetSchema = z.discriminatedUnion("kind", [simpleWidgetSchema, compoundWidgetSchema]);
export type Widget = z.infer<typeof widgetSchema>;

export function isCompoundType(type: string): type is CompoundType {
  return compoundTypeSchema.safeParse(type).success;
}

const columnsPerRowSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

export const pageSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
  template: templateSchema,
  night: nightSchema.default("follow"),
  /** Widgets per row on a large screen. A phone uses at most 2, a tablet at most 3. 1 stays one per row. */
  columns: columnsPerRowSchema.default(2),
  slots: z.record(z.array(widgetSchema)),
});
export type Page = z.infer<typeof pageSchema>;

export const layoutSchema = z.object({
  layoutSchemaVersion: z.literal(4),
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
 * split becomes a grid of 2, and dashboard and tv become a dashboard. The file
 * is not required to change on disk until the next save.
 */
export function migrateLayout(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const version = (input as { layoutSchemaVersion?: unknown }).layoutSchemaVersion;
  if (version !== 1 && version !== 2 && version !== 3) return input;
  let current: unknown = input;
  if (version === 1) current = migrateV1(input);
  if ((current as { layoutSchemaVersion?: unknown }).layoutSchemaVersion === 2) current = collapseToSingleLayout(current);
  return toTwoTemplates(current);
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
  return { ...record, type, kind: "simple", header };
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
  layoutSchemaVersion: 4,
  pages: [
    {
      id: "now",
      name: "Now",
      icon: "boat",
      order: 0,
      template: "dashboard",
      columns: 2,
      slots: {
        top: [
          {
            id: "position",
            type: "multiValue",
            kind: "simple",
            title: "Position",
            bindings: [{ paths: ["navigation.position"], unit: "deg" }],
          },
        ],
        grid: [
          {
            id: "depth",
            type: "number",
            kind: "simple",
            title: "Depth",
            settings: { decimals: 1, suffix: "m", detail: "below transducer" },
            bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m" }],
          },
          {
            id: "soc",
            type: "socBattery",
            kind: "simple",
            title: "House battery",
            settings: {},
            bindings: [{ paths: ["electrical.batteries.house.capacity.stateOfCharge"], unit: "percent" }],
          },
          {
            id: "starter",
            type: "number",
            kind: "simple",
            title: "Starter battery",
            settings: { decimals: 2, suffix: "V" },
            bindings: [{ paths: ["electrical.batteries.starter.voltage"], unit: "V" }],
          },
        ],
      },
    },
    {
      id: "wind",
      name: "Wind",
      icon: "wind",
      order: 1,
      template: "grid",
      columns: 1,
      slots: {
        cells: [{ id: "wind-dial", type: "windDial", title: "Wind", kind: "compound" }],
      },
    },
    {
      id: "alarms",
      name: "Alarms",
      icon: "alarm",
      order: 2,
      template: "grid",
      columns: 1,
      slots: {
        cells: [
          { id: "alarms", type: "alarms", title: "Alarms", kind: "compound" },
          { id: "ais", type: "aisTargets", title: "AIS targets", kind: "compound" },
        ],
      },
    },
    {
      id: "anchor",
      name: "Anchor",
      icon: "anchor",
      order: 3,
      template: "grid",
      columns: 2,
      slots: {
        cells: [{ id: "watch", type: "anchorWatch", title: "Anchor watch", kind: "compound" }],
      },
    },
  ],
};
