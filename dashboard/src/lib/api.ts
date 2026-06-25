/**
 * REST client for the SiteChat dashboard.
 *
 * The base URL is the public API origin (the relay). The dashboard only ever
 * sends the auth verifier and fetches wrapped/public material — never the admin
 * code, the unwrapped key, or any plaintext.
 */
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!resp.ok) {
    let detail = `${resp.status}`;
    try {
      detail = JSON.stringify(await resp.json());
    } catch {
      /* ignore */
    }
    throw new Error(`API ${path} failed: ${detail}`);
  }
  if (resp.status === 204) return undefined as T;
  return resp.json() as Promise<T>;
}

function authed(token: string): RequestInit {
  return { headers: { Authorization: `Bearer ${token}` } };
}

export type ConversationDto = {
  id: string;
  visitor_id: string;
  visitor_public_key: string;
  created_at: string;
  updated_at: string;
};

export type MessageDto = {
  msg_id: string;
  sender: "visitor" | "staff";
  ciphertext: string;
  ts: string;
};

export const api = {
  createBusiness(payload: Record<string, string>): Promise<{ id: string }> {
    return request("/api/businesses/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getAuthSalt(businessId: string): Promise<{ salt_auth: string }> {
    return request(`/api/businesses/${businessId}/auth/`);
  },

  authenticate(
    businessId: string,
    authVerifier: string,
  ): Promise<{ token: string; business_id: string }> {
    return request(`/api/businesses/${businessId}/auth/`, {
      method: "POST",
      body: JSON.stringify({ auth_verifier: authVerifier }),
    });
  },

  getKeys(
    businessId: string,
    token: string,
  ): Promise<{ wrapped_secret_key: string; salt_wrap: string; nonce: string }> {
    return request(`/api/businesses/${businessId}/keys/`, authed(token));
  },

  getRecoverySalt(businessId: string): Promise<{ salt_recovery_auth: string }> {
    return request(`/api/businesses/${businessId}/recovery/`);
  },

  recover(
    businessId: string,
    recoveryVerifier: string,
  ): Promise<{
    token: string;
    business_id: string;
    wrapped_secret_key: string;
    salt_wrap: string;
    nonce: string;
  }> {
    return request(`/api/businesses/${businessId}/recovery/`, {
      method: "POST",
      body: JSON.stringify({ recovery_auth_verifier: recoveryVerifier }),
    });
  },

  resetAdmin(
    businessId: string,
    token: string,
    material: Record<string, string>,
  ): Promise<{ token: string }> {
    // Returns a fresh session token; the recovery session is revoked server-side.
    return request(`/api/businesses/${businessId}/reset-admin/`, {
      ...authed(token),
      method: "POST",
      body: JSON.stringify(material),
    });
  },

  listConversations(token: string): Promise<ConversationDto[]> {
    return request("/api/conversations/", authed(token));
  },

  getMessages(
    conversationId: string,
    token: string,
    cursor?: string,
  ): Promise<{ results: MessageDto[]; next: string | null }> {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return request(
      `/api/conversations/${conversationId}/messages/${q}`,
      authed(token),
    );
  },
};

/** ws(s):// URL for the staff side of a conversation. */
export function staffSocketUrl(conversationId: string, token: string): string {
  const base = API_URL.replace(/^http/, "ws");
  return `${base}/ws/chat/${conversationId}/?role=staff&token=${encodeURIComponent(token)}`;
}
