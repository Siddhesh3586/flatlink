# FlatLink — AI-Powered WhatsApp Real Estate SaaS

**Your Property. Your Website. Instantly.**

Agents send property photos + details on WhatsApp; FlatLink extracts the data,
generates a professional property page, and replies with a shareable link.

## What's live in Phase 1
- Premium marketing homepage (mobile-first, green/white design system)
- **Working extraction engine** — paste a WhatsApp-style message, get structured
  property JSON (price, BHK, area, floor, amenities, missing fields, confidence).
  Never invents prices or addresses.
- **Property page generator** — gallery, facts, amenities, WhatsApp/call enquiry,
  unique slug (`/p/2bhk-premium-flat-panvel-xxxx`) and copyable shareable link
- Agent dashboard (properties, published count, views, leads) with localStorage
- Lead list, pricing plans (Free/₹299/₹699/₹1,499), FAQ
- WhatsApp integration status screen (honest "setup required" until credentials)

## Backend included
- `worker.js` — Cloudflare Worker: WhatsApp Cloud API webhook (verify +
  signature check), media download → Supabase Storage, AI/rule extraction,
  property creation, WhatsApp reply with link, Razorpay webhook verification.
- `schema.sql` — Supabase PostgreSQL migration: profiles, properties, images,
  leads, analytics, subscriptions, payments, WhatsApp tables, audit logs,
  indexes and Row Level Security policies.

## To go fully live (needs accounts/credentials)
1. Supabase project → run `schema.sql`, create `property-images` storage bucket,
   enable Auth. Put URL + anon key in frontend config; service-role key only in Worker secrets.
2. Meta WhatsApp Business Cloud API app → set Worker secrets:
   `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`,
   `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`. Point webhook to `/webhook/whatsapp`.
3. Razorpay → `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; webhook to `/webhook/razorpay`.
4. Deploy Worker (`wrangler deploy`) and frontend (Cloudflare Pages / GitHub Pages).
5. Optional `AI_API_KEY` to upgrade extraction from rule engine to LLM.

No credentials are hardcoded anywhere. Demo data is clearly the sample message.
