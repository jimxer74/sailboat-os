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

export const widgetSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  type: z.string().min(1),
  title: z.string().optional(),
  bindings: z.array(bindingSchema).default([]),
  settings: z.record(z.unknown()).default({}),
  night: nightSchema.default("follow"),
});
export type Widget = z.infer<typeof widgetSchema>;

const slotOverrideSchema = z.object({
  template: templateSchema.optional(),
  slots: z.record(z.array(widgetSchema)).optional(),
  columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
  phoneColumns: z.union([z.literal(1), z.literal(2)]).optional(),
});

export const pageSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
  nav: z.object({
    phone: z.boolean(),
    tablet: z.boolean(),
    laptop: z.boolean(),
    tv: z.boolean(),
  }),
  template: templateSchema,
  night: nightSchema.default("follow"),
  columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).default(2),
  phoneColumns: z.union([z.literal(1), z.literal(2)]).default(1),
  slots: z.record(z.array(widgetSchema)),
  deviceOverride: z.record(deviceClassSchema, slotOverrideSchema).optional(),
});
export type Page = z.infer<typeof pageSchema>;

export const layoutSchema = z.object({
  layoutSchemaVersion: z.literal(1),
  pages: z.array(pageSchema).min(1),
  userTemplates: z
    .array(z.object({ id: z.string().min(1), name: z.string().min(1), page: pageSchema }))
    .default([]),
});
export type Layout = z.infer<typeof layoutSchema>;

export function formatLayoutError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("\n");
}

/** A valid layout, or the built-in pages when the file cannot be trusted. */
export function loadLayout(input: unknown): { layout: Layout; fallback: boolean; error?: string } {
  const parsed = layoutSchema.safeParse(input);
  if (!parsed.success) {
    return { layout: defaultLayout(), fallback: true, error: formatLayoutError(parsed.error) };
  }
  return { layout: parsed.data, fallback: false };
}

export function defaultLayout(): Layout {
  return layoutSchema.parse(defaultLayoutInput);
}

const navAll = { phone: true, tablet: true, laptop: true, tv: true };

const defaultLayoutInput = {
  layoutSchemaVersion: 1,
  pages: [
    {
      id: "now",
      name: "Now",
      icon: "boat",
      order: 0,
      nav: navAll,
      template: "dashboard",
      columns: 2,
      phoneColumns: 2,
      slots: {
        hero: [
          {
            id: "position",
            type: "multiValue",
            title: "Position",
            bindings: [{ paths: ["navigation.position"], unit: "deg" }],
          },
        ],
        tiles: [
          {
            id: "depth",
            type: "number",
            title: "Depth",
            settings: { colSpan: 2, decimals: 1, suffix: "m", detail: "below transducer" },
            bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m" }],
          },
          {
            id: "soc",
            type: "socBattery",
            title: "House battery",
            settings: { colSpan: 2 },
            bindings: [{ paths: ["electrical.batteries.house.capacity.stateOfCharge"], unit: "percent" }],
          },
          {
            id: "starter",
            type: "number",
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
      nav: navAll,
      template: "single",
      slots: {
        main: [{ id: "wind-dial", type: "windDial", title: "Wind" }],
      },
    },
    {
      id: "alarms",
      name: "Alarms",
      icon: "alarm",
      order: 2,
      nav: { phone: true, tablet: true, laptop: true, tv: false },
      template: "stack",
      slots: {
        list: [
          { id: "active", type: "activeAlarms", title: "Active" },
          { id: "history", type: "alarmHistory", title: "Recent" },
        ],
      },
    },
    {
      id: "anchor",
      name: "Anchor",
      icon: "anchor",
      order: 3,
      nav: navAll,
      template: "split",
      slots: {
        main: [{ id: "watch", type: "anchorWatch", title: "Anchor watch" }],
        side: [],
      },
    },
  ],
};
