export interface OdooConnectionConfig {
  url: string;
  db: string;
  login: string;
  apiKey: string;
  projectId: number;
}

export interface OdooStageRecord {
  id: number;
  name: string;
  sequence: number;
  fold: boolean;
  project_ids: number[];
}

export interface OdooTaskRecord {
  id: number;
  name: string;
  stageId: number | null;
  stageName: string;
  sequence: number;
  priority: "0" | "1";
  tagIds: number[];
  tagNames: string[];
  userIds: number[];
  dateDeadline: string | null;
  createDate: string;
  writeDate: string;
  state: string;
  descriptionHtml: string;
  active: boolean;
}

const DEFAULT_ODOO_URL = "https://odoo.xpointsolucoes.com.br";
const DEFAULT_ODOO_DB = "odoo";
const DEFAULT_ODOO_LOGIN = "ronaldo.xpointsolucoes@gmail.com";
const DEFAULT_ODOO_PROJECT_ID = 62;

let cachedUid: { uid: number; fetchedAtMs: number; keyHash: string } | null = null;
const UID_CACHE_TTL_MS = 10 * 60 * 1000;

export function getOdooConnectionConfig(): OdooConnectionConfig | null {
  const apiKey = String(process.env.ODOO_API_KEY || "").trim();
  if (!apiKey || apiKey.includes("placeholder")) return null;

  const url = String(process.env.ODOO_URL || DEFAULT_ODOO_URL)
    .trim()
    .replace(/\/+$/, "");
  const db = String(process.env.ODOO_DB || DEFAULT_ODOO_DB).trim();
  const login = String(process.env.ODOO_LOGIN || DEFAULT_ODOO_LOGIN).trim();
  const projectId = Math.max(
    1,
    Number.parseInt(String(process.env.ODOO_PROJECT_ID || DEFAULT_ODOO_PROJECT_ID), 10) ||
      DEFAULT_ODOO_PROJECT_ID
  );

  if (!url || !db || !login) return null;
  return { url, db, login, apiKey, projectId };
}

export function isOdooConfigured(): boolean {
  return Boolean(getOdooConnectionConfig());
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(str: string): string {
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function encodeXmlRpcValue(val: unknown): string {
  if (val === null || val === undefined) {
    return "<value><boolean>0</boolean></value>";
  }
  if (typeof val === "boolean") {
    return `<value><boolean>${val ? 1 : 0}</boolean></value>`;
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "<value><int>0</int></value>";
    return Number.isInteger(val)
      ? `<value><int>${val}</int></value>`
      : `<value><double>${val}</double></value>`;
  }
  if (typeof val === "string") {
    return `<value><string>${escapeXml(val)}</string></value>`;
  }
  if (Array.isArray(val)) {
    return `<value><array><data>${val.map(encodeXmlRpcValue).join("")}</data></array></value>`;
  }
  if (typeof val === "object") {
    const members = Object.entries(val as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `<member><name>${escapeXml(k)}</name>${encodeXmlRpcValue(v)}</member>`)
      .join("");
    return `<value><struct>${members}</struct></value>`;
  }
  return `<value><string>${escapeXml(String(val))}</string></value>`;
}

function parseXmlRpcResponse(xml: string): any {
  const faultIdx = xml.indexOf("<fault>");
  let pos = 0;

  function skipWs() {
    while (pos < xml.length && /\s/.test(xml[pos])) pos++;
  }

  function readTag(): string {
    skipWs();
    if (xml[pos] !== "<") {
      throw new Error(`XML-RPC parse error near: ${xml.slice(pos, pos + 40)}`);
    }
    const end = xml.indexOf(">", pos);
    if (end === -1) throw new Error("Unclosed XML tag");
    const rawTag = xml.slice(pos + 1, end).trim();
    pos = end + 1;
    return rawTag;
  }

  function readUntilClose(tagName: string): string {
    const close = `</${tagName}>`;
    const idx = xml.indexOf(close, pos);
    if (idx === -1) {
      throw new Error(`Missing closing tag </${tagName}>`);
    }
    const content = xml.slice(pos, idx);
    pos = idx + close.length;
    return content;
  }

  function parseValue(): any {
    const tag = readTag();
    if (tag === "value/" || tag === "value /") return "";
    if (!tag.startsWith("value")) {
      throw new Error(`Expected <value>, found <${tag}>`);
    }

    skipWs();
    if (xml.startsWith("</value>", pos)) {
      pos += "</value>".length;
      return "";
    }

    if (xml[pos] !== "<") {
      return unescapeXml(readUntilClose("value"));
    }

    const innerTag = readTag();
    let result: any;

    if (innerTag === "nil" || innerTag === "nil/" || innerTag === "nil /") {
      if (innerTag === "nil") readUntilClose("nil");
      result = null;
    } else if (innerTag === "string/" || innerTag === "string /") {
      result = "";
    } else if (innerTag === "string") {
      result = unescapeXml(readUntilClose("string"));
    } else if (innerTag === "int" || innerTag === "i4" || innerTag === "i8") {
      result = Number.parseInt(readUntilClose(innerTag).trim(), 10) || 0;
    } else if (innerTag === "double") {
      result = Number.parseFloat(readUntilClose("double").trim()) || 0;
    } else if (innerTag === "boolean") {
      result = readUntilClose("boolean").trim() === "1";
    } else if (innerTag === "dateTime.iso8601") {
      result = readUntilClose("dateTime.iso8601").trim();
    } else if (innerTag === "array" || innerTag === "array/" || innerTag === "array /") {
      const arr: any[] = [];
      if (innerTag === "array") {
        const dataTag = readTag();
        if (dataTag === "data") {
          while (true) {
            skipWs();
            if (xml.startsWith("</data>", pos)) {
              pos += "</data>".length;
              break;
            }
            arr.push(parseValue());
          }
        }
        readUntilClose("array");
      }
      result = arr;
    } else if (innerTag === "struct/" || innerTag === "struct /") {
      result = {};
    } else if (innerTag === "struct") {
      const obj: Record<string, any> = {};
      while (true) {
        skipWs();
        if (xml.startsWith("</struct>", pos)) {
          pos += "</struct>".length;
          break;
        }
        const mTag = readTag();
        if (mTag !== "member") throw new Error(`Expected <member>, got <${mTag}>`);
        const nTag = readTag();
        if (nTag !== "name") throw new Error(`Expected <name>, got <${nTag}>`);
        const key = unescapeXml(readUntilClose("name"));
        const val = parseValue();
        obj[key] = val;
        readUntilClose("member");
      }
      result = obj;
    } else if (innerTag.endsWith("/")) {
      result = "";
    } else {
      result = unescapeXml(readUntilClose(innerTag));
    }

    skipWs();
    if (xml.startsWith("</value>", pos)) {
      pos += "</value>".length;
    }
    return result;
  }

  if (faultIdx !== -1) {
    pos = xml.indexOf("<value>", faultIdx);
    const faultObj = pos !== -1 ? parseValue() : { faultString: "Unknown Odoo Fault" };
    throw new Error(
      `Odoo XML-RPC Fault (${faultObj?.faultCode ?? "?"}): ${faultObj?.faultString || JSON.stringify(faultObj)}`
    );
  }

  const paramsIdx = xml.indexOf("<params>");
  if (paramsIdx === -1) {
    throw new Error("Resposta XML-RPC do Odoo sem bloco <params>.");
  }
  pos = xml.indexOf("<value>", paramsIdx);
  if (pos === -1) return null;
  return parseValue();
}

async function xmlRpcRequest(
  cfg: OdooConnectionConfig,
  endpoint: "/xmlrpc/2/common" | "/xmlrpc/2/object",
  method: string,
  params: unknown[]
): Promise<any> {
  const payload =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<methodCall><methodName>${escapeXml(method)}</methodName>` +
    `<params>${params.map((p) => `<param>${encodeXmlRpcValue(p)}</param>`).join("")}</params>` +
    `</methodCall>`;

  const res = await fetch(`${cfg.url}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      Accept: "text/xml",
    },
    body: payload,
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Odoo HTTP ${res.status}: ${text.slice(0, 240)}`);
  }
  return parseXmlRpcResponse(text);
}

export async function authenticateOdoo(forceRefresh = false): Promise<{
  uid: number;
  config: OdooConnectionConfig;
}> {
  const cfg = getOdooConnectionConfig();
  if (!cfg) {
    throw new Error("ODOO_API_KEY não configurada no servidor.");
  }

  const keySig = `${cfg.url}|${cfg.db}|${cfg.login}|${cfg.apiKey.slice(-6)}`;
  if (
    !forceRefresh &&
    cachedUid &&
    cachedUid.keyHash === keySig &&
    Date.now() - cachedUid.fetchedAtMs < UID_CACHE_TTL_MS
  ) {
    return { uid: cachedUid.uid, config: cfg };
  }

  const uid = await xmlRpcRequest(cfg, "/xmlrpc/2/common", "authenticate", [
    cfg.db,
    cfg.login,
    cfg.apiKey,
    {},
  ]);

  if (!uid || typeof uid !== "number") {
    throw new Error("Falha ao autenticar no Odoo 18 (verifique ODOO_LOGIN e ODOO_API_KEY).");
  }

  cachedUid = { uid, fetchedAtMs: Date.now(), keyHash: keySig };
  return { uid, config: cfg };
}

export async function executeOdooKw<T = any>(
  model: string,
  method: string,
  args: unknown[],
  kwargs?: Record<string, unknown>
): Promise<T> {
  const { uid, config } = await authenticateOdoo(false);
  const rpcArgs = kwargs
    ? [config.db, uid, config.apiKey, model, method, args, kwargs]
    : [config.db, uid, config.apiKey, model, method, args];

  try {
    return await xmlRpcRequest(config, "/xmlrpc/2/object", "execute_kw", rpcArgs);
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (/AccessDenied|SessionExpired|uid/i.test(msg)) {
      const fresh = await authenticateOdoo(true);
      const retryArgs = kwargs
        ? [fresh.config.db, fresh.uid, fresh.config.apiKey, model, method, args, kwargs]
        : [fresh.config.db, fresh.uid, fresh.config.apiKey, model, method, args];
      return xmlRpcRequest(fresh.config, "/xmlrpc/2/object", "execute_kw", retryArgs);
    }
    throw err;
  }
}

export async function fetchOdooProjectStages(projectIdOverride?: number): Promise<OdooStageRecord[]> {
  const cfg = getOdooConnectionConfig();
  if (!cfg) throw new Error("ODOO_API_KEY não configurada.");
  const projectId = projectIdOverride || cfg.projectId;

  const raw = await executeOdooKw<any[]>(
    "project.task.type",
    "search_read",
    [[["project_ids", "in", [projectId]]]],
    {
      fields: ["id", "name", "sequence", "fold", "project_ids"],
      order: "sequence asc, id asc",
    }
  );

  return (Array.isArray(raw) ? raw : []).map((s) => ({
    id: Number(s.id),
    name: String(s.name || ""),
    sequence: Number(s.sequence) || 0,
    fold: Boolean(s.fold),
    project_ids: Array.isArray(s.project_ids) ? s.project_ids.map(Number) : [],
  }));
}

export async function fetchOdooTaskTags(): Promise<Map<number, string>> {
  const tags = await executeOdooKw<any[]>(
    "project.tags",
    "search_read",
    [[]],
    { fields: ["id", "name"] }
  );
  const map = new Map<number, string>();
  for (const t of Array.isArray(tags) ? tags : []) {
    if (t?.id) map.set(Number(t.id), String(t.name || ""));
  }
  return map;
}

function normalizeRawOdooTask(raw: any, tagMap: Map<number, string>): OdooTaskRecord {
  const stageArr = Array.isArray(raw?.stage_id) ? raw.stage_id : null;
  const tagIds: number[] = Array.isArray(raw?.tag_ids) ? raw.tag_ids.map(Number) : [];
  return {
    id: Number(raw.id),
    name: String(raw.name || "").trim(),
    stageId: stageArr ? Number(stageArr[0]) : null,
    stageName: stageArr ? String(stageArr[1] || "") : "",
    sequence: Number(raw.sequence) || 0,
    priority: String(raw.priority) === "1" ? "1" : "0",
    tagIds,
    tagNames: tagIds.map((id: number) => tagMap.get(id)).filter((v): v is string => Boolean(v)),
    userIds: Array.isArray(raw?.user_ids) ? raw.user_ids.map(Number) : [],
    dateDeadline:
      typeof raw?.date_deadline === "string" && raw.date_deadline.trim()
        ? raw.date_deadline.trim()
        : null,
    createDate: String(raw?.create_date || ""),
    writeDate: String(raw?.write_date || ""),
    state: String(raw?.state || ""),
    descriptionHtml: typeof raw?.description === "string" ? raw.description : "",
    active: raw?.active !== false,
  };
}

export async function fetchOdooProjectTasks(options?: {
  projectId?: number;
  stageIds?: number[];
  includeArchived?: boolean;
  topLevelOnly?: boolean;
}): Promise<{ tasks: OdooTaskRecord[]; tagMap: Map<number, string> }> {
  const cfg = getOdooConnectionConfig();
  if (!cfg) throw new Error("ODOO_API_KEY não configurada.");
  const projectId = options?.projectId || cfg.projectId;

  const domain: any[] = [["project_id", "=", projectId]];
  if (options?.topLevelOnly !== false) {
    domain.push(["parent_id", "=", false]);
  }
  if (!options?.includeArchived) {
    domain.push(["active", "=", true]);
  }
  if (Array.isArray(options?.stageIds) && options!.stageIds.length > 0) {
    domain.push(["stage_id", "in", options!.stageIds]);
  }

  const [tagMap, rawTasks] = await Promise.all([
    fetchOdooTaskTags(),
    executeOdooKw<any[]>(
      "project.task",
      "search_read",
      [domain],
      {
        fields: [
          "id",
          "name",
          "stage_id",
          "sequence",
          "priority",
          "tag_ids",
          "user_ids",
          "date_deadline",
          "create_date",
          "write_date",
          "state",
          "description",
          "active",
        ],
        order: "stage_id asc, priority desc, sequence asc, id asc",
      }
    ),
  ]);

  const tasks = (Array.isArray(rawTasks) ? rawTasks : []).map((r) =>
    normalizeRawOdooTask(r, tagMap)
  );
  return { tasks, tagMap };
}

export async function fetchOdooTaskById(taskId: number): Promise<OdooTaskRecord | null> {
  const [tagMap, rawTasks] = await Promise.all([
    fetchOdooTaskTags(),
    executeOdooKw<any[]>(
      "project.task",
      "search_read",
      [[["id", "=", taskId]]],
      {
        fields: [
          "id",
          "name",
          "stage_id",
          "sequence",
          "priority",
          "tag_ids",
          "user_ids",
          "date_deadline",
          "create_date",
          "write_date",
          "state",
          "description",
          "active",
        ],
        limit: 1,
      }
    ),
  ]);

  const first = Array.isArray(rawTasks) ? rawTasks[0] : null;
  return first ? normalizeRawOdooTask(first, tagMap) : null;
}

export async function resolveOdooTagIdsByNames(
  tagNames: string[],
  options?: { createMissing?: boolean }
): Promise<number[]> {
  const cleanNames = Array.from(
    new Set(
      (Array.isArray(tagNames) ? tagNames : [])
        .map((n) => String(n || "").trim())
        .filter((n) => n.length > 0 && n.length <= 60)
    )
  );
  if (cleanNames.length === 0) return [];

  const norm = (s: string) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/\.+$/, "");

  const existingMap = await fetchOdooTaskTags();
  const byNorm = new Map<string, number>();
  for (const [id, name] of existingMap.entries()) {
    const k = norm(name);
    if (k && !byNorm.has(k)) byNorm.set(k, id);
  }

  const matchedIds = new Set<number>();
  for (const rawName of cleanNames) {
    const key = norm(rawName);
    const existingId = byNorm.get(key);
    if (existingId) {
      matchedIds.add(existingId);
      continue;
    }
    if (options?.createMissing !== false) {
      try {
        const createdId = await executeOdooKw<number>("project.tags", "create", [
          { name: rawName },
        ]);
        const numId = Number(createdId);
        if (Number.isInteger(numId) && numId > 0) {
          matchedIds.add(numId);
          byNorm.set(key, numId);
        }
      } catch (err: any) {
        console.warn(`[ODOO] Não foi possível criar etiqueta "${rawName}":`, err?.message || err);
      }
    }
  }

  return Array.from(matchedIds);
}

export async function createOdooTask(fields: {
  name: string;
  stage_id?: number;
  sequence?: number;
  priority?: "0" | "1";
  description?: string;
  date_deadline?: string | false;
  project_id?: number;
  tag_ids?: number[];
}): Promise<number> {
  const cfg = getOdooConnectionConfig();
  if (!cfg) throw new Error("ODOO_API_KEY não configurada.");

  const payload: Record<string, unknown> = {
    project_id: fields.project_id || cfg.projectId,
    name: String(fields.name || "Pedido Totem").slice(0, 180),
    ...(fields.stage_id ? { stage_id: fields.stage_id } : {}),
    ...(typeof fields.sequence === "number" ? { sequence: fields.sequence } : {}),
    ...(fields.priority ? { priority: fields.priority } : {}),
    ...(fields.description !== undefined ? { description: fields.description } : {}),
    ...(fields.date_deadline ? { date_deadline: fields.date_deadline } : {}),
    ...(Array.isArray(fields.tag_ids) && fields.tag_ids.length > 0
      ? { tag_ids: [[6, 0, fields.tag_ids]] }
      : {}),
  };

  const taskId = await executeOdooKw<number>("project.task", "create", [payload]);
  return Number(taskId);
}

export async function updateOdooTask(
  taskId: number,
  fields: Partial<{
    name: string;
    stage_id: number;
    sequence: number;
    priority: "0" | "1";
    description: string;
    date_deadline: string | false;
  }>
): Promise<boolean> {
  if (!taskId || !Number.isFinite(taskId)) return false;
  const cleanFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) cleanFields[k] = v;
  }
  if (Object.keys(cleanFields).length === 0) return true;
  const res = await executeOdooKw<boolean>("project.task", "write", [[taskId], cleanFields]);
  return Boolean(res);
}
