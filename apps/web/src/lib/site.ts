// Site-wide facts for the public pages (landing, privacy, terms). One place to change them.

export const SITE = {
  name: "Paperbid",
  tagline: "Paper trading for paid media",
  url: "https://paperbid.dev",
  repo: "https://github.com/fakepersonvm/paperbid",
  /** When the legal pages last changed (shown on them as "Last updated"). */
  legalUpdated: "December 2, 2026",
} as const;

export const CREATOR = {
  name: "Brayden Cruz",
  /** LinkedIn profile URL. Empty until the owner supplies it; the credit then renders as plain text. */
  linkedin: "https://linkedin.com/in/brayden-cruz",
  /** The "About the man behind it" ad shows role + bio only when the owner has approved them (approved 2026-12-02). */
  bioApproved: true,
  role: "Growth consultant and paid media buyer",
  bio: [
    "Ten years buying paid media, with more than $600M in ad spend managed across Meta, Google and beyond.",
    "Specializes in attribution, incrementality and media mix modeling: the part of the job where the dashboards disagree.",
    "Built Paperbid so new buyers can make the expensive mistakes on paper first.",
  ],
} as const;
