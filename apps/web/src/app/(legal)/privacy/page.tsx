import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal-page";
import { SITE } from "@/lib/site";
import { share } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy policy",
  ...share({
    title: "Privacy policy | Paperbid",
    description: "Paperbid keeps your simulations in your own browser. What it stores, where, and what it never collects: no sign-up, no analytics, no tracking.",
    path: "/privacy",
  }),
};

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={
        <p>
          The short version: Paperbid has no accounts, no analytics and no ads. Your workspaces stay in your browser, or on your own computer if you run it locally. We
          don&rsquo;t collect your data, so there is nothing for us to sell or share.
        </p>
      }
      sections={[
        {
          id: "browser",
          title: "On this website",
          body: (
            <>
              <p>The simulator runs entirely in your browser. It saves these things in your browser&rsquo;s own storage (IndexedDB and localStorage), on your device only:</p>
              <ul>
                <li>your workspaces: brands, ad accounts, campaigns and simulated results;</li>
                <li>your settings, such as the light or dark theme and dismissed tips;</li>
                <li>scenario progress and results;</li>
                <li>a DataForSEO login, if you choose to add one (see below).</li>
              </ul>
              <p>None of this is sent to us. Clearing your browser&rsquo;s site data for this website deletes it. Exported workspace files go wherever you save them.</p>
              <p>We don&rsquo;t use cookies on this website, and we don&rsquo;t load analytics, advertising or tracking scripts, or fonts and scripts from other companies.</p>
            </>
          ),
        },
        {
          id: "hosting",
          title: "Hosting and server logs",
          body: (
            <p>
              The website is hosted by Vercel. Like any web host, Vercel receives standard request information when your browser loads a page, such as your IP address, browser
              type and the page requested, and may keep it briefly in server logs for security and reliability. We don&rsquo;t combine it with anything else or use it to identify
              you. Vercel&rsquo;s own privacy policy covers its processing.
            </p>
          ),
        },
        {
          id: "dataforseo",
          title: "Your DataForSEO account (optional)",
          body: (
            <>
              <p>
                &ldquo;Bring your own business&rdquo; can pull real keyword data from DataForSEO, a paid third-party service, using your own DataForSEO login. If you use it:
              </p>
              <ul>
                <li>your login is stored only in your browser&rsquo;s localStorage, never in a workspace or an export;</li>
                <li>your browser sends your keywords and login straight to DataForSEO;</li>
                <li>
                  if a direct request is blocked, it goes through a small relay on this website that forwards it to DataForSEO and returns the answer. The relay doesn&rsquo;t store,
                  cache or log your login or your keywords;
                </li>
                <li>DataForSEO&rsquo;s own terms and privacy policy apply to what you send them, and any charges are between you and DataForSEO.</li>
              </ul>
            </>
          ),
        },
        {
          id: "local",
          title: "Running Paperbid on your computer",
          body: (
            <p>
              The npm package (the local web app, command line and MCP server) keeps your workspaces in a folder on your computer (~/.paperbid by default). It doesn&rsquo;t send
              your data to us or to anyone else. If you connect an AI assistant over MCP, that assistant&rsquo;s provider receives whatever the assistant reads from your workspace,
              under its own terms.
            </p>
          ),
        },
        {
          id: "children",
          title: "Children",
          body: <p>Paperbid is meant for adults learning a professional skill and is not directed at children under 13.</p>,
        },
        {
          id: "changes",
          title: "Changes and contact",
          body: (
            <p>
              If this policy changes, the new version will be posted here with a new date, and the history is public in the{" "}
              <a href={SITE.repo} target="_blank" rel="noreferrer" className="ad-link ad-focus">
                source repository
              </a>
              . Questions or concerns: open an issue there.
            </p>
          ),
        },
      ]}
    />
  );
}
