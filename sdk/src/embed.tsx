/**
 * Standalone embed entry — the no-bundler, no-React "drop one tag" path.
 *
 * This file is bundled by tsup into a single self-contained IIFE
 * (`dist/sitechat.js`) that ships its own React + ReactDOM and libsodium. A
 * client embeds it with nothing but:
 *
 *   <script src="https://cdn/.../sitechat.js"
 *           data-business-id="biz_abc123"
 *           data-api-url="https://sitechat.urbantrends.dev"
 *           defer></script>
 *
 * On load it reads config from the script tag's data-* attributes and either
 * mounts inline (into any element carrying `data-sitechat`) or attaches a
 * floating launcher in the corner. A `window.SiteChat` global is also exposed
 * for programmatic mounting. All crypto still runs client-side in
 * SiteChatClient (libsodium sealed boxes); the embed layer adds no primitives.
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { ChatWidget } from "./ChatWidget";
import type { SiteChatClientConfig } from "./client";
import { SITECHAT_SDK_VERSION } from "./index";

const MOUNT_FLAG = "__sitechatMounted";

/** A floating launcher already exists — there should only ever be one. */
let floatingMounted = false;

/** Public IDs the server issues; constrain before using in a URL path. */
const BUSINESS_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_URL_LEN = 2048;

/**
 * Validate config read from untrusted page markup before it reaches the network
 * layer. `apiUrl` must be a well-formed https origin (http only for localhost
 * dev) so a tampered `data-api-url` can't redirect visitor key registration to
 * an attacker; `businessId` must match the issued format since it lands in a
 * URL path. Returns null (silently skips mounting) on anything invalid.
 */
function validateConfig(config: SiteChatClientConfig): SiteChatClientConfig | null {
  if (!BUSINESS_ID_RE.test(config.businessId)) return null;
  if (config.apiUrl.length > MAX_URL_LEN) return null;
  let url: URL;
  try {
    url = new URL(config.apiUrl);
  } catch {
    return null;
  }
  const isLocalhost = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
    return null;
  }
  return config;
}

/** Floating launcher: a corner bubble that toggles the chat widget open. */
function FloatingWidget(props: SiteChatClientConfig) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        position: "fixed",
        bottom: 20,
        right: 20,
        zIndex: 2147483000,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 12,
        fontFamily: "system-ui, sans-serif",
      }}
    >
      {open && <ChatWidget {...props} />}
      <button
        type="button"
        aria-label={open ? "Close chat" : "Open chat"}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          border: "none",
          background: "#2563eb",
          color: "#fff",
          fontSize: 24,
          cursor: "pointer",
          boxShadow: "0 4px 16px rgba(0,0,0,0.2)",
        }}
      >
        {open ? "✕" : "\u{1F4AC}"}
      </button>
    </div>
  );
}

/**
 * Mount a chat widget into a specific container. Use this for full control —
 * e.g. an inline support panel rather than the floating launcher.
 */
function mount(
  target: Element,
  config: SiteChatClientConfig,
  variant: "inline" | "floating" = "inline",
): void {
  const valid = validateConfig(config);
  if (!valid) {
    console.error("SiteChat: invalid businessId or apiUrl; not mounting.");
    return;
  }
  if (variant === "floating" && floatingMounted) return; // only one launcher

  const el = target as Element & { [MOUNT_FLAG]?: boolean };
  if (el[MOUNT_FLAG]) return; // idempotent — never double-mount a node
  el[MOUNT_FLAG] = true;
  if (variant === "floating") floatingMounted = true;

  createRoot(target).render(
    <StrictMode>
      {variant === "floating" ? (
        <FloatingWidget {...valid} />
      ) : (
        <ChatWidget {...valid} />
      )}
    </StrictMode>,
  );
}

/**
 * Resolve validated `{ businessId, apiUrl }` from an element's data-* attributes.
 * Returns null if attributes are missing or fail validation, so callers treat
 * bad config as simply absent (no orphan DOM, no network call).
 */
function configFrom(el: HTMLElement | null): SiteChatClientConfig | null {
  const businessId = el?.dataset.businessId?.trim();
  const apiUrl = el?.dataset.apiUrl?.trim();
  if (!businessId || !apiUrl) return null;
  return validateConfig({ businessId, apiUrl });
}

/** Best-effort locate the embedding <script> tag to read its config from. */
function findScript(): HTMLScriptElement | null {
  if (document.currentScript instanceof HTMLScriptElement) {
    return document.currentScript;
  }
  // Fallbacks for async/deferred execution where currentScript is null.
  const byData = document.querySelector<HTMLScriptElement>(
    "script[data-business-id][data-api-url]",
  );
  if (byData) return byData;
  // Require config attributes so we never latch onto an unrelated script whose
  // src merely contains "sitechat" (analytics, other CDNs, etc.).
  return document.querySelector<HTMLScriptElement>(
    'script[src*="sitechat"][data-business-id][data-api-url]',
  );
}

/**
 * Auto-mount on load:
 *   1. Every element with `data-sitechat` gets an inline widget (config read
 *      from that element's own data-* attributes, falling back to the script).
 *   2. Otherwise, if the script tag carries config, attach a floating launcher.
 *
 * `scriptConfig` is resolved from the embedding <script> synchronously at load
 * (when `document.currentScript` is still valid) and passed in, since it's null
 * inside the deferred DOMContentLoaded callback.
 */
function autoMount(scriptConfig: SiteChatClientConfig | null): void {
  const inlineTargets = document.querySelectorAll<HTMLElement>("[data-sitechat]");
  let mountedInline = false;
  inlineTargets.forEach((el) => {
    const config = configFrom(el) ?? scriptConfig;
    if (config) {
      mount(el, config, "inline");
      mountedInline = true;
    }
  });

  if (mountedInline || !scriptConfig) return;

  const host = document.createElement("div");
  host.setAttribute("data-sitechat-root", "");
  document.body.appendChild(host);
  mount(host, scriptConfig, "floating");
}

// Resolve config from the embedding script synchronously — currentScript is
// reliable here but null inside the deferred DOMContentLoaded callback below.
const scriptConfig = configFrom(findScript());

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => autoMount(scriptConfig), {
    once: true,
  });
} else {
  autoMount(scriptConfig);
}

const SiteChat = { mount, version: SITECHAT_SDK_VERSION };

declare global {
  interface Window {
    SiteChat?: typeof SiteChat;
  }
}

if (typeof window !== "undefined") {
  window.SiteChat = SiteChat;
}

export { mount, SiteChat };
