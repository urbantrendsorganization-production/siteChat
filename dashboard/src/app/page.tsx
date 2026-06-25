import Link from "next/link";

import { CodeBlock } from "@/components/code-block";
import { API_URL } from "@/lib/api";

// The snippets show the real relay origin this dashboard is configured against,
// so copied code matches the deployment (localhost in dev, the prod relay once
// NEXT_PUBLIC_API_URL is baked in).
const INSTALL = "npm install @urbantrends/sitechat";

const REACT_SNIPPET = `import { ChatWidget } from "@urbantrends/sitechat";

export default function SupportWidget() {
  return (
    <ChatWidget
      businessId="YOUR_BUSINESS_ID"
      apiUrl="${API_URL}"
    />
  );
}`;

const SCRIPT_SNIPPET = `<script
  src="https://cdn.jsdelivr.net/npm/@urbantrends/sitechat/dist/sitechat.js"
  data-business-id="YOUR_BUSINESS_ID"
  data-api-url="${API_URL}"
  defer
></script>`;

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-10 p-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold">SiteChat</h1>
        <p className="text-zinc-600">
          Drop-in, end-to-end encrypted chat for your website. Messages are
          encrypted in the visitor&apos;s browser and only decrypted by your
          staff — the server, including UrbanTrends, only ever relays ciphertext.
        </p>
        <div className="flex gap-3">
          <Link
            href="/signup"
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
          >
            Create a business
          </Link>
          <Link
            href="/login"
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm"
          >
            Log in with admin code
          </Link>
        </div>
      </header>

      <section className="flex flex-col gap-8">
        <h2 className="text-xl font-semibold">Get started in four steps</h2>

        <Step n={1} title="Create a business and save your credentials">
          <p className="text-sm text-zinc-600">
            <Link href="/signup" className="text-blue-600 underline">
              Create a business
            </Link>
            . Everything is generated in your browser. You&apos;ll get three
            things, shown once:
          </p>
          <ul className="ml-5 list-disc text-sm text-zinc-600">
            <li>
              a public <strong>Business ID</strong> — this is what the widget
              uses;
            </li>
            <li>
              a secret <strong>admin code</strong> — for logging into this
              dashboard;
            </li>
            <li>
              a <strong>recovery passphrase</strong> — your only backup if the
              admin code is lost.
            </li>
          </ul>
        </Step>

        <Step n={2} title="Install the SDK">
          <p className="text-sm text-zinc-600">In your site&apos;s project:</p>
          <CodeBlock code={INSTALL} />
        </Step>

        <Step n={3} title="Add the widget with your Business ID">
          <p className="text-sm text-zinc-600">
            Place it anywhere in your app and replace{" "}
            <code className="rounded bg-zinc-100 px-1">YOUR_BUSINESS_ID</code>{" "}
            with the public Business ID from step 1:
          </p>
          <CodeBlock code={REACT_SNIPPET} />
          <details className="text-sm text-zinc-600">
            <summary className="cursor-pointer select-none text-zinc-700">
              No build step? Use a single &lt;script&gt; tag instead
            </summary>
            <p className="mt-2">
              The standalone bundle ships its own React and auto-mounts a
              floating launcher from the tag&apos;s attributes:
            </p>
            <div className="mt-2">
              <CodeBlock code={SCRIPT_SNIPPET} />
            </div>
          </details>
        </Step>

        <Step n={4} title="Respond to messages">
          <p className="text-sm text-zinc-600">
            Open the{" "}
            <Link href="/login" className="text-blue-600 underline">
              dashboard
            </Link>
            , paste your admin code, and your inbox decrypts conversations
            locally. Reply, and the visitor&apos;s browser decrypts your message.
          </p>
        </Step>
      </section>

      <aside className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Business ID vs. admin code.</strong> Your Business ID is public —
        it&apos;s safe to ship in your site&apos;s code. Your{" "}
        <strong>admin code is a secret</strong> that unlocks your team&apos;s
        private key: only ever paste it into this dashboard, never into your
        website or the widget.
      </aside>
    </main>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-4">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-medium text-white">
        {n}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-medium">{title}</h3>
        {children}
      </div>
    </div>
  );
}
