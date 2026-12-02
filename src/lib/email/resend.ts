import { Resend } from "resend";

let resendInstance: Resend | undefined;

function getResendClient() {
  if (resendInstance) return resendInstance;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error(
      "RESEND_API_KEY is not configured. Add it to .env.local and Vercel.",
    );
  }

  resendInstance = new Resend(apiKey);
  return resendInstance;
}

/**
 * The mailbox every chapter's email is sent from.
 *
 * One address, many senders. The DOMAIN has to be verified in Resend, which
 * is a DNS job somebody does once, so it cannot vary per chapter -- but the
 * name in front of it can, and that is the part a member reads in their
 * inbox. "BNI Saltline <noreply@...>" rather than "BNI Dabbers <noreply@...>"
 * on mail about Saltline's pipeline.
 *
 * A display name in the configured value is deliberately IGNORED. The
 * variable in production holds the whole string, name included, and that
 * name is one chapter's; honouring it would have kept every chapter's mail
 * signed by the first one, which is the thing being fixed. Only its address
 * is taken, so the deployment keeps sending from a mailbox Resend has
 * already verified and nothing breaks on the way past.
 *
 * Moving to bnivisitorworkshop.co.uk is therefore a DNS job and one environment value,
 * not a code change: verify the domain in Resend, then point
 * RESEND_FROM_ADDRESS at a mailbox on it.
 */
const DEFAULT_FROM_ADDRESS = "noreply@bnidabbers.co.uk";

/** "BNI Dabbers <noreply@x.co.uk>" -> "noreply@x.co.uk". */
function bareAddress(value: string): string {
  const angled = value.match(/<([^>]+)>/);
  return (angled ? angled[1] : value).trim();
}

export function getResendFromAddress(): string {
  const configured =
    process.env.RESEND_FROM_ADDRESS?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    DEFAULT_FROM_ADDRESS;
  return bareAddress(configured) || DEFAULT_FROM_ADDRESS;
}

/**
 * A chapter's name, safe to put in a From header.
 *
 * A comma, a quote or a newline in a display name is not a cosmetic problem:
 * it splits the header, and a header that splits is how a From becomes two
 * addresses. Chapter names are typed in by an admin now, so this cannot be
 * assumed well-formed.
 */
function headerName(name: string): string {
  return name
    .replace(/[\r\n]+/g, " ")
    .replace(/["<>,;:\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
}

/** Who the email is from, as a member's inbox will show it. */
export function chapterFromEmail(chapterName?: string | null): string {
  const address = getResendFromAddress();
  const name = headerName(chapterName ?? "");
  return name ? `${name} <${address}>` : address;
}

export function getResendReplyTo() {
  return process.env.RESEND_REPLY_TO ?? "ryan@smartastudio.com";
}

type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /**
   * The chapter this email is about, for the name on the From line. Left
   * out only where there is no chapter -- a cron failure notice to the
   * operator, say.
   */
  fromName?: string | null;
};

export async function sendEmail({
  to,
  subject,
  html,
  text,
  replyTo,
  fromName,
}: SendEmailInput) {
  const resend = getResendClient();

  const { data, error } = await resend.emails.send({
    from: chapterFromEmail(fromName),
    replyTo: replyTo ?? getResendReplyTo(),
    to,
    subject,
    html,
    text,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

export type BatchEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type BatchSendResult = {
  /** Index into the input array, so the caller knows who failed. */
  failures: { index: number; message: string }[];
  sent: number;
};

/**
 * Sends up to 100 personalised emails in one request.
 *
 * A loop of single sends would take the chapter-wide welcome past both
 * Resend's rate limit and the serverless function's timeout, and would leave
 * the send half-finished with no record of where it stopped.
 *
 * `batchValidation: "permissive"` is the important part: in the default
 * strict mode one bad address rejects the whole batch, so a single member
 * with a typo in their record would stop the other thirty-five getting
 * theirs. Permissive sends the rest and reports the failures by index.
 */
export async function sendEmailBatch(
  emails: BatchEmail[],
  /** The chapter every email in this batch is about. */
  fromName?: string | null,
): Promise<BatchSendResult> {
  if (emails.length === 0) return { failures: [], sent: 0 };
  if (emails.length > 100) {
    throw new Error("Resend takes at most 100 emails in one batch.");
  }

  const resend = getResendClient();
  const from = chapterFromEmail(fromName);
  const replyTo = getResendReplyTo();

  const { data, error } = await resend.batch.send(
    emails.map((email) => ({
      from,
      replyTo,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    })),
    { batchValidation: "permissive" },
  );

  if (error) {
    throw new Error(error.message);
  }

  const failures = (data?.errors ?? []).map((failure) => ({
    index: failure.index,
    message: failure.message,
  }));

  return { failures, sent: emails.length - failures.length };
}
