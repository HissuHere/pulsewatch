import { z } from "zod";

const httpUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "Use an http:// or https:// URL");

const base = {
  name: z.string().trim().min(1, "Give the monitor a name").max(80),
  interval: z.coerce.number().int().min(15, "Check at most every 15 seconds").max(86400),
  timeoutMs: z.coerce.number().int().min(1000).max(60000).default(10000),
  isPublic: z.boolean().default(true),
  active: z.boolean().default(true),
};

export const monitorSchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("http"),
    target: httpUrl,
    expectedStatus: z.coerce.number().int().min(100).max(599).nullable().default(null),
    keyword: z.string().trim().max(200).nullable().default(null),
  }),
  z.object({
    ...base,
    type: z.literal("tcp"),
    target: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9.\-_]+:\d{1,5}$/, "Use host:port, for example db.example.com:5432")
      .refine((t) => {
        const port = Number(t.split(":").pop());
        return port >= 1 && port <= 65535;
      }, "Port must be between 1 and 65535"),
    expectedStatus: z.null().default(null),
    keyword: z.null().default(null),
  }),
]);
export type MonitorInput = z.infer<typeof monitorSchema>;

export const channelSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["discord", "slack", "webhook"]),
  url: httpUrl,
});
export type ChannelInput = z.infer<typeof channelSchema>;

export const noticeSchema = z.object({
  message: z.string().trim().max(500, "Keep the notice under 500 characters"),
  tone: z.enum(["info", "maintenance", "incident"]).default("info"),
});

export const loginSchema = z.object({ password: z.string().min(1).max(200) });
