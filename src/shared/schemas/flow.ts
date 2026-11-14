import { z } from "zod";

/**
 * Flowcharts: one chart per module of the program, stored at
 * `software/charts/<name>.json`. Blocks have fixed, validated parameters (no
 * free-form code), so a chart can always be compiled safely to Arduino C++.
 */
export const FLOW_FORMAT = "meknovia.flow/1" as const;
export const FLOW_DIR = "software/charts/";
export const flowPath = (name: string) => `${FLOW_DIR}${name}.json`;
export const isFlowPath = (path: string) => /^software\/charts\/[a-z][a-z0-9_]{0,23}\.json$/.test(path);

export const flowIdent = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "Use lowercase letters, digits and underscores, starting with a letter");
const nodeId = z.string().regex(/^[A-Za-z0-9_-]{1,30}$/);
const pin = z.string().regex(/^(A[0-7]|\d{1,2}|LED_BUILTIN)$/, "A pin like 13, A0 or LED_BUILTIN");
const int = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const pos = z.object({ x: z.number(), y: z.number() }).strict().optional();
const base = { id: nodeId, position: pos };

export const FLOW_OPS = ["==", "!=", "<", ">", "<=", ">="] as const;

export const flowNodeSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("start") }).strict(),
  z.object({ ...base, kind: z.literal("set_pin"), pin, value: z.enum(["HIGH", "LOW"]) }).strict(),
  z.object({ ...base, kind: z.literal("pwm"), pin, value: z.number().int().min(0).max(255) }).strict(),
  z.object({ ...base, kind: z.literal("wait"), ms: z.number().int().min(0).max(3_600_000) }).strict(),
  z.object({ ...base, kind: z.literal("read_pin"), pin, mode: z.enum(["digital", "analog"]), into: flowIdent }).strict(),
  z.object({ ...base, kind: z.literal("set_var"), name: flowIdent, value: int }).strict(),
  z.object({ ...base, kind: z.literal("change_var"), name: flowIdent, by: int }).strict(),
  z.object({ ...base, kind: z.literal("if"), left: flowIdent, op: z.enum(FLOW_OPS), right: int }).strict(),
  z.object({ ...base, kind: z.literal("print"), text: z.string().max(80).regex(/^[\x20-\x7E]*$/, "Plain printable characters only"), value: flowIdent.optional() }).strict(),
  z.object({ ...base, kind: z.literal("call"), chart: flowIdent }).strict(),
]);
export type FlowNode = z.infer<typeof flowNodeSchema>;
export type FlowNodeKind = FlowNode["kind"];

export const flowEdgeSchema = z
  .object({ id: nodeId, from: nodeId, port: z.enum(["next", "yes", "no"]).default("next"), to: nodeId })
  .strict();
export type FlowEdge = z.infer<typeof flowEdgeSchema>;

export const flowChartSchema = z
  .object({
    format: z.literal(FLOW_FORMAT),
    name: flowIdent,
    title: z.string().max(80).default(""),
    /** setup: runs once at start. loop: runs forever. called: runs when another chart calls it. */
    trigger: z.enum(["setup", "loop", "called"]),
    nodes: z.array(flowNodeSchema).max(200),
    edges: z.array(flowEdgeSchema).max(400),
  })
  .strict();
export type FlowChart = z.infer<typeof flowChartSchema>;

export const emptyFlowChart = (name: string, trigger: FlowChart["trigger"]): FlowChart => ({
  format: FLOW_FORMAT,
  name,
  title: "",
  trigger,
  nodes: [{ id: "start", kind: "start", position: { x: 0, y: 0 } }],
  edges: [],
});
