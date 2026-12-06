# Thread & Heritage by Esther

A small, responsive storefront for handmade crochet, sewn African-fabric pieces, and unsewn African fabrics.

## Run locally

Install [Node.js](https://nodejs.org/) 24 or newer, install dependencies, and start the server:

```powershell
npm install
npm start
```

Open [http://localhost:4173](http://localhost:4173). Set `PORT` to use another port.

`ADMIN_ORIGIN` also sets the public address used in the homepage's canonical link, link-preview tags (`og:url`, `og:image`) and structured data. Set it to the live HTTPS origin, such as `https://example.com`, so shared links show the correct preview image (`assets/og-image-v2.jpg`).

## Configure the site

Update `config.js` with the business contact details, social links, currency, and chat answers. Replace the placeholder contact details before publishing.

The chat provides locally prepared answers in English, French, Spanish, and Swahili; it is not AI and does not look up orders. It starts in the first supported browser language (otherwise English) and uses local keyword-based detection to switch for typed questions. Short, mixed-language, or unrecognized messages may not be detected; the visitor can correct the language with the switcher. Topic buttons use the selected language, and switching keeps earlier messages. Edit the corresponding answers, keywords, and detection cues in `config.js` when shop policies change. The rest of the storefront and custom-request form are currently in English.

Customers can request a custom crochet or sewn piece from the collection or describe an inspiration design. The form privately stores the request and up to four optional JPG, PNG, WebP, MP4, MOV or WebM attachments (15 MiB combined), then emails them to Esther. The customer can open a WhatsApp draft and must send it and attach any files again in WhatsApp; the site cannot send the message or files automatically. Esther reviews the request and discusses pricing and payment separately. Set `SITE.whatsapp` to Esther's actual WhatsApp number (country code and digits only): the sample number is blocked for custom requests.

Custom requests are disabled until `CUSTOM_REQUEST_TO` and the SMTP settings below are configured. These settings work independently of checkout; if checkout is enabled, they can use the same SMTP account. Configure them as environment variables, not in source files:

```powershell
$env:CUSTOM_REQUEST_TO = '<Esther-email-address>'
$env:SMTP_HOST = '<smtp-host>'
$env:SMTP_PORT = '587'
$env:SMTP_SECURE = 'false'
$env:SMTP_USER = '<smtp-user>'
$env:SMTP_PASSWORD = '<smtp-password>'
$env:SMTP_FROM = '<verified-sender-address>'
```

`SMTP_SECURE=false` requires STARTTLS; `true` uses implicit TLS. Use HTTPS with the exact public `ADMIN_ORIGIN` and bind Node to loopback behind a trusted reverse proxy. The proxy must allow at least 21 MiB request bodies for custom uploads and protect the endpoint from distributed abuse; its in-process limit is five attempts per connection address per ten minutes. Email attachments are MIME-encoded and larger than the original files: ensure the provider accepts messages over 20 MiB and test actual delivery before publishing. Saved requests with unconfirmed email notifications are retried once a minute while the configured server is running. SMTP acceptance does not guarantee inbox delivery, and retries after an uncertain failure can produce duplicate emails. Monitor pending notifications in admin and server errors. Establish email retention and access controls and handle unexpected attachments carefully.

Custom requests and their attachments are stored in a separate SQLite database, defaulting to `catalog.json.requests.sqlite` alongside the catalog. Set `CUSTOM_REQUEST_DB` to an absolute path in an access-restricted, persistent directory outside the web root if needed. Protect the database and its `-wal`/`-shm` files, back it up with SQLite-aware tools, and establish retention and deletion procedures for customer details and attachments. It is not served as a static file. The admin downloads attachments as files; treat them as untrusted. Existing requests remain viewable when email is disabled, but notification retries require the SMTP configuration.

The site photos are temporary stock photos from Pexels (free under the [Pexels License](https://www.pexels.com/license/); credit not required), not Esther's own work. Replace them with her photos when available and update the image descriptions in `index.html` to match:

- `hero-wax-print-dress.webp` (and `-800`): https://www.pexels.com/photo/30816993/
- `tile-african-wear.webp`: https://www.pexels.com/photo/7702284/
- `cat-crochet.webp` (also on the admin sign-in page): https://www.pexels.com/photo/30890472/
- `cat-african-wear.webp`: https://www.pexels.com/photo/32433910/
- `cat-fabrics.webp`: https://www.pexels.com/photo/8655023/
- `custom-yarn-basket.webp`: https://www.pexels.com/photo/8931794/
- `story-yarn-hooks.webp`: https://www.pexels.com/photo/39706753/
- `story-sewing-tools.webp`: https://www.pexels.com/photo/1409218/

## Manage the catalog

### Admin password

There is no password in the environment or source code. The first time anyone opens [http://localhost:4173/admin](http://localhost:4173/admin) on a new server, it asks for a **setup code** and a new password:

1. Start the server with `npm start`. When no admin password exists yet, the console prints a line like `Admin setup code: …`.
2. Open `/admin`, enter that code, and choose a password of at least 12 characters. A short phrase of unrelated words works well.
3. You are signed in. The code stops working once the password exists, and it is not printed again.

The setup code means a stranger who finds `/admin` on a freshly deployed server cannot claim it first. To choose the code yourself instead (for example on a host where you can't read the console), set `ADMIN_SETUP_CODE` to a private value of at least 12 characters before the first start.

The password is hashed with scrypt (N=2^17, r=8, p=1, a random 32-byte salt) and stored in `admin-credentials.json` beside the catalog, readable only by the server's user. Set `ADMIN_CREDENTIALS_FILE` to keep it elsewhere. Back it up with the catalog, and never commit it (it is in `.gitignore`).

To **change the password**, sign in and open **Password & security**. Enter the current password and the new one. Every other signed-in device is signed out.

If the password is **forgotten**, someone with access to the server stops it, runs this command, and starts it again. A fresh setup code is printed:

```powershell
npm run admin:reset
```

`ADMIN_PASSWORD` is no longer used; remove it from your environment. Set `ADMIN_ENABLED=false` to turn the admin off entirely. If using a different port or hostname, set `ADMIN_ORIGIN` to the exact browser origin, such as `http://localhost:5000`, before starting the server.

Add, edit, or remove pieces on the admin page. Choose Handmade Crochet, Sewn African Fabrics, or Unsewn African Fabrics, and provide the collection/product type, price, quantity, photos, product details and item-specific care instructions. Unsewn fabric listings use a selling unit of yard, meter, or bolt; price and inventory are counted per selected unit. Choose Ready-to-Ship, Custom-Made, or both for each listing. Quantity is inventory ready to ship now; custom-made-only listings are not added to checkout. Customers can open a product to view its photos, category, availability, selling unit and care instructions. An optional gender / intended wearer field is available. Select up to 8 JPG, PNG or WebP images from your device (maximum 5 MB each). You can remove photos or choose a cover; photos are saved when you save the piece. Existing product photos remain available when editing. Changes appear on the storefront on its next load.

Visitors can combine category, size, availability and fabric-type filters. Size and fabric choices come from the exact values on listings; use consistent names when entering them in admin. The fabric-type field is optional, so add it to existing listings where known; items without it remain visible unless a fabric type is selected. Ready-to-ship filtering includes only items with stock; custom-made filtering includes listings offering that option.

The protected admin also lists paid orders and custom requests, including shipping details or customer request details and private attachment downloads. Set paid orders to New, In progress or Fulfilled, and requests to New, In progress or Completed. These labels do not change payment, issue refunds or notify customers. To mark a paid order Shipped, enter its tracking number and optionally its carrier. This queues a shipping email; correcting either field queues an updated email, while saving unchanged details does not send another. A shipped order cannot be moved back to an earlier status. These controls do not purchase labels or change payment. Orders exist only after checkout is configured; custom requests made before request storage was introduced were not saved and cannot be recovered from the site.

For a custom request, the acceptance and ready buttons open pre-addressed email drafts in Esther's mail app. Review and send each draft manually; opening one does not send an email, record delivery or change the internal request status.

The optional shipping package fields record the weight in pounds and length, width and height in inches for one fully packed selling unit. Enter all four values or leave all four blank. Existing products can be edited without adding them, but checkout needs all four measurements to calculate a shipping quote. These fields do not enable checkout by themselves.

The server creates `catalog.json` from the initial products in `config.js` only when the catalog does not exist. After that, manage products through the admin page; changing the initial products in `config.js` does not update the saved catalog. The catalog is not served as a static file. Back it up, and retain it across deployments. Optionally set `CATALOG_FILE` to an absolute path in a writable, persistent directory outside the web root; its parent directory must already exist. Once checkout is enabled, the catalog is imported into the checkout database and that database becomes authoritative; the original JSON remains an untouched backup. Later edits to the JSON are not imported.

Uploaded product photos are stored in the `product-images` directory beside the catalog, or in the absolute path specified by `PRODUCT_IMAGE_DIR`. Back up and retain this directory with the catalog. Uploaded images are publicly viewable, so do not upload private photos. Removing a photo from a product or removing a product does not delete the file from storage; manage old files separately after checking that no catalog items use them.

Photos are resized in the admin before upload (at most 1600 px on the long side, saved as WebP), so shoppers download far less.

Each product can also have one optional video (MP4, MOV or WebM, up to 50 MB). Videos are stored in the `product-videos` directory beside the catalog, or in the absolute path set by `PRODUCT_VIDEO_DIR`; back it up with `product-images/`. The shop loads a video only when a shopper taps it. Videos that no product uses (replaced, removed, or uploaded but never saved) are deleted automatically after 24 hours.

Public product photos and raster images in `assets` use content-based cache revalidation, so unchanged images need not be downloaded again. Product data, admin pages and order information remain uncached.

The built-in store is intended for **one server process** on persistent storage, not multiple instances or ephemeral hosting. Stop every older server before switching to the checkout-enabled version: older processes use the JSON catalog and cannot coordinate with the checkout database. Admin sessions and login rate limits are kept in memory and reset on restart. A session ends after eight hours, or after two hours without activity. After 10 wrong passwords or setup codes from one address, sign-in pauses for 10 minutes. Access to the catalog API requires authentication, a same-origin request and a custom request header.

For deployment, terminate HTTPS at a trusted reverse proxy, set `ADMIN_ORIGIN` to the exact public HTTPS origin (without a trailing slash), and keep Node bound to the default loopback host behind the proxy. The origin controls secure cookies and cross-origin checks; never use an HTTP admin origin on a public site. Configure your proxy to restrict access to the Node process, protect login against distributed brute force, and preserve the persistent catalog file. Rate limits are per client address. Behind a reverse proxy, every visitor appears to come from the proxy, so set `TRUST_PROXY=true` **only** when your proxy overwrites `X-Forwarded-For` with the real client address (otherwise visitors could fake it). Review security and backups before exposing admin access publicly.

The reverse proxy must allow request bodies of at least 54 MiB for an eight-photo upload; otherwise large uploads will be rejected before reaching the app.

## Security

Built-in protections:

- **Admin sign-in:** scrypt-hashed password, one-time setup code, per-address rate limits, `HttpOnly` + `SameSite=Strict` session cookies (`Secure` and `__Host-` prefixed over HTTPS), sessions rotated on sign-in and password change, and session limits: the sign-in ends when the browser closes, after 30 minutes without activity (an admin tab in active use checks in so long edits are not cut off), and after 8 hours at most. Sign-ins, failures and password changes are logged with a `[security]` prefix. Watch for them.
- **Cross-site attacks:** every admin and checkout request must come from `ADMIN_ORIGIN` with a custom header. A strict Content-Security-Policy only allows scripts from this site (plus Stripe on the storefront). `X-Frame-Options: DENY` and `frame-ancestors 'none'` block clickjacking. All customer-supplied text is rendered as text, never HTML.
- **Transport:** HSTS is sent when `ADMIN_ORIGIN` is HTTPS. The admin refuses plain HTTP except from the same machine.
- **Abuse and overload:** request bodies are size-limited, uploads are checked by file signature, at most 4 large custom-request uploads are processed at once, rate-limit tables are bounded, password hashing runs at most two at a time, and slow connections are dropped.
- **Files:** only an explicit allow-list of files is served. The catalog, databases, credentials and source files are never served.

Before going live:

1. Serve the site only over HTTPS through a reverse proxy (for example Caddy or nginx), with Node bound to `127.0.0.1`. Set `ADMIN_ORIGIN` to the `https://` address.
2. Create the admin password immediately after the first deploy.
3. Firewall the server so only the proxy can reach port 4173, and keep the OS, Node.js and dependencies updated (`npm audit`).
4. Back up `catalog.json`, `product-images/`, `product-videos/`, the `.sqlite` databases and `admin-credentials.json`, and keep the backups private.
5. Add a proxy-level rate limit or a service such as Cloudflare in front of the site for protection against large distributed attacks, which no single server can absorb alone.

## Checkout setup

Checkout is disabled by default. When enabled it offers a cart, Stripe Checkout Elements for card payment, Stripe Tax, UPS Ground for US deliveries and UPS Standard for Canadian deliveries. Stock is checked against the current catalog when adding to the cart and atomically reserved again during checkout; items in the cart are not reserved until checkout. UPS quotes one package per unit and the amounts are added together in USD. Canadian customers are told that import duties and brokerage may be due on delivery; these charges are not collected by this checkout. Enter all four packed measurements for each item before it can be ordered. The sample catalog is not real stock and must be replaced before accepting real payments.

Use Stripe and UPS **test** credentials first. Configure Stripe Tax in the Stripe dashboard, including the business address, product tax classification and appropriate tax registrations. Configure UPS Rating API access for a US ship-from address and an SMTP account that supports TLS. In the Stripe dashboard configure a webhook to `https://YOUR-DOMAIN/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.expired`; use its signing secret below. The webhook must be reachable over HTTPS. For local testing, use the Stripe CLI to forward these events to the local webhook endpoint and keep it running; it prints the `whsec_…` signing secret to use as `STRIPE_WEBHOOK_SECRET`:

```powershell
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired --forward-to localhost:4173/api/stripe/webhook
```

### Testing Stripe before UPS and email are set up

Set `UPS_ENV=mock` to use flat-rate **test** shipping ($8.00 per item in the US, $15.00 per item to Canada) instead of UPS. The `UPS_*` credentials are then not needed. The server refuses to start in this mode with live Stripe keys, and prints a warning while it is on. Email settings are still required. Placeholder values (for example `SMTP_HOST=localhost`, `SMTP_USER=test`, `SMTP_PASSWORD=test`, `SMTP_FROM=shop@example.com`) let checkout run. Confirmation emails then fail and are retried every minute, but orders are still recorded and shown in the admin. Pay with Stripe's test card `4242 4242 4242 4242`, any future expiry date and any CVC.

Set these variables in the server environment, not in client code or committed files. Do not paste credentials into chat. Example variable names:

```powershell
$env:ADMIN_ORIGIN = 'http://localhost:4173'
$env:CHECKOUT_ENABLED = 'true'
$env:STRIPE_SECRET_KEY = '<stripe-test-secret-key>'
$env:STRIPE_PUBLISHABLE_KEY = '<stripe-test-publishable-key>'
$env:STRIPE_WEBHOOK_SECRET = '<webhook-signing-secret>'
$env:UPS_ENV = 'test'
$env:UPS_CLIENT_ID = '<ups-client-id>'
$env:UPS_CLIENT_SECRET = '<ups-client-secret>'
$env:UPS_ACCOUNT = '<ups-account-number>'
$env:UPS_SHIP_FROM_LINE1 = '<street>'
$env:UPS_SHIP_FROM_CITY = '<city>'
$env:UPS_SHIP_FROM_STATE = '<two-letter-state>'
$env:UPS_SHIP_FROM_POSTAL = '<zip-code>'
$env:SMTP_HOST = '<smtp-host>'
$env:SMTP_PORT = '587'
$env:SMTP_SECURE = 'false'
$env:SMTP_USER = '<smtp-user>'
$env:SMTP_PASSWORD = '<smtp-password>'
$env:SMTP_FROM = '<verified-sender-address>'
npm start
```

`SMTP_SECURE=false` requires STARTTLS; use `true` for implicit TLS. Checkout refuses to start if a required variable is missing. Live Stripe keys require an HTTPS `ADMIN_ORIGIN` and `UPS_ENV=production`. Create the admin password at `/admin` as described above. Keep Node bound to loopback behind a trusted HTTPS reverse proxy. Restrict and rotate secrets, and protect the checkout endpoint against distributed abuse and card testing at the proxy. Its in-process attempt limit is per connection address; behind a proxy many visitors may share that limit.

The database defaults to `catalog.json.sqlite` beside the catalog; `ORDER_DB` can point to an absolute path in an access-restricted, persistent directory. Once created, it remains the catalog source even when checkout is disabled, so keep `ORDER_DB` and `CATALOG_FILE` consistent on every restart. Back up the database using a SQLite-aware backup while the server is stopped, or use SQLite's online backup facilities; preserve the uploaded images as well. The database contains customer and order information. Restrict filesystem access, establish retention and recovery procedures, and do not serve the database or its `-wal`/`-shm` files publicly. Do not restore an outdated database without reconciling orders with Stripe.

Stock is reserved during checkout and released after Stripe confirms expiry or cancellation; paid orders are applied once. If a Stripe session cannot be created and its result is uncertain, stock can remain reserved for up to an hour. The server checks pending sessions and retries unsent confirmation and shipping emails once a minute while checkout is enabled and running. Admin shows whether the latest shipping email is pending or accepted by SMTP; acceptance does not guarantee inbox delivery. If checkout is disabled, shipments can be recorded but emails remain pending until checkout is enabled again. Monitor server errors and Stripe's webhook delivery dashboard, keep the server running, and investigate failed email delivery; SMTP retry may send a duplicate if the server stops after delivery but before recording success. Order confirmation links contain a private token: don't log their query strings or share them publicly.

If the payment form cannot load, the customer can choose **Change shipping address** to cancel the current checkout and try again. A new checkout will recheck stock.

Before going live, run end-to-end test payments with real test credentials, including US and Canadian UPS quotes, changed addresses, tax, webhook retries, stock conflicts, shipping notifications and email failures. These integrations require account configuration and have not been verified against actual Stripe, UPS or SMTP accounts in this project. Tracking numbers are entered manually; the site does not retrieve carrier tracking updates or purchase shipping labels. Approved custom orders are still priced and paid for separately.

## Temporary catalog and photo sources

The initial catalog contains 20 temporary examples across crochet and sewn African-fabric products, inspired by the Walmart listings below. Prices were observed during research and may change; quantities are placeholders, not actual inventory. Photos are illustrative, not the pictured retailer products or Esther's stock. Where a detail was not verified, it is marked as not specified; in particular, the care text is not an item-specific recommendation. Replace every example, photo, price, quantity and unverified detail with information for Esther's actual items before publishing.

The example images are hosted by Pexels under the [Pexels License](https://www.pexels.com/license/). The image IDs in `config.js` identify their source pages at `https://www.pexels.com/photo/PHOTO-ID/`. Do not imply that pictured people or brands endorse the shop. The originally supplied African-fabric photos and earlier illustrative assets remain in `assets`. The saved catalog before this replacement is backed up as `catalog-before-sample-replacement.json`; keep backups private.

Retailer references (product prices exclude shipping):

| Example | Listing |
| --- | --- |
| Crochet Flower Crossbody | [Walmart 20176867722](https://www.walmart.com/ip/20176867722) |
| Granny Square Tote | [Walmart 20068550847](https://www.walmart.com/ip/20068550847) |
| Crochet Beach Handbag | [Walmart 20430553319](https://www.walmart.com/ip/20430553319) |
| Crochet Mini Crossbody | [Walmart 21400100458](https://www.walmart.com/ip/21400100458) |
| Crochet Shoulder Bag | [Walmart 21127271520](https://www.walmart.com/ip/21127271520) |
| Slouchy Crochet Beanie Set | [Walmart 20141750757](https://www.walmart.com/ip/20141750757) |
| Ruffled Crochet Bucket Hat Set | [Walmart 20565000517](https://www.walmart.com/ip/20565000517) |
| Floral Fringe Crochet Shawl | [Walmart 20812705255](https://www.walmart.com/ip/20812705255) |
| Fringed Crochet Poncho | [Walmart 21448423110](https://www.walmart.com/ip/21448423110) |
| Crochet Fishnet Scarf | [Walmart 5353494488](https://www.walmart.com/ip/5353494488) |
| Ruffle Sleeve Print Maxi Dress | [Walmart 19922319262](https://www.walmart.com/ip/19922319262) |
| Square Neck Wax Print Dress | [Walmart 14964261678](https://www.walmart.com/ip/14964261678) |
| Kente Print Kaftan | [Walmart 21246503265](https://www.walmart.com/ip/21246503265) |
| Ankara Mermaid Dress | [Walmart 5337685465](https://www.walmart.com/ip/5337685465) |
| Lantern Sleeve Ankara Dress | [Walmart 20078674035](https://www.walmart.com/ip/20078674035) |
| Ankara A-Line Maxi Skirt | [Walmart 14725618984](https://www.walmart.com/ip/14725618984) |
| High-Waisted Ankara Skirt | [Walmart 20071664221](https://www.walmart.com/ip/20071664221) |
| Casual African Print Skirt | [Walmart 15549713962](https://www.walmart.com/ip/15549713962) |
| Men's Wax Print Shirt | [Walmart 20529460348](https://www.walmart.com/ip/20529460348) |
| Men's Dashiki Tunic | [Walmart 20888104639](https://www.walmart.com/ip/20888104639) |

## Before production

- Replace all placeholder business contact and social details.
- Verify every product description, price, size, care note, photo, and quantity against the items actually in stock.
- Publish legally reviewed privacy, content, and refund policies appropriate for your location.
- Deploy behind HTTPS, configure the admin and checkout as described above, and complete real sandbox tests before enabling live payments.
