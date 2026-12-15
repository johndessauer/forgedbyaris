# Meta conversion tracking

The pixel id is the Netlify env var `META_PIXEL_ID`. The publish build writes it into `assets/js/meta-pixel.js`. The Conversions API reads the same var. Pages include that script once. Do not paste a pixel snippet or a numeric id into HTML or JS.

This is for the paid ad test that starts Monday, December 21, 2026.

## Events

| Event | When it fires | Where |
| --- | --- | --- |
| PageView | Once, when `meta-pixel.js` loads. A second include does not send another PageView. | Homepage, blog, about, Foundry registration, confirmation, replay, checkout, Foundry enrollment, `/book`, and the other pages that include the script. |
| Lead | Only after `POST /api/webinar-register` accepts the registration. `content_name` is `The Foundry registration`. Not on page load, not on a CTA click, not for the honeypot. | Browser: `fbq('track', 'Lead', {content_name}, {eventID})` before the redirect, and again on `/webinar/registered` with the same id. Server: Conversions API, same `event_id`. |
| Schedule | Only after the GoHighLevel calendar posts `msgsndr-booking-complete`. `content_name` is `Book a call`. Browser only. | `/book` |

CTA clicks used to send Lead and Schedule. Those clicks are not conversions, so they no longer send standard events.

## Dedup

The browser generates `eventId` and sends it with the form. The function keeps that id when it matches `^[A-Za-z0-9-]{8,64}$`, otherwise it generates one, and returns it as `eventId`.

The pixel option is `eventID`. The Conversions API field is `event_id`. They are the same value. Meta keeps one Lead when both arrive within 48 hours.

The confirmation page reads `sessionStorage` key `forge_meta_lead`, fires Lead with that same id, and deletes the key. A refresh does not fire again. A direct visit to the confirmation page does not fire Lead. If the redirect cancels the first browser call, the confirmation page still sends it, and the server copy dedups with it.

## Conversions API

`POST https://graph.facebook.com/v26.0/{META_PIXEL_ID}/events`

v26.0 is the current Graph API version on Meta's versions page as of December 15, 2026.

Sent only after a valid registration (including an existing member, and including a GHL write that failed). The honeypot and validation errors do not send it.

`user_data` (SHA-256, hex):

- `em`: trimmed, lowercased email
- `fn` / `ln`: lowercased, punctuation and spaces removed
- `client_ip_address` from `x-nf-client-connection-ip` or the first `x-forwarded-for` hop
- `client_user_agent`
- `fbp` from the `_fbp` cookie
- `fbc` from `_fbc`, or `fb.1.<timestamp>.<fbclid>` when the URL has `fbclid` and the cookie is missing

The phone number is intentionally not sent. The privacy policy says mobile numbers are not shared with third parties, so `ph` is left off the Conversions API payload and off browser advanced matching. The registration form still collects the phone for GoHighLevel and the SMS consent note. That number stays there. It is not sent to Meta.

Also `event_source_url`, `action_source: website`, and `custom_data.content_name`. `src`, `ref`, and sanitized `utm_*` go on `custom_data`.

`_fbc` is set in the browser before `fbevents.js` loads when `fbclid` is present, so the browser event and the server event share it.

A Graph error, timeout (2 seconds), or thrown exception is logged as `webinar-register CAPI failed` and registration still returns the confirmation redirect.

### Env vars (Netlify site `forgedbyaris`)

- `META_PIXEL_ID` — numeric dataset id. Set it for builds and functions, on every deploy context that should use it. If it is unset or not a number, the browser script and the server both use the fallback in `netlify/functions/_Lib/meta-pixel-id.js`. Do not scope this var to Functions only: the static script is filled in at build time, and a functions-only value would leave the browser on the fallback while the server used the new id.
- `META_CAPI_ACCESS_TOKEN` — Events Manager token for that pixel. If it is unset, the server skips the call and the browser Lead still fires.
- `META_TEST_EVENT_CODE` — optional. Events Manager → Test events. Remove it after testing so live traffic is not marked as a test.

To point the site at a new dataset, set `META_PIXEL_ID` and redeploy. No code change. The next build writes the id into the published pixel script, and the function uses it on the next request.

## Registration fields that stay as they were

`src`, `ref`, and `rep` are still sanitized and stored the way they were: GHL `source` is `forge-webinar:<src>`, and tags `src-*`, `ref-*`, `rep-*` are added with `POST /contacts/{id}/tags`. The SMS checkbox, its wording, and the consent note are unchanged. An unchecked box still writes no `sms-consent` tag and no note.

`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, and `utm_term` are read from the registration URL and, for a non-member, stored as extra tags (`utm-source-*`, and the same pattern for the other four). They are not written to GHL `attributionSource`, because that would replace attribution GHL already has. Existing members are still not re-tagged with webinar or utm tags. Their Lead still goes to Meta, with the utm values on the event.

## `/book`

`/book` and `/book/` are an on-domain page. The edge function embeds `https://api.leadconnectorhq.com/widget/booking/JlM6SoqbqCKmDois6PHx` and still copies `src` to `utm_source` and `ref` to `utm_content` / `utm_medium` when those utm keys were not already set.

Schedule fires only for this message, from `leadconnectorhq.com`, `msgsndr.com`, or `gohighlevel.com`:

```
["msgsndr-booking-complete", { "calendarId": "..." }]
```

There is no booking webhook in this repo, and the message has no email or phone, so booking is browser-only. One Schedule per page view.

On-site demo buttons (`data-cta="demo"` and the sales-chat demo link) go to `/book`. Some blog posts still link straight at `api.leadconnectorhq.com`. Those visits never load this pixel, and a booking there does not fire Schedule.

The `msgsndr-booking-complete` message is what the widget posts today. It is not a documented GHL API. Confirm it once with a real test booking in Events Manager before December 21.

## How to verify

1. Add `META_CAPI_ACCESS_TOKEN` on the Netlify site. For a preview test, also set `META_TEST_EVENT_CODE` to the code shown in Events Manager → the pixel → Test events.
2. Open the deploy preview of `/webinar/register?src=test&utm_source=facebook&utm_campaign=foundry-dec&fbclid=TESTCLICK` with [Meta Pixel Helper](https://chrome.google.com/webstore/detail/meta-pixel-helper/fdgfkebogiimcoedlicjlajpkdmockpc). Helper should show one PageView for `META_PIXEL_ID`, or for the fallback pixel when that var is unset.
3. Submit the form with a real-looking name, email, and US phone. Helper should show one Lead, `content_name` The Foundry registration, with an event ID. The confirmation page may show that same Lead again. Test events should show one Lead (browser and server deduped), not two.
4. In Test events, open the Lead. Match quality should include hashed email and name, plus IP, user agent, and `fbp` / `fbc` when the cookies were present. The phone field should be empty.
5. Leave `META_CAPI_ACCESS_TOKEN` empty on a preview if you want to confirm registration still succeeds and only the browser Lead fires.
6. Open `/book?src=test`. One PageView. Complete a test appointment. Helper should show Schedule, `content_name` Book a call. Choosing a time without confirming must not show Schedule.
7. Remove `META_TEST_EVENT_CODE` before the ad test spends money.

## What John does before merge

1. In Events Manager, open the pixel (`META_PIXEL_ID`, or the fallback in `meta-pixel-id.js` when that var is unset) → Settings → Conversions API → Generate access token. Leave `META_PIXEL_ID` unset to keep the current pixel. Set it and redeploy only when the dataset changes.
2. Netlify → site `forgedbyaris` → Environment variables → add `META_CAPI_ACCESS_TOKEN` for production (and the deploy preview, if the preview should send server events).
3. Optionally add `META_TEST_EVENT_CODE` on the preview only, run the steps above, then delete it.
4. Merge this PR. Do not merge until the token is in Netlify if server events are required on day one. The browser Lead works without the token.

The phone number is intentionally not sent to Meta. The SMS checkbox and consent note stay on the GoHighLevel contact only.
