import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/marketing/legal-page";
import { SITE } from "@/lib/site";
import { share } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Terms of service",
  ...share({
    title: "Terms of service | Paperbid",
    description: "The terms for using Paperbid: an independent educational simulator, not affiliated with Meta or Google, that never spends real money or touches a real ad account.",
    path: "/terms",
  }),
};

export default function Terms() {
  return (
    <LegalPage
      title="Terms of service"
      intro={
        <p>
          These terms apply to the Paperbid website and to the Paperbid software. By using either, you agree to them. If you don&rsquo;t agree, please don&rsquo;t use Paperbid.
        </p>
      }
      sections={[
        {
          id: "what",
          title: "What Paperbid is",
          body: (
            <p>
              Paperbid is a free, open-source educational simulator for practicing paid media. It simulates how advertising platforms behave so you can learn without spending
              money. It is provided for education and practice only.
            </p>
          ),
        },
        {
          id: "disclaimers",
          title: "Disclaimers",
          body: (
            <>
              <p>
                <strong className="text-[var(--ad-ink)]">Paper money only.</strong> All money in Paperbid is simulated. Paperbid never charges you, never spends real money,
                never places real ads and never connects to a real ad account. Balances, budgets and spend in Paperbid have no value and can&rsquo;t be withdrawn or exchanged.
              </p>
              <p>
                <strong className="text-[var(--ad-ink)]">Not affiliated with any ad platform.</strong> Paperbid is independent. It is not affiliated with, endorsed by or
                sponsored by Meta Platforms, Inc., Google LLC or any other company. Meta, Facebook, Instagram, Google, Google Ads, YouTube and other names are trademarks of their
                owners, used only to describe what is being simulated.
              </p>
              <p>
                <strong className="text-[var(--ad-ink)]">Not a replica.</strong> Paperbid is not a copy of any ad platform and is not intended to be one. It follows their
                general workflows and terminology for teaching, in its own design, and it simplifies or approximates many things. The real platforms change often and may work
                differently.
              </p>
              <p>
                <strong className="text-[var(--ad-ink)]">Not advice or a prediction.</strong> Simulated results are not predictions of real campaign performance, and nothing
                in Paperbid is financial, legal or marketing advice. Make real advertising decisions with your own judgment and the platforms&rsquo; own tools and policies.
              </p>
              <p>
                <strong className="text-[var(--ad-ink)]">Fictional brands.</strong> The brands, businesses, people and competitors in Paperbid are fictional. Any resemblance
                to real ones is unintended.
              </p>
            </>
          ),
        },
        {
          id: "use",
          title: "Using the website",
          body: (
            <>
              <p>You may use the website for any lawful purpose. Please don&rsquo;t:</p>
              <ul>
                <li>try to disrupt, overload or break into the website or the servers behind it;</li>
                <li>use the website&rsquo;s DataForSEO relay for anything other than using Paperbid, or with someone else&rsquo;s login without permission;</li>
                <li>put other people&rsquo;s personal information, or anything unlawful, into a workspace you share.</li>
              </ul>
              <p>We may limit or block access to protect the website. The website may change or go offline at any time.</p>
            </>
          ),
        },
        {
          id: "content",
          title: "Your workspaces",
          body: (
            <p>
              Your workspaces belong to you and stay on your device. You&rsquo;re responsible for what you put in them and for keeping your own backups (Settings, Export
              workspace). If you add your own business or a third-party service login, you&rsquo;re responsible for your use of that service, including any charges.
            </p>
          ),
        },
        {
          id: "license",
          title: "Open-source license",
          body: (
            <p>
              The Paperbid software is copyright Brayden Cruz and licensed under the{" "}
              <a href={`${SITE.repo}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className="ad-link ad-focus">
                GNU Affero General Public License, version 3
              </a>
              . That license governs your use, copying and modification of the code, including at work. If you run a modified version for others over a network, it requires you
              to offer them your modified source. The license does not grant rights to the Paperbid name or logo (see{" "}
              <a href={`${SITE.repo}/blob/main/TRADEMARKS.md`} target="_blank" rel="noreferrer" className="ad-link ad-focus">
                Trademarks
              </a>
              ). The npm package includes the notices for the third-party software and fonts it bundles.
            </p>
          ),
        },
        {
          id: "warranty",
          title: "No warranty",
          body: (
            <p className="uppercase tracking-[0.01em] text-[0.95rem]">
              Paperbid is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind, express or implied, including merchantability, fitness for a
              particular purpose, accuracy and non-infringement.
            </p>
          ),
        },
        {
          id: "liability",
          title: "Limitation of liability",
          body: (
            <p className="uppercase tracking-[0.01em] text-[0.95rem]">
              To the fullest extent the law allows, the authors and contributors of Paperbid are not liable for any indirect, incidental, special, consequential or punitive
              damages, or for any loss of data, profits or revenue, arising from your use of Paperbid or from decisions you make based on it.
            </p>
          ),
        },
        {
          id: "changes",
          title: "Changes and contact",
          body: (
            <p>
              We may update these terms. The new version will be posted here with a new date, and continuing to use Paperbid means you accept it. See also the{" "}
              <Link href="/privacy" className="ad-link ad-focus">
                privacy policy
              </Link>
              . Questions: open an issue in the{" "}
              <a href={SITE.repo} target="_blank" rel="noreferrer" className="ad-link ad-focus">
                source repository
              </a>
              .
            </p>
          ),
        },
      ]}
    />
  );
}
