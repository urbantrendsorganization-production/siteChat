"use client";

/**
 * Staff inbox. Conversations are listed from the API; message content is
 * decrypted in-browser with the unwrapped team keypair.
 *
 * Sealed-box consequence (per Crypto Spec): visitor->staff messages are sealed
 * to the team key and decrypt here; staff->visitor replies are sealed to the
 * visitor's key, so staff cannot re-read its own historical replies. Replies
 * sent in the current session are shown optimistically; historical staff
 * messages render as a locked placeholder.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  api,
  type ConversationDto,
  type MessageDto,
  staffSocketUrl,
} from "@/lib/api";
import { openSealed, sealTo } from "@/lib/crypto";
import { useSession } from "@/lib/session";

type Bubble = {
  id: string;
  sender: "visitor" | "staff";
  text: string | null; // null => staff reply we can't decrypt (sealed to visitor)
};

const STAFF_LOCKED = null;

export default function InboxPage() {
  const router = useRouter();
  const { session } = useSession();
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [active, setActive] = useState<ConversationDto | null>(null);

  useEffect(() => {
    if (!session) {
      router.replace("/login");
    }
  }, [session, router]);

  useEffect(() => {
    if (!session) return;
    api
      .listConversations(session.token)
      .then(setConversations)
      .catch((err) => console.error("Failed to list conversations", err));
  }, [session]);

  if (!session) return null;

  return (
    <main className="flex h-screen">
      <aside className="w-72 overflow-y-auto border-r border-zinc-200">
        <h1 className="p-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Conversations
        </h1>
        {conversations.length === 0 && (
          <p className="px-4 text-sm text-zinc-400">No conversations yet.</p>
        )}
        {conversations.map((c) => (
          <button
            key={c.id}
            onClick={() => setActive(c)}
            className={`block w-full border-b border-zinc-100 px-4 py-3 text-left text-sm ${
              active?.id === c.id ? "bg-zinc-100" : ""
            }`}
          >
            <div className="font-medium">Visitor {c.visitor_id.slice(0, 8)}</div>
            <div className="text-xs text-zinc-400">
              {new Date(c.updated_at).toLocaleString()}
            </div>
          </button>
        ))}
      </aside>

      <section className="flex-1">
        {active ? (
          <Thread key={active.id} conversation={active} />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-zinc-400">
            Select a conversation
          </div>
        )}
      </section>
    </main>
  );
}

function Thread({ conversation }: { conversation: ConversationDto }) {
  const { session } = useSession();
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState("");
  const socketRef = useRef<WebSocket | null>(null);

  const appendBubble = useCallback((bubble: Bubble) => {
    setBubbles((prev) =>
      prev.some((b) => b.id === bubble.id) ? prev : [...prev, bubble],
    );
  }, []);

  // Load + decrypt history.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    (async () => {
      const { results } = await api.getMessages(conversation.id, session.token);
      const decrypted = await Promise.all(
        results.map((m) => toBubble(m, session.teamKeyPair)),
      );
      if (!cancelled) setBubbles(decrypted);
    })().catch((err) => console.error("Failed to load history", err));
    return () => {
      cancelled = true;
    };
  }, [conversation.id, session]);

  // Live relay connection.
  useEffect(() => {
    if (!session) return;
    const socket = new WebSocket(staffSocketUrl(conversation.id, session.token));
    socketRef.current = socket;
    socket.onmessage = async (event) => {
      const frame = JSON.parse(event.data);
      if (frame.type !== "message") return;
      appendBubble(await toBubble(frame, session.teamKeyPair));
    };
    return () => socket.close();
  }, [conversation.id, session, appendBubble]);

  if (!session) return null;

  async function sendReply() {
    const text = draft.trim();
    const socket = socketRef.current;
    if (!text || !socket || socket.readyState !== WebSocket.OPEN) return;
    const msgId = crypto.randomUUID();
    const ciphertext = await sealTo(text, conversation.visitor_public_key);
    socket.send(
      JSON.stringify({
        type: "message",
        conversation_id: conversation.id,
        msg_id: msgId,
        ciphertext,
        ts: new Date().toISOString(),
      }),
    );
    // Optimistic echo — the stored ciphertext is sealed to the visitor, so this
    // is the only place staff sees its own reply in plaintext.
    appendBubble({ id: msgId, sender: "staff", text });
    setDraft("");
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {bubbles.map((b) => (
          <div
            key={b.id}
            className={b.sender === "staff" ? "text-right" : "text-left"}
          >
            <span
              className={`inline-block max-w-[70%] rounded-lg px-3 py-2 text-sm ${
                b.sender === "staff"
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-900"
              }`}
            >
              {b.text ?? (
                <em className="opacity-70">🔒 sent reply (visitor-only)</em>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="flex border-t border-zinc-200">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendReply()}
          placeholder="Type a reply…"
          className="flex-1 p-3 text-sm outline-none"
        />
        <button
          onClick={sendReply}
          className="bg-blue-600 px-5 text-sm text-white"
        >
          Send
        </button>
      </div>
    </div>
  );
}

async function toBubble(
  m: MessageDto,
  teamKeyPair: { publicKey: string; secretKey: string },
): Promise<Bubble> {
  const id = m.msg_id;
  if (m.sender === "visitor") {
    try {
      return { id, sender: "visitor", text: await openSealed(m.ciphertext, teamKeyPair) };
    } catch {
      return { id, sender: "visitor", text: "⚠️ could not decrypt" };
    }
  }
  // Staff messages from history are sealed to the visitor — not decryptable here.
  return { id, sender: "staff", text: STAFF_LOCKED };
}
