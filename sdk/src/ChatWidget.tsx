/**
 * Minimal embeddable chat widget. Wraps SiteChatClient with a small React UI.
 *
 * Styling is intentionally lean (inline) so the SDK stays dependency-light to
 * embed; richer shadcn/ui theming is a later polish item, not part of proving
 * the E2EE round-trip. All crypto runs in SiteChatClient (libsodium only).
 */
import { useEffect, useRef, useState } from "react";

import { SiteChatClient, type SiteChatClientConfig } from "./client";

type Bubble = { id: string; sender: "visitor" | "staff"; text: string };

export function ChatWidget(props: SiteChatClientConfig) {
  const { businessId, apiUrl } = props;
  const clientRef = useRef<SiteChatClient | null>(null);
  const [messages, setMessages] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState("");
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const client = new SiteChatClient({ businessId, apiUrl });
    clientRef.current = client;
    let cancelled = false;

    client.on({
      message: (msg) =>
        setMessages((prev) => [
          ...prev,
          { id: msg.msgId, sender: msg.sender, text: msg.text },
        ]),
    });

    (async () => {
      await client.init();
      await client.connect();
      if (!cancelled) setConnected(true);
    })().catch((err) => console.error("SiteChat init failed", err));

    return () => {
      cancelled = true;
      client.disconnect();
    };
  }, [businessId, apiUrl]);

  const sendDraft = () => {
    const text = draft.trim();
    if (!text || !clientRef.current) return;
    const id = clientRef.current.send(text);
    setMessages((prev) => [...prev, { id, sender: "visitor", text }]);
    setDraft("");
  };

  return (
    <div
      style={{
        width: 320,
        border: "1px solid #e4e4e7",
        borderRadius: 12,
        display: "flex",
        flexDirection: "column",
        fontFamily: "system-ui, sans-serif",
        overflow: "hidden",
      }}
    >
      <div style={{ padding: "10px 12px", background: "#18181b", color: "#fff" }}>
        Chat {connected ? "" : "(connecting…)"}
      </div>
      <div style={{ flex: 1, minHeight: 200, padding: 12, overflowY: "auto" }}>
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              textAlign: m.sender === "visitor" ? "right" : "left",
              margin: "4px 0",
            }}
          >
            <span
              style={{
                display: "inline-block",
                padding: "6px 10px",
                borderRadius: 10,
                background: m.sender === "visitor" ? "#2563eb" : "#f4f4f5",
                color: m.sender === "visitor" ? "#fff" : "#18181b",
                maxWidth: "80%",
              }}
            >
              {m.text}
            </span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", borderTop: "1px solid #e4e4e7" }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendDraft()}
          placeholder="Type a message…"
          style={{ flex: 1, border: "none", padding: 10, outline: "none" }}
        />
        <button
          onClick={sendDraft}
          disabled={!connected}
          style={{ border: "none", background: "#2563eb", color: "#fff", padding: "0 16px" }}
        >
          Send
        </button>
      </div>
    </div>
  );
}
