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
    subject: `Confirm your email, ${to.firstName} (User ID ${account.userId})`,
    html: layout(publicUrl, {
      preheader: "One tap to confirm. Your referral code is inside.",
      paragraphs: [
        `Hi ${name},`,
        "Thanks for joining the CreditPay waitlist. Tap below to confirm this is your email. If a friend invited you, confirming is what makes your sign-up count for them.",
        `User ID: <strong>${escape(account.userId)}</strong><br>Referral code: <strong>${escape(account.referralCode)}</strong>`,
        `Invite friends with your link, <a href="${escape(to.referralLink)}">${escape(to.referralLink)}</a>, or your code. Each friend who joins with your code and confirms their email moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first.`,
      ],
      button: { label: "Confirm my email", url: link },
      after: ["Open the button on the phone you joined with. It works for 7 days. If you didn't sign up, you can ignore this email."],
      footer: FOOTER,
    }),
    text: textBody([
      `Hi ${to.firstName},`,
      "Thanks for joining the CreditPay waitlist. Open this link on the phone you joined with to confirm your email:",
      link,
      `User ID: ${account.userId}
Referral code: ${account.referralCode}
Referral link: ${to.referralLink}`,
      `Each friend who joins with your code and confirms their email moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first.`,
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

export function campaignEmail(
  publicUrl: string,
  template: CampaignTemplate,
  launchAt: Date,
  to: Recipient,
  link: string,
  unsubscribeUrl: string,
): EmailMessage {
  const date = formatLaunchDate(launchAt);
  const name = escape(to.firstName);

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

  if (!to.emailVerified) {
    return {
      to: to.email,
      subject: "48 hours to CreditPay launch: confirm your email",
      unsubscribeUrl,
      html: layout(publicUrl, {
        preheader: `Confirm your email before ${date}.`,
        paragraphs: [
          `Hi ${name},`,
          `CreditPay launches on <strong>${date}</strong>. Confirm your email now so your spot is ready, and so you count for the friend who invited you. It takes one tap.`,
        ],
        button: { label: "Confirm my email", url: link },
        after: ["Open the button on the phone you joined with. It works for 7 days."],
        footer: FOOTER,
        unsubscribeUrl,
      }),
      text: textBody([
        `Hi ${to.firstName},`,
        `CreditPay launches on ${date}. Confirm your email now, on the phone you joined with:`,
        link,
        `Unsubscribe: ${unsubscribeUrl}`,
      ]),
    };
  }

  return {
    to: to.email,
    subject: "48 hours to CreditPay launch",
    unsubscribeUrl,
    html: layout(publicUrl, {
      preheader: `We launch on ${date}. You're confirmed.`,
      paragraphs: [
        `Hi ${name},`,
        `CreditPay launches on <strong>${date}</strong>. Your email is confirmed, so your spot is ready.`,
        `Each friend who joins with your code and confirms their email moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first. Share your link: <a href="${to.referralLink}" style="color:${BRAND}">${escape(to.referralLink)}</a>`,
      ],
      button: { label: "See the leaderboard", url: link },
      after: ["Open the button on the phone you joined with. It works for 7 days."],
      footer: FOOTER,
      unsubscribeUrl,
    }),
    text: textBody([
      `Hi ${to.firstName},`,
      `CreditPay launches on ${date}. Your email is confirmed, so your spot is ready.`,
      `Each friend who joins with your code and confirms their email moves you ${PLACES_PER_INVITE} places up the line. We open CreditPay to the front of the line first. Share your link: ${to.referralLink}`,
      `See the leaderboard, on the phone you joined with: ${link}`,
      `Unsubscribe: ${unsubscribeUrl}`,
    ]),
  };
}

export function campaignPush(template: CampaignTemplate, launchAt: Date, to: Omit<Recipient, "email">): PushNotice {
  if (template === "launch_day") {
    return { title: "CreditPay is live", body: "Thanks for waiting. Tap to get started.", url: "/app", tag: "launch" };
  }
  const date = formatLaunchDate(launchAt);
  if (!to.emailVerified) {
    return {
      title: "CreditPay launches in 48 hours",
      body: `Confirm your email before ${date} so your spot is ready.`,
      url: "/app",
      tag: "verify-reminder",
    };
  }
  return {
    title: "CreditPay launches in 48 hours",
    body: `We launch on ${date}. Each friend who confirms before then moves you ${PLACES_PER_INVITE} places up the line.`,
    url: "/app",
    tag: "verify-reminder",
  };
}
