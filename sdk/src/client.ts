/**
 * SiteChatClient — headless visitor-side controller.
 *
 * Ties together identity (X25519 keypair in IndexedDB), the REST API, and the
 * WebSocket relay. Outgoing messages are sealed to the team public key;
 * incoming staff replies are opened with the visitor keypair. The relay only
 * ever sees ciphertext.
 */
import {
  type KeyPair,
  generateKeyPair,
  openSealed,
  ready,
  sealTo,
} from "./crypto";
import { SiteChatApi } from "./api";
import {
  loadKeyPair,
  loadVisitorId,
  saveKeyPair,
  saveVisitorId,
} from "./storage";

export type SiteChatClientConfig = {
  businessId: string;
  apiUrl: string;
};

export type IncomingMessage = {
  sender: "visitor" | "staff";
  msgId: string;
  /** Decrypted UTF-8 plaintext. */
  text: string;
  ts: string;
};

export type SiteChatEvents = {
  message?: (msg: IncomingMessage) => void;
  presence?: (state: "online" | "offline") => void;
  typing?: () => void;
  ack?: (msgId: string) => void;
};

function wsUrl(apiUrl: string, conversationId: string, visitorId: string): string {
  const base = apiUrl.replace(/^http/, "ws").replace(/\/$/, "");
  return `${base}/ws/chat/${conversationId}/?role=visitor&visitor_id=${visitorId}`;
}

function uuid(): string {
  return crypto.randomUUID();
}

export class SiteChatClient {
  private readonly api: SiteChatApi;
  private keyPair!: KeyPair;
  private teamPublicKey!: string;
  private conversationId!: string;
  private visitorId!: string;
  private socket: WebSocket | null = null;
  private handlers: SiteChatEvents = {};

  constructor(private readonly config: SiteChatClientConfig) {
    this.api = new SiteChatApi(config.apiUrl);
  }

  on(handlers: SiteChatEvents): void {
    this.handlers = { ...this.handlers, ...handlers };
  }

  /** Restore or create identity, register with the API, open the conversation. */
  async init(): Promise<void> {
    await ready();

    let keyPair = await loadKeyPair();
    if (!keyPair) {
      keyPair = generateKeyPair();
      await saveKeyPair(keyPair);
    }
    this.keyPair = keyPair;

    let visitorId = await loadVisitorId();
    if (!visitorId) {
      const registered = await this.api.registerVisitor(keyPair.publicKey);
      visitorId = registered.id;
      await saveVisitorId(visitorId);
    }
    this.visitorId = visitorId;

    this.teamPublicKey = await this.api.getTeamPublicKey(this.config.businessId);
    const conversation = await this.api.openConversation(
      this.config.businessId,
      this.visitorId,
    );
    this.conversationId = conversation.id;
  }

  /** Open the relay WebSocket. Resolves once the socket is open. */
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(
        wsUrl(this.config.apiUrl, this.conversationId, this.visitorId),
      );
      this.socket = socket;
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("SiteChat WebSocket error"));
      socket.onmessage = (event) => this.onFrame(event.data);
    });
  }

  /** Seal a message to the team key and send it over the relay. */
  send(text: string): string {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error("SiteChat is not connected");
    }
    const msgId = uuid();
    this.socket.send(
      JSON.stringify({
        type: "message",
        conversation_id: this.conversationId,
        msg_id: msgId,
        ciphertext: sealTo(text, this.teamPublicKey),
        ts: new Date().toISOString(),
      }),
    );
    return msgId;
  }

  sendTyping(): void {
    this.socket?.send(JSON.stringify({ type: "typing" }));
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
  }

  private onFrame(data: string): void {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    switch (frame.type) {
      case "message": {
        // Staff replies are sealed to us and decrypt here. A frame we can't
        // open is one sealed to the team key — e.g. our own message echoed to a
        // second visitor tab. Skip it rather than throwing.
        let text: string;
        try {
          text = openSealed(frame.ciphertext as string, this.keyPair);
        } catch {
          break;
        }
        this.handlers.message?.({
          sender: frame.sender as "visitor" | "staff",
          msgId: frame.msg_id as string,
          text,
          ts: frame.ts as string,
        });
        break;
      }
      case "ack":
        this.handlers.ack?.(frame.msg_id as string);
        break;
      case "presence":
        this.handlers.presence?.(frame.state as "online" | "offline");
        break;
      case "typing":
        this.handlers.typing?.();
        break;
    }
  }
}
