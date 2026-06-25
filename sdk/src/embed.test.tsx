// @vitest-environment jsdom
/**
 * Tests for the standalone embed layer (the no-bundler <script> path).
 *
 * Scope is the embed layer's own responsibilities: resolving config from the
 * script tag / data attributes, validating untrusted values before they reach
 * the network, and mounting widgets into the right targets. ChatWidget's client
 * (IndexedDB / fetch / WebSocket) is mocked out so these tests stay about
 * mounting behaviour, not the E2EE transport (which crypto.test.ts covers).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock the visitor client so ChatWidget renders without touching IndexedDB,
// fetch, or WebSocket. The embed layer's job ends at "rendered the widget".
vi.mock("./client", () => {
  class SiteChatClient {
    constructor(_config: unknown) {}
    on(): void {}
    async init(): Promise<void> {}
    async connect(): Promise<void> {}
    send(): string {
      return "msg-id";
    }
    sendTyping(): void {}
    disconnect(): void {}
  }
  return { SiteChatClient };
});

const VALID = {
  businessId: "biz_abc123",
  apiUrl: "https://sitechat.urbantrends.dev",
};

/** Append a SiteChat-style <script> tag carrying config as data-* attributes. */
function addScript(attrs: Record<string, string>): HTMLScriptElement {
  const el = document.createElement("script");
  for (const [k, v] of Object.entries(attrs)) el.dataset[k] = v;
  document.body.appendChild(el);
  return el;
}

/** Import embed.tsx fresh so its load-time auto-mount runs against the current
 *  DOM (module-level state like the single-launcher guard resets each time). */
async function loadEmbed(): Promise<typeof import("./embed")> {
  return import("./embed");
}

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  delete (window as { SiteChat?: unknown }).SiteChat;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("embed auto-mount", () => {
  it("mounts a floating launcher from valid script-tag config", async () => {
    addScript({ businessId: VALID.businessId, apiUrl: VALID.apiUrl });
    await loadEmbed();

    await vi.waitFor(() => {
      const root = document.querySelector("[data-sitechat-root]");
      expect(root).not.toBeNull();
      expect(root?.querySelector("button")).not.toBeNull();
    });
  });

  it("accepts an http://localhost apiUrl for local development", async () => {
    addScript({ businessId: VALID.businessId, apiUrl: "http://localhost:8000" });
    await loadEmbed();

    await vi.waitFor(() =>
      expect(document.querySelector("[data-sitechat-root]")).not.toBeNull(),
    );
  });

  it("mounts inline into a [data-sitechat] element, config from the script", async () => {
    addScript({ businessId: VALID.businessId, apiUrl: VALID.apiUrl });
    const target = document.createElement("div");
    target.setAttribute("data-sitechat", "");
    document.body.appendChild(target);

    await loadEmbed();

    await vi.waitFor(() => expect(target.childElementCount).toBeGreaterThan(0));
    // Inline mount must NOT also spawn a floating launcher.
    expect(document.querySelector("[data-sitechat-root]")).toBeNull();
  });

  it("does nothing when no config is present", async () => {
    await loadEmbed();
    expect(document.querySelector("[data-sitechat-root]")).toBeNull();
  });
});

describe("embed config validation", () => {
  it("rejects a non-https, non-localhost apiUrl", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    addScript({ businessId: VALID.businessId, apiUrl: "http://evil.example.com" });
    await loadEmbed();

    expect(document.querySelector("[data-sitechat-root]")).toBeNull();
    expect(err).not.toHaveBeenCalled(); // treated as absent config, no mount attempt
  });

  it("rejects a businessId that isn't the issued format", async () => {
    addScript({ businessId: "../visitors", apiUrl: VALID.apiUrl });
    await loadEmbed();
    expect(document.querySelector("[data-sitechat-root]")).toBeNull();
  });

  it("rejects a malformed apiUrl", async () => {
    addScript({ businessId: VALID.businessId, apiUrl: "not a url" });
    await loadEmbed();
    expect(document.querySelector("[data-sitechat-root]")).toBeNull();
  });
});

describe("window.SiteChat global", () => {
  it("exposes mount and version", async () => {
    await loadEmbed();
    expect(typeof window.SiteChat?.mount).toBe("function");
    expect(window.SiteChat?.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("mounts programmatically into a caller-supplied container", async () => {
    const { SiteChat } = await loadEmbed();
    const container = document.createElement("div");
    document.body.appendChild(container);

    SiteChat.mount(container, VALID, "inline");

    await vi.waitFor(() =>
      expect(container.childElementCount).toBeGreaterThan(0),
    );
  });

  it("refuses to mount invalid config and logs an error", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { SiteChat } = await loadEmbed();
    const container = document.createElement("div");

    SiteChat.mount(container, { businessId: "bad/id", apiUrl: "ftp://x" }, "inline");

    expect(container.childElementCount).toBe(0);
    expect(err).toHaveBeenCalledWith(
      expect.stringContaining("invalid businessId or apiUrl"),
    );
  });

  it("keeps a single floating launcher across repeated mount calls", async () => {
    addScript({ businessId: VALID.businessId, apiUrl: VALID.apiUrl });
    const { SiteChat } = await loadEmbed();

    await vi.waitFor(() =>
      expect(document.querySelector("[data-sitechat-root]")).not.toBeNull(),
    );

    // A second floating mount on a fresh node must be a no-op.
    const another = document.createElement("div");
    document.body.appendChild(another);
    SiteChat.mount(another, VALID, "floating");

    expect(another.childElementCount).toBe(0);
    expect(document.querySelectorAll("[data-sitechat-root]")).toHaveLength(1);
  });
});
