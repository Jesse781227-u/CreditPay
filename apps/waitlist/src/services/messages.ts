import { PLACES_PER_INVITE, type CampaignTemplate } from "@creditpay/shared";
import type { EmailMessage } from "../integrations/email/provider";
import type { PushNotice } from "../integrations/push/sender";

/**
 * Every word the waitlist sends lives here, so copy changes never touch sending logic.
 * Emails are table-free, inline-styled HTML that reads well in Gmail on a small phone.
 */

export interface Recipient {
  firstName: string;
  email: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  referralLink: string;
}

const BRAND = "#ee8e06";

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function formatLaunchDate(date: Date): string {
  return new Intl.DateTimeFormat("en-NG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Lagos",
  }).format(date);
}

function layout(publicUrl: string, options: {
  preheader: string;
  paragraphs: string[];
  button: { label: string; url: string };
  after?: string[];
  footer: string;
  unsubscribeUrl?: string;
}): string {
  const p = (text: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:#1a1a1a">${text}</p>`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f6f6f6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${escape(options.preheader)}</span>
<div style="max-width:480px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border-radius:16px;padding:28px 24px">
<img src="${publicUrl}/wordmark.png" width="140" height="28" alt="CreditPay" style="display:block;margin:0 0 24px;border:0">
${options.paragraphs.map(p).join("\n")}
<a href="${options.button.url}" style="display:block;margin:8px 0 20px;padding:15px 20px;border-radius:27px;background:${BRAND};color:#fff;text-align:center;font-size:16px;font-weight:600;text-decoration:none">${escape(options.button.label)}</a>
${(options.after ?? []).map(p).join("\n")}
</div>
<p style="margin:16px 8px 0;font-size:12px;line-height:18px;color:#888;text-align:center">${options.footer}${
    options.unsubscribeUrl
      ? ` <a href="${options.unsubscribeUrl}" style="color:#888">Unsubscribe</a>`
      : ""
  }</p>
</div></body></html>`;
}

function textBody(lines: string[]): string {
  return lines.filter(Boolean).join("\n\n");
}

const FOOTER = "You're getting this because you joined the CreditPay waitlist.";

export function welcomeEmail(
  publicUrl: string,
  to: Recipient,
  link: string,
  account: { userId: string; referralCode: string },
): EmailMessage {
  const name = escape(to.firstName);
  return {
    to: to.email,
    subject: `You're on the CreditPay waitlist, ${to.firstName} (User ID ${account.userId})`,
    html: layout(publicUrl, {
      preheader: "Your User ID and referral code are inside.",
      paragraphs: [
        `Hi ${name},`,
        "Thanks for joining the CreditPay waitlist. Keep this email: it has your account details.",
        `User ID: <strong>${escape(account.userId)}</strong><br>Referral code: <strong>${escape(account.referralCode)}</strong>`,
        `Invite friends with your link, <a href="${escape(to.referralLink)}">${escape(to.referralLink)}</a>, or your code. Each friend who joins with your code moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first.`,
      ],
      button: { label: "Open my page", url: link },
      after: ["Open the button on the phone you joined with. It works for 7 days. If you didn't sign up, you can ignore this email."],
      footer: FOOTER,
    }),
    text: textBody([
      `Hi ${to.firstName},`,
      "Thanks for joining the CreditPay waitlist. Keep this email: it has your account details.",
      `User ID: ${account.userId}
Referral code: ${account.referralCode}
Referral link: ${to.referralLink}`,
      `Each friend who joins with your code moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first.`,
      `Open your page, on the phone you joined with: ${link}`,
      "The link works for 7 days. If you didn't sign up, you can ignore this email.",
    ]),
  };
}

export function signInEmail(publicUrl: string, to: Recipient, link: string): EmailMessage {
  return {
    to: to.email,
    subject: "Your CreditPay sign-in link",
    html: layout(publicUrl, {
      preheader: "Open your waitlist page on this device.",
      paragraphs: [`Hi ${escape(to.firstName)},`, "Tap below to open your CreditPay waitlist page."],
      button: { label: "Open my page", url: link },
      after: ["This link works for 7 days. If you didn't ask for it, you can ignore this email."],
      footer: FOOTER,
    }),
    text: textBody([
      `Hi ${to.firstName},`,
      "Open your CreditPay waitlist page with this link:",
      link,
      "The link works for 7 days. If you didn't ask for it, you can ignore this email.",
    ]),
  };
}

/** A custom message's own words. */
export interface CustomContent {
  title: string | null;
  body: string | null;
}

export function campaignEmail(
  publicUrl: string,
  template: CampaignTemplate,
  launchAt: Date,
  to: Recipient,
  link: string,
  unsubscribeUrl: string,
  custom?: CustomContent,
): EmailMessage {
  const date = formatLaunchDate(launchAt);
  const name = escape(to.firstName);

  if (template === "custom") {
    const title = custom?.title ?? "";
    const body = custom?.body ?? "";
    return {
      to: to.email,
      subject: title,
      unsubscribeUrl,
      html: layout(publicUrl, {
        preheader: body.slice(0, 90),
        paragraphs: [`Hi ${name},`, ...body.split(/\n{2,}/).map((part) => escape(part).replace(/\n/g, "<br>"))],
        button: { label: "Open CreditPay", url: link },
        after: [],
        footer: FOOTER,
        unsubscribeUrl,
      }),
      text: textBody([`Hi ${to.firstName},`, body, link, `Unsubscribe: ${unsubscribeUrl}`]),
    };
  }

  if (template === "launch_day") {
    return {
      to: to.email,
      subject: "CreditPay is live",
      unsubscribeUrl,
      html: layout(publicUrl, {
        preheader: "Thanks for waiting. Here's what's next.",
        paragraphs: [`Hi ${name},`, "CreditPay is live today. Thank you for being on the list early."],
        button: { label: "Open CreditPay", url: link },
        after: [`Know someone who'd use it? Share your link: <a href="${to.referralLink}" style="color:${BRAND}">${escape(to.referralLink)}</a>`],
        footer: FOOTER,
        unsubscribeUrl,
      }),
      text: textBody([
        `Hi ${to.firstName},`,
        "CreditPay is live today. Thank you for being on the list early.",
        link,
        `Share your link: ${to.referralLink}`,
        `Unsubscribe: ${unsubscribeUrl}`,
      ]),
    };
  }

  return {
    to: to.email,
    subject: "48 hours to CreditPay launch",
    unsubscribeUrl,
    html: layout(publicUrl, {
      preheader: `We launch on ${date}. Your spot is saved.`,
      paragraphs: [
        `Hi ${name},`,
        `CreditPay launches on <strong>${date}</strong>. Your spot is saved.`,
        `Each friend who joins with your code before then moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first. Share your link: <a href="${to.referralLink}" style="color:${BRAND}">${escape(to.referralLink)}</a>`,
      ],
      button: { label: "See the leaderboard", url: link },
      after: ["Open the button on the phone you joined with. It works for 7 days."],
      footer: FOOTER,
      unsubscribeUrl,
    }),
    text: textBody([
      `Hi ${to.firstName},`,
      `CreditPay launches on ${date}. Your spot is saved.`,
      `Each friend who joins with your code before then moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first. Share your link: ${to.referralLink}`,
      `See the leaderboard, on the phone you joined with: ${link}`,
      `Unsubscribe: ${unsubscribeUrl}`,
    ]),
  };
}

export function campaignPush(template: CampaignTemplate, launchAt: Date, _to: Omit<Recipient, "email">, custom?: CustomContent): PushNotice {
  if (template === "custom") {
    // Opens the in-app list, where the same message waits for anyone who missed the push.
    return { title: custom?.title ?? "", body: custom?.body ?? "", url: "/app?inbox=1", tag: "announcement" };
  }
  if (template === "launch_day") {
    return { title: "CreditPay is live", body: "Thanks for waiting. Tap to get started.", url: "/app", tag: "launch" };
  }
  const date = formatLaunchDate(launchAt);
  return {
    title: "CreditPay launches in 48 hours",
    body: `We launch on ${date}. Each friend who joins before then moves you ${PLACES_PER_INVITE} places up the line.`,
    url: "/app",
    tag: "verify-reminder",
  };
}
