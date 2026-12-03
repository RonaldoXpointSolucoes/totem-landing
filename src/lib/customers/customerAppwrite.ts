import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { CustomerAccount } from "@/types/customer";
import { DeliveryAddress } from "@/types/order";
import { formatPhone, normalizePhone } from "@/lib/customers/phoneUtils";

const CUSTOMERS_COLLECTION_ID = "customers";
let collectionProvisionPromise: Promise<boolean> | null = null;
let collectionReady = false;

async function appwriteRest(path: string, method: "GET" | "POST" | "PATCH", body?: unknown) {
  const apiKey = APPWRITE_CONFIG.apiKey;
  if (!apiKey) return { ok: false as const, status: 0, data: null };

  try {
    const res = await fetch(`${APPWRITE_CONFIG.endpoint}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Appwrite-Project": APPWRITE_CONFIG.projectId,
        "X-Appwrite-Key": apiKey,
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } catch {
    return { ok: false as const, status: 0, data: null };
  }
}

async function ensureCustomersCollection(): Promise<boolean> {
  if (collectionReady) return true;
  if (!APPWRITE_CONFIG.apiKey) return false;
  if (collectionProvisionPromise) return collectionProvisionPromise;

  collectionProvisionPromise = (async () => {
    const dbId = APPWRITE_CONFIG.databaseId;
    const check = await appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}`, "GET");
    if (check.ok) {
      collectionReady = true;
      return true;
    }
    if (check.status !== 404) return false;

    const createRes = await appwriteRest(`/databases/${dbId}/collections`, "POST", {
      collectionId: CUSTOMERS_COLLECTION_ID,
      name: "Customers",
      documentSecurity: false,
      permissions: [],
    });
    if (!createRes.ok && createRes.status !== 409) return false;

    await Promise.allSettled([
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/attributes/string`, "POST", {
        key: "customer_id",
        size: 80,
        required: true,
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/attributes/string`, "POST", {
        key: "email",
        size: 160,
        required: false,
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/attributes/string`, "POST", {
        key: "whatsapp",
        size: 40,
        required: false,
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/attributes/string`, "POST", {
        key: "name",
        size: 160,
        required: false,
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/attributes/string`, "POST", {
        key: "profile_json",
        size: 16000,
        required: true,
      }),
    ]);

    await new Promise((r) => setTimeout(r, 600));
    await Promise.allSettled([
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/indexes`, "POST", {
        key: "idx_customer_email",
        type: "key",
        attributes: ["email"],
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/indexes`, "POST", {
        key: "idx_customer_whatsapp",
        type: "key",
        attributes: ["whatsapp"],
      }),
      appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/indexes`, "POST", {
        key: "idx_customer_id",
        type: "key",
        attributes: ["customer_id"],
      }),
    ]);

    collectionReady = true;
    return true;
  })();

  const ok = await collectionProvisionPromise;
  if (!ok) collectionProvisionPromise = null;
  return ok;
}

function safeDocId(customerId: string): string {
  const sanitized = customerId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 36);
  return sanitized || `cust_${Date.now()}`;
}

function parseAppwriteCustomerDoc(doc: any): CustomerAccount | null {
  if (!doc) return null;
  try {
    if (typeof doc.profile_json === "string" && doc.profile_json.trim()) {
      const parsed = JSON.parse(doc.profile_json) as CustomerAccount;
      if (parsed && parsed.id) return parsed;
    }
  } catch {}
  return null;
}

export async function syncCustomerToAppwrite(customer: CustomerAccount): Promise<void> {
  try {
    const ready = await ensureCustomersCollection();
    if (!ready) return;

    const dbId = APPWRITE_CONFIG.databaseId;
    const docId = safeDocId(customer.id);
    const payload = {
      customer_id: customer.id,
      email: (customer.email || "").trim().toLowerCase(),
      whatsapp: normalizePhone(customer.whatsapp || ""),
      name: (customer.name || "").slice(0, 160),
      profile_json: JSON.stringify(customer).slice(0, 15900),
    };

    const existing = await appwriteRest(
      `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents/${docId}`,
      "GET"
    );
    if (existing.ok) {
      await appwriteRest(
        `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents/${docId}`,
        "PATCH",
        { data: payload }
      );
      return;
    }

    await appwriteRest(`/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents`, "POST", {
      documentId: docId,
      data: payload,
    });
  } catch {}
}

export async function findCustomerInAppwriteByEmail(email: string): Promise<CustomerAccount | null> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail || !APPWRITE_CONFIG.apiKey) return null;

  const dbId = APPWRITE_CONFIG.databaseId;
  try {
    if (await ensureCustomersCollection()) {
      const query = encodeURIComponent(JSON.stringify({ method: "equal", attribute: "email", values: [cleanEmail] }));
      const res = await appwriteRest(
        `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents?queries[]=${query}`,
        "GET"
      );
      const docs = res.data?.documents;
      if (Array.isArray(docs) && docs.length > 0) {
        const parsed = parseAppwriteCustomerDoc(docs[0]);
        if (parsed) return parsed;
      }

      // Fallback caso índice ainda esteja sendo criado
      const allRes = await appwriteRest(
        `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents`,
        "GET"
      );
      if (Array.isArray(allRes.data?.documents)) {
        for (const doc of allRes.data.documents) {
          const parsed = parseAppwriteCustomerDoc(doc);
          if (parsed && (parsed.email || "").trim().toLowerCase() === cleanEmail) {
            return parsed;
          }
        }
      }
    }
  } catch {}

  // Fallback secundário: recupera histórico do mesmo e-mail direto da collection de pedidos
  try {
    const query = encodeURIComponent(
      JSON.stringify({ method: "equal", attribute: "customer_email", values: [cleanEmail] })
    );
    const ordersRes = await appwriteRest(
      `/databases/${dbId}/collections/${APPWRITE_CONFIG.collections.orders}/documents?queries[]=${query}`,
      "GET"
    );
    const docs = ordersRes.data?.documents;
    if (Array.isArray(docs) && docs.length > 0) {
      const latest = docs[docs.length - 1];
      let addr: DeliveryAddress | undefined;
      try {
        if (typeof latest.delivery_address_json === "string") {
          addr = JSON.parse(latest.delivery_address_json);
        } else if (latest.delivery_address && typeof latest.delivery_address === "object") {
          addr = latest.delivery_address;
        }
      } catch {}

      const phone = normalizePhone(latest.customer_whatsapp || "");
      const docDigits = String(latest.customer_document || "").replace(/\D/g, "");
      const recovered: CustomerAccount = {
        id: `cust_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: latest.customer_name || cleanEmail.split("@")[0],
        email: cleanEmail,
        whatsapp: phone,
        whatsappFormatted: phone ? formatPhone(phone) : "",
        document: latest.customer_document || undefined,
        personType: docDigits.length === 14 ? "company" : "individual",
        addresses: addr ? [addr] : [],
        defaultAddress: addr,
        createdAt: latest.$createdAt || new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
        loginMethod: "google",
        totalOrdersCount: docs.length,
        totalSpentCents: docs.reduce((s: number, o: any) => s + Number(o.total_cents || 0), 0),
        lastOrderNumber: latest.order_number || latest.$id,
        lastOrderDate: latest.$createdAt,
        lastOrderStatus: latest.status,
        lastOrderTotalCents: Number(latest.total_cents || 0),
      };
      return recovered;
    }
  } catch {}

  return null;
}

export async function findCustomerInAppwriteByWhatsapp(whatsapp: string): Promise<CustomerAccount | null> {
  const cleanPhone = normalizePhone(whatsapp || "");
  if (!cleanPhone || !APPWRITE_CONFIG.apiKey) return null;

  const dbId = APPWRITE_CONFIG.databaseId;
  try {
    if (await ensureCustomersCollection()) {
      const query = encodeURIComponent(
        JSON.stringify({ method: "equal", attribute: "whatsapp", values: [cleanPhone] })
      );
      const res = await appwriteRest(
        `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents?queries[]=${query}`,
        "GET"
      );
      const docs = res.data?.documents;
      if (Array.isArray(docs) && docs.length > 0) {
        const parsed = parseAppwriteCustomerDoc(docs[0]);
        if (parsed) return parsed;
      }
      const allRes = await appwriteRest(
        `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents`,
        "GET"
      );
      if (Array.isArray(allRes.data?.documents)) {
        for (const doc of allRes.data.documents) {
          const parsed = parseAppwriteCustomerDoc(doc);
          if (parsed && normalizePhone(parsed.whatsapp || "") === cleanPhone) {
            return parsed;
          }
        }
      }
    }
  } catch {}
  return null;
}

export async function findCustomerInAppwriteById(customerId: string): Promise<CustomerAccount | null> {
  if (!customerId || !APPWRITE_CONFIG.apiKey) return null;
  const dbId = APPWRITE_CONFIG.databaseId;
  try {
    if (!(await ensureCustomersCollection())) return null;
    const direct = await appwriteRest(
      `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents/${safeDocId(customerId)}`,
      "GET"
    );
    if (direct.ok) {
      const parsed = parseAppwriteCustomerDoc(direct.data);
      if (parsed) return parsed;
    }
    const query = encodeURIComponent(
      JSON.stringify({ method: "equal", attribute: "customer_id", values: [customerId] })
    );
    const byAttr = await appwriteRest(
      `/databases/${dbId}/collections/${CUSTOMERS_COLLECTION_ID}/documents?queries[]=${query}`,
      "GET"
    );
    const docs = byAttr.data?.documents;
    if (Array.isArray(docs) && docs.length > 0) {
      return parseAppwriteCustomerDoc(docs[0]);
    }
  } catch {}
  return null;
}
