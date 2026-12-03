// Meta Ads (simulated) look: color tokens for the Ads Manager surfaces. OWNER: meta ui-manage.
// Neutral, Ads Manager-like palette (white tables on a light gray canvas, blue actions, green
// Create/Publish). No Meta logos or brand marks; the action blue (#1f5fcf) is deliberately not Meta's
// brand blue. --m-blue-fixed is the light value in both themes, for ad previews drawn on a white feed. Follows the shell's light/dark choice:
// prefers-color-scheme unless <html class="light|dark"> overrides it.
// Use in Tailwind as bg-(--m-card), text-(--m-ink), border-(--m-rule), ...

const LIGHT = `
  --m-bg:#f0f2f5; --m-card:#ffffff; --m-card-2:#f7f8fa; --m-rail:#ffffff;
  --m-ink:#1c2b33; --m-ink-2:#465a69; --m-ink-3:#67788a; --m-rule:#dadde1; --m-rule-2:#ebedf0;
  --m-hover:#f2f4f6; --m-sel:#e9effb; --m-sel-ink:#1a50b0;
  --m-blue:#1f5fcf; --m-blue-hover:#1a50b0; --m-blue-soft:#e9effb; --m-on-blue:#ffffff;
  --m-blue-fixed:#1f5fcf; --m-blue-fixed-soft:#e9effb;
  --m-green:#2e7d32; --m-green-hover:#256a2a; --m-green-soft:#e6f4e7; --m-on-green:#ffffff;
  --m-red:#c4321f; --m-red-soft:#fde8e5; --m-yellow:#a86b00; --m-yellow-soft:#fff4d6;
  --m-gray-dot:#8a96a3; --m-shadow:0 2px 12px rgb(0 0 0 / .12), 0 0 0 1px rgb(0 0 0 / .04);
  color-scheme: light;`;

const DARK = `
  --m-bg:#18191a; --m-card:#242526; --m-card-2:#2b2c2e; --m-rail:#242526;
  --m-ink:#e4e6eb; --m-ink-2:#b8bcc2; --m-ink-3:#959aa1; --m-rule:#3a3b3c; --m-rule-2:#323334;
  --m-hover:#303133; --m-sel:#1f2f4c; --m-sel-ink:#9dbdf7;
  --m-blue:#6699f2; --m-blue-hover:#82acf5; --m-blue-soft:#1f2f4c; --m-on-blue:#0b1220;
  --m-blue-fixed:#1f5fcf; --m-blue-fixed-soft:#e9effb;
  --m-green:#4caf50; --m-green-hover:#62bd66; --m-green-soft:#1f3322; --m-on-green:#0b160c;
  --m-red:#ff6b57; --m-red-soft:#3d1f1b; --m-yellow:#f0b43c; --m-yellow-soft:#3a2f17;
  --m-gray-dot:#8a96a3; --m-shadow:0 2px 16px rgb(0 0 0 / .5), 0 0 0 1px rgb(255 255 255 / .06);
  color-scheme: dark;`;

const CSS = `
.meta-ui{${LIGHT}}
@media (prefers-color-scheme: dark){ :root:not(.light) .meta-ui{${DARK}} }
:root.dark .meta-ui{${DARK}}
.meta-ui{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:13px;}
.meta-ui .m-focus:focus-visible{outline:2px solid var(--m-blue);outline-offset:1px;}
.meta-ui .m-scroll::-webkit-scrollbar{height:10px;width:10px}
.meta-ui .m-scroll::-webkit-scrollbar-thumb{background:var(--m-rule);border-radius:6px}
@keyframes m-shimmer{0%{background-position:-200px 0}100%{background-position:200px 0}}
.meta-ui .m-skeleton{background:linear-gradient(90deg,var(--m-rule-2) 0,var(--m-hover) 50%,var(--m-rule-2) 100%);background-size:400px 100%;animation:m-shimmer 1.2s linear infinite;border-radius:4px}
`;

export function MetaThemeStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />;
}
