/**
 * @urbantrends/sitechat — embeddable E2EE chat widget SDK.
 *
 * All cryptography uses libsodium-wrappers exclusively (X25519 sealed boxes),
 * per the binding Crypto Spec in /CLAUDE.md. No Web Crypto, no other
 * primitives, no hand-rolled crypto. The server only ever sees ciphertext.
 */
export const SITECHAT_SDK_VERSION = "0.1.0";

export type SiteChatConfig = {
  /** Public business identifier the widget encrypts conversations to. */
  businessId: string;
  /** Base URL of the SiteChat API/relay. */
  apiUrl: string;
};

export { SiteChatClient } from "./client";
export type {
  SiteChatClientConfig,
  IncomingMessage,
  SiteChatEvents,
} from "./client";
export { ChatWidget } from "./ChatWidget";
export { SiteChatApi } from "./api";
export {
  ready,
  generateKeyPair,
  sealTo,
  openSealed,
  type KeyPair,
} from "./crypto";
