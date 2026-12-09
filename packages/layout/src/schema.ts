import { z } from "zod";

export const deviceClassSchema = z.enum(["phone", "tablet", "laptop", "tv"]);
export type DeviceClass = z.infer<typeof deviceClassSchema>;

export const templateSchema = z.enum(["single", "grid", "split", "stack", "dashboard", "tv"]);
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
export const compoundTypeSchema = z.enum(["windDial", "alarms", "anchorWatch", "miniMap"]);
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

const maxColumnsSchema = z.union([z.literal(2), z.literal(3), z.literal(4)]);

export const pageSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
  template: templateSchema,
  night: nightSchema.default("follow"),
  /** Maximum columns. Smaller screens use fewer. */
  columns: maxColumnsSchema.default(2),
  slots: z.record(z.array(widgetSchema)),
});
export type Page = z.infer<typeof pageSchema>;

export const layoutSchema = z.object({
  layoutSchemaVersion: z.literal(3),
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
 * layout: `columns` is the largest column count stored on the page. The file
 * is not required to change on disk until the next save.
 */
export function migrateLayout(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const raw = input as { layoutSchemaVersion?: unknown };
  if (raw.layoutSchemaVersion === 1) return collapseToSingleLayout(migrateV1(input));
  if (raw.layoutSchemaVersion === 2) return collapseToSingleLayout(input);
  return input;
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
  if (value === 2 || value === 3 || value === 4) found.push(value);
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
  layoutSchemaVersion: 3,
  pages: [
    {
      id: "now",
      name: "Now",
      icon: "boat",
      order: 0,
      template: "dashboard",
      columns: 2,
      slots: {
        hero: [
          {
            id: "position",
            type: "multiValue",
            kind: "simple",
            title: "Position",
            bindings: [{ paths: ["navigation.position"], unit: "deg" }],
          },
        ],
        tiles: [
          {
            id: "depth",
            type: "number",
            kind: "simple",
            title: "Depth",
            settings: { colSpan: 2, decimals: 1, suffix: "m", detail: "below transducer" },
            bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m" }],
          },
          {
            id: "soc",
            type: "socBattery",
            kind: "simple",
            title: "House battery",
            settings: { colSpan: 2 },
            bindings: [{ paths: ["electrical.batteries.house.capacity.stateOfCharge"], unit: "percent" }],
          },
          {
            id: "starter",
            type: "number",
            kind: "simple",
            title: "Starter battery",
            settings: { colSpan: 2, decimals: 2, suffix: "V" },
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
      template: "single",
      slots: {
        main: [{ id: "wind-dial", type: "windDial", title: "Wind", kind: "compound" }],
      },
    },
    {
      id: "alarms",
      name: "Alarms",
      icon: "alarm",
      order: 2,
      template: "stack",
      slots: {
        list: [{ id: "alarms", type: "alarms", title: "Alarms", kind: "compound" }],
      },
    },
    {
      id: "anchor",
      name: "Anchor",
      icon: "anchor",
      order: 3,
      template: "split",
      slots: {
        main: [{ id: "watch", type: "anchorWatch", title: "Anchor watch", kind: "compound" }],
        side: [],
      },
    },
  ],
};
