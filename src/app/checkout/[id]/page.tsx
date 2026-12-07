import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type LegacyCheckoutSearchParams = Record<string, string | string[] | undefined>;

function readFirstSearchParam(
  searchParams: LegacyCheckoutSearchParams,
  keys: string[]
): string {
  for (const key of keys) {
    const raw = searchParams[key];
    if (Array.isArray(raw)) {
      const first = raw.find((item) => typeof item === "string" && item.trim().length > 0);
      if (first) return first.trim();
    } else if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return "";
}

function normalizeOrderId(rawId: string): string {
  try {
    return decodeURIComponent(rawId).trim();
  } catch {
    return String(rawId || "").trim();
  }
}

function isValidOrderReference(orderId: string, hasToken: boolean): boolean {
  if (!orderId) return false;
  const lowered = orderId.toLowerCase();
  if (
    lowered === "null" ||
    lowered === "undefined" ||
    lowered === "nan" ||
    lowered === "checkout" ||
    lowered === "retorno"
  ) {
    return false;
  }
  if (/^(TOT|CUST)-[A-Z0-9-]{4,}$/i.test(orderId)) return true;
  if (/^ord_[A-Za-z0-9_]{8,}$/.test(orderId)) return true;
  if (/^[A-Za-z0-9]{16,36}$/.test(orderId)) return true;
  return hasToken && /^[A-Za-z0-9_-]{3,80}$/.test(orderId);
}

function resolveLegacyCheckoutRedirectUrl(
  rawId: string,
  searchParams: LegacyCheckoutSearchParams
): string {
  const orderId = normalizeOrderId(rawId);
  const token = readFirstSearchParam(searchParams, ["t", "token"]);

  if (!isValidOrderReference(orderId, Boolean(token))) {
    return "/checkout";
  }

  if (!token) {
    return "/cliente";
  }

  const targetParams = new URLSearchParams();
  targetParams.set("orderId", orderId);
  targetParams.set("token", token);

  return `/checkout/retorno?${targetParams.toString()}`;
}

export default async function LegacyCheckoutRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<LegacyCheckoutSearchParams>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  redirect(resolveLegacyCheckoutRedirectUrl(id, resolvedSearchParams));
}
