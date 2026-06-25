/**
 * Thin REST client for the SiteChat API. Only the calls the widget needs:
 * register the visitor public key, fetch the team public key to encrypt to,
 * and open (get-or-create) the visitor's conversation.
 */
export class SiteChatApi {
  constructor(private readonly apiUrl: string) {
    this.apiUrl = apiUrl.replace(/\/$/, "");
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const resp = await fetch(`${this.apiUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      throw new Error(`SiteChat API ${path} failed: ${resp.status}`);
    }
    return resp.json() as Promise<T>;
  }

  private async get<T>(path: string): Promise<T> {
    const resp = await fetch(`${this.apiUrl}${path}`);
    if (!resp.ok) {
      throw new Error(`SiteChat API ${path} failed: ${resp.status}`);
    }
    return resp.json() as Promise<T>;
  }

  registerVisitor(publicKey: string): Promise<{ id: string }> {
    return this.post("/api/visitors/", { public_key: publicKey });
  }

  async getTeamPublicKey(businessId: string): Promise<string> {
    const data = await this.get<{ team_public_key: string }>(
      `/api/businesses/${businessId}/public-key/`,
    );
    return data.team_public_key;
  }

  openConversation(
    businessId: string,
    visitorId: string,
  ): Promise<{ id: string }> {
    return this.post("/api/conversations/", {
      business_id: businessId,
      visitor_id: visitorId,
    });
  }
}
