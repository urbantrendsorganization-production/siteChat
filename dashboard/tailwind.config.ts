import type { Config } from "tailwindcss";

// shadcn/ui-ready config. Components get added later via `npx shadcn@latest add`.
const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};

export default config;
