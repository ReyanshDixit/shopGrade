import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { formatDateTime } from "@/lib/utils";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  sent: boolean;
  id?: string;
  skipped?: boolean;
}

export async function sendEmail(message: EmailMessage): Promise<SendEmailResult> {
  const env = getEnv();
  if (!env.RESEND_API_KEY) {
    logger.warn({ to: message.to, subject: message.subject }, "RESEND_API_KEY not set; email skipped");
    return { sent: false, skipped: true };
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Resend API error ${response.status}: ${body.slice(0, 300)}`);
  }
  const data = (await response.json()) as { id?: string };
  return { sent: true, id: data.id };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface OrderEmailData {
  orderNumber: string;
  customerName: string;
  email: string;
  totalMinor: number;
  currency: string;
  itemCount: number;
  createdAt: Date | string;
  reason?: string;
}

function formatAmount(minor: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 100);
}

export function renderOrderEmail(
  template: "order.paid" | "order.cancelled" | "order.refunded",
  data: OrderEmailData,
): EmailMessage {
  const amount = formatAmount(data.totalMinor, data.currency);
  const name = escapeHtml(data.customerName || "there");
  const orderNumber = escapeHtml(data.orderNumber);
  const safeReason = escapeHtml(data.reason ?? "");
  const when = escapeHtml(formatDateTime(data.createdAt));

  if (template === "order.paid") {
    return {
      to: data.email,
      subject: `Order ${data.orderNumber} confirmed`,
      text: `Hi ${data.customerName || "there"},\n\nWe received your payment of ${amount} for order ${data.orderNumber} (${data.itemCount} item(s)) placed on ${formatDateTime(data.createdAt)}. We will email you again when it ships.\n\n- shopGrade`,
      html: `<div style="font-family:Arial,sans-serif;color:#14201a;line-height:1.5"><h2>Order confirmed</h2><p>Hi ${name},</p><p>We received your payment of <strong>${escapeHtml(amount)}</strong> for order <strong>${orderNumber}</strong> (${data.itemCount} item(s)) placed on ${when}.</p><p>We will email you again when it ships.</p><p>- shopGrade</p></div>`,
    };
  }
  if (template === "order.cancelled") {
    return {
      to: data.email,
      subject: `Order ${data.orderNumber} cancelled`,
      text: `Hi ${data.customerName || "there"},\n\nOrder ${data.orderNumber} was cancelled${safeReason ? `: ${data.reason}` : ""}. Reserved stock has been released. If a payment was captured, it will be refunded automatically.\n\n- shopGrade`,
      html: `<div style="font-family:Arial,sans-serif;color:#14201a;line-height:1.5"><h2>Order cancelled</h2><p>Hi ${name},</p><p>Order <strong>${orderNumber}</strong> was cancelled${safeReason ? `: ${safeReason}` : ""}. Reserved stock has been released. If a payment was captured, it will be refunded automatically.</p><p>- shopGrade</p></div>`,
    };
  }
  return {
    to: data.email,
    subject: `Refund processed for order ${data.orderNumber}`,
    text: `Hi ${data.customerName || "there"},\n\nA full refund of ${amount} for order ${data.orderNumber} has been processed. It may take 5-10 business days to appear on your statement.\n\n- shopGrade`,
    html: `<div style="font-family:Arial,sans-serif;color:#14201a;line-height:1.5"><h2>Refund processed</h2><p>Hi ${name},</p><p>A full refund of <strong>${escapeHtml(amount)}</strong> for order <strong>${orderNumber}</strong> has been processed. It may take 5-10 business days to appear on your statement.</p><p>- shopGrade</p></div>`,
  };
}
