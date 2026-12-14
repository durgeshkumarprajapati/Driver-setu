# DriverSetu — Open Business Decisions Register (Phase 0)

Items appearing in `DRIVERSETU.pdf` or Stitch HTML prototypes that **must remain configurable or unresolved** until confirmed by business, legal, and tax stakeholders.

| ID | Area | PDF / Prototype Sample | Required Treatment | Owner |
| :--- | :--- | :--- | :--- | :--- |
| **OBD-01** | Platform Commission | `5%` vs `15%` shown in different PDF screens | Store as admin-configurable percentage (basis points, e.g. `1500` bps) per city/trip type; do not hardcode. | Business / Finance |
| **OBD-02** | Hourly & Package Pricing | Sample rates (e.g., ₹299/hr, outstation packages) | Admin-configurable pricing tables in integer paise; seed only clearly labeled demo rates. | Business / Operations |
| **OBD-03** | GST & TDS Compliance | Sample GST/TDS percentages on invoices & payouts | Confirm exact SAC codes, GST rate (5% vs 18% depending on aggregator classification), and TDS (e.g., 194C/194O) with a qualified Indian Chartered Accountant. | Finance / Tax CA |
| **OBD-04** | City Availability & Driver Counts | "24 Cities", "18,500+ Verified Drivers", "4.9 ★" | Treat strictly as demo/placeholder copy on public pages until real metrics exist; never fabricate live counts. | Product / Marketing |
| **OBD-05** | Aadhaar / DigiLocker Verification | "Aadhaar Verified" badges | Implement only after legal review and approved UIDAI/DigiLocker/KUA/ASA or licensed KYC vendor agreement. | Legal / Compliance |
| **OBD-06** | Police & RTO Verification | "Police & RTO Verified" badges | Implement only with confirmed state police PCC / Parivahan API or authorized background-check vendor. | Legal / Operations |
| **OBD-07** | 24×7 Helpline & SOS | "24×7 Helpline: +91 22 4890 1200" | Do not advertise 24×7 live phone support until staffing, telephony, and escalation SLAs are operational. | Operations |
| **OBD-08** | Live Fleet Monitoring | Admin Live Fleet & Trip Monitor screen | Defer to later phase; requires explicit driver location consent, battery/privacy controls, and data retention policy. | Product / Legal |
| **OBD-09** | Cancellation & Surge Rules | Sample surge multipliers & free-cancellation windows | Keep configurable in Admin Pricing & Surge Config; confirm consumer-protection rules before launch. | Business / Legal |
| **OBD-10** | Cash Trip Commission & Settlement | Customers may pay the driver in cash (implemented 2026-12-02) | Cash payments are recorded as paid (driver-confirmed) but create NO driver-earnings ledger entry, because the driver already holds the money. How the platform recovers its commission on cash trips (offset against online earnings, periodic remittance, caps, driver-side disputes about unconfirmed cash) is undecided; do not invent a policy. | Finance / Operations |
