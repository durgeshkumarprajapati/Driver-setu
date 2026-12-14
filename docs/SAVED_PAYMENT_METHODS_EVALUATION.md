# Saved payment methods (tokenised) — evaluation

Status: **evaluation only, nothing built** (requested as "evaluate"). Decision needed from the owner.
Written 2026-12-11. Items marked **[verify]** must be checked against Razorpay's current documentation / account settings before any build.

## 1. What the app does today
- Online payments use **Razorpay Standard Checkout**. The app never sees or stores card, UPI or bank details; it stores only provider order/payment IDs and statuses. That keeps the app outside PCI-DSS card-data scope.
- Payment happens either at booking (full-fare prepay, only when Razorpay keys are set) or after the trip. Cash is also supported.

## 2. What "saved payment methods" would mean
Letting a returning customer pay in one tap with a previously used card (or UPI ID) instead of re-entering it.

## 3. Constraints that apply in India
- **RBI card-on-file (CoF) tokenisation rules**: merchants and payment aggregators may **not store raw card numbers**. Saved cards must be network **tokens** held by the card network/token provider, with the customer's explicit consent per card, and the customer can delete them at any time. Customers are normally asked for CVV on each payment. **[verify exact current rules]**
- **UPI** has no card-style "saving"; Razorpay Checkout can remember a VPA for the customer on the device/account. UPI Autopay is for recurring mandates and does not fit one-off trips.
- **DPDP Act 2023** and our Privacy Policy: any saved-instrument metadata (last 4 digits, network, expiry) is personal data → needs consent text, a delete option, and an update to the Privacy Policy.

## 4. Options
| Option | What it is | Effort | Risk | Notes |
|---|---|---|---|---|
| **A. Do nothing in our code; rely on Razorpay Checkout's own "remember me"** | Razorpay Checkout can offer returning customers their saved cards/UPI itself, managed by Razorpay and the networks. **[verify it is enabled for our account]** | None (account setting) | Lowest | Works across merchants, our code stays token-free. Customers still re-authenticate (OTP/CVV). |
| **B. Razorpay customer + saved-card tokens (merchant-managed list)** | Create a Razorpay *Customer* per DriverSetu user, pass `customer_id` (and save-card consent) to Checkout, list/delete tokens through Razorpay's API, show "Saved cards" (brand + last4) in the app. | Medium: 1 table (`CustomerPaymentCustomer`: userId ↔ razorpayCustomerId), 3 API routes (list, delete, set default), UI on Payments page, consent + Privacy Policy update, tests with Razorpay test cards. **[verify tokenisation product enablement for the account]** | Medium: still no raw card data on our side; adds consent/delete flows and account-level dependency. | Gives an in-app "manage saved cards" screen. |
| **C. Own vault** | Store cards ourselves | — | **Not allowed / PCI + RBI** | Rejected. |

## 5. Recommendation
**Option A now, Option B only if data shows demand.**
Reasons:
1. Early volume is small and many trips will be cash; repeat one-tap online payment is not yet a bottleneck.
2. Option A needs no code and no new data protection obligations; Option B adds consent, deletion and Privacy Policy work.
3. Razorpay settings and RBI rules change; confirm them with Razorpay support before investing.

## 6. If Option B is approved later (build sketch)
1. Schema: `CustomerPaymentCustomer { userId @unique, providerCustomerId @unique, createdAt }`.
2. On first online payment: create the Razorpay customer (idempotent), store its ID; pass `customer_id` in checkout options.
3. API: `GET /api/customer/payment-methods` (list tokens: brand, last4, expiry, token id), `DELETE …/:id`.
4. UI: "Saved payment methods" card on `/customer/payments` with delete; consent line in checkout.
5. Privacy Policy + Terms update, audit-log entry on add/delete, tests with Razorpay test-mode cards.
6. Prepaid-booking flow unchanged: the saved method only pre-fills the Checkout step.

## 7. Questions for the owner
1. Is one-tap repeat payment important for launch, or can it wait for real usage data?
2. OK to ask Razorpay support to confirm (a) saved-card tokenisation is enabled on the account and (b) the current RBI CoF requirements for our integration?
