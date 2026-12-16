// /book used to 302 to the GHL calendar. The visitor then left
// forgedbyaris.com, so the Meta pixel could not see the page or a completed
// booking. This serves a full-viewport page on our domain, embeds the same
// widget, and keeps src/ref/utm on the iframe URL. GHL still stores the
// standard utm_* keys. meta-booking.js listens for the widget's
// msgsndr-booking-complete postMessage.

const WIDGET = 'https://api.leadconnectorhq.com/widget/booking/JlM6SoqbqCKmDois6PHx';
const MAX = 64;

function sanitize(value) {
  return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, MAX);
}

function bookLocation(search) {
  const raw = String(search || '');
  const query = raw.startsWith('?') ? raw.slice(1) : raw;
  const incoming = new URLSearchParams(query);
  const out = new URLSearchParams(incoming);
  const src = sanitize(incoming.get('src'));
  const ref = sanitize(incoming.get('ref'));
  if (src && !incoming.has('utm_source')) out.set('utm_source', src);
  if (ref && !incoming.has('utm_content')) out.set('utm_content', ref);
  if (ref && !incoming.has('utm_medium')) {
    if (ref.endsWith('-sms')) out.set('utm_medium', 'sms');
    else if (ref.startsWith('nl-d1')) out.set('utm_medium', 'email');
  }
  const next = out.toString();
  return next ? WIDGET + '?' + next : WIDGET;
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function bookPage(widgetUrl) {
  const src = escapeAttr(widgetUrl);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Book a call | FORGE</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<script src="/assets/js/meta-pixel.js"></script>
<style>
  html, body { margin: 0; height: 100%; background: #0D1B2A; }
  iframe { border: 0; width: 100%; height: 100%; display: block; }
</style>
</head>
<body>
<iframe title="Book a call with FORGE" src="${src}"></iframe>
<script src="/assets/js/meta-booking.js"></script>
</body>
</html>`;
}

export default async function book(request) {
  const url = new URL(request.url);
  return new Response(bookPage(bookLocation(url.search)), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const config = {
  path: ['/book', '/book/'],
};

export { WIDGET, bookLocation, bookPage, sanitize };
