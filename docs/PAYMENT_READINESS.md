# Payments

**Status:** implemented behind a switch, **off by default** (`Billing:Provider = None`), so manual subscriptions work exactly as before. Razorpay code is written from the Razorpay documentation and **has not been run against a real Razorpay account**; the simulated provider and the automated tests exercise every platform-side rule.

## Decisions (confirmed by the product owner)
* Currency **INR**. Plan prices are confirmed (`IsPriceConfirmed = true`).
* **Auto-renew by default**; the customer can turn it off (the paid period keeps running). Turning it back on means subscribing again.
* **No grace period.** A failed charge suspends the subscription immediately; the Super Admin can reactivate it at once (Subscriptions -> Activate, or Renew if it has expired). A later successful charge also reactivates it.
* Plans are not prorated: buying a plan starts a new subscription and period from the payment time.

## How it works
1. Customer picks a plan and Monthly/Yearly on **Subscription -> Pay online**. The server computes the amount (plan price + `Billing:GstPercent`); the client only sends plan and interval.
2. The API creates a `CheckoutSession` and a recurring subscription at the gateway, and sends the customer to the gateway's hosted page. Card details never touch this system.
3. The gateway calls `POST /api/webhooks/razorpay`. The body is verified with HMAC-SHA256 (`X-Razorpay-Signature`, `Billing:Razorpay:WebhookSecret`) **before** anything is read; each event id is applied once.
4. `BillingService.ApplyAsync` is the only place that changes state: charge -> create/renew subscription (quota reset), `Payment` + numbered `Invoice`; failure (`subscription.pending` / `subscription.halted`) -> `Suspended`; cancelled/completed -> auto-renew off.
5. A charge whose amount differs from the checkout is recorded as failed and **never activates** anything; admins are notified.

Invoices are immutable snapshots with a gap-free-in-normal-operation sequence (`FA-000001`), rendered to PDF (QuestPDF). They say "TAX INVOICE" only when `Billing:SellerGstin` is set and GST > 0.

## Configuration
| Setting | Meaning |
|---|---|
| `Billing:Provider` | `None` (default) / `Razorpay` / `Simulated` (development; refused in Production) |
| `Billing:GstPercent` | Added on top of plan prices. Default **0** - set the correct rate with your accountant |
| `Billing:SellerName/SellerAddress/SellerGstin` | Printed on invoices |
| `Billing:Razorpay:KeyId/KeySecret/WebhookSecret` | **Secrets**: user-secrets or environment variables only |

`appsettings.Development.json` (git-ignored) sets `Simulated` locally. Go-live checklist for Razorpay:
1. `dotnet user-secrets set "Billing:Provider" "Razorpay"` plus the three Razorpay secrets (use **test keys** first).
2. Razorpay Dashboard -> Webhooks: URL `https://<your-host>/api/webhooks/razorpay`, the same secret, events `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`. For local testing expose the API with a tunnel (e.g. ngrok).
3. Run a test-mode purchase, a failed-card purchase (suspension) and a cancel before using live keys.
4. Set `Billing:GstPercent`, seller name/address/GSTIN; have an accountant review the invoice layout and numbering.
5. Add refund and cancellation text to the Terms page.

## Known limits
* Refunds, credit notes, proration, plan change mid-cycle and card-update flows are not built (use the Razorpay dashboard).
* Auto-renew stops after 120 monthly / 10 yearly cycles (gateway `total_count`).
* After paying on the gateway's hosted page the customer returns manually; the Subscription page shows the new state once the webhook has arrived.
* Invoice numbers come from a SQL sequence; a failed transaction can leave a gap.
