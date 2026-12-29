// Mail that must NEVER become a ticket: bounces (Failure Notice, Undeliverable ...), delivery reports, auto-replies, no-reply senders.
const FROM_RE = /mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?@/i;
const SUBJECT_RE = /^\s*(failure notice|undeliverable|delivery status notification|mail delivery (failed|subsystem)|returned mail|delivery failure|message not delivered|automatic reply|auto-?reply|out of office)/i;

export function looksAutomatic({ from = '', subject = '', headers } = {}) {
  if (FROM_RE.test(from) || SUBJECT_RE.test(subject)) return true;
  if (!headers) return false;
  const h = k => headers.get(k);
  if (String(h('auto-submitted') || 'no').toLowerCase() !== 'no') return true;           // auto-generated / auto-replied
  if (/^(bulk|junk|auto_reply)$/i.test(String(h('precedence') || ''))) return true;
  if (h('x-failed-recipients')) return true;                                              // Gmail / Yahoo bounce marker
  const ct = h('content-type');
  if (/multipart\/report/i.test(String(ct?.value || ct || ''))) return true;               // delivery status report
  const rp = h('return-path');
  if (rp && !rp.value?.[0]?.address) return true;                                          // empty return path <> = bounce
  return false;
}