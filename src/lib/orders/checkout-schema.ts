import { z } from "zod";
import { glsPhoneProblem, normalizePhone } from "@/lib/phone";

export const checkoutSchema = z
  .object({
    email: z.string().max(320).email("Zadejte platný e-mail."),
    // Any real phone number (CZ, SK or foreign), checked in superRefine below against the destination country via
    // normalizePhone — a plain min(9) once let a customer put their e-mail here (GT261103-5958) and GLS then refused
    // to print the label for want of a valid ContactPhone. The stored value is the canonical +420…/+421… form.
    phone: z.string().trim().max(30),
    firstName: z.string().min(1, "Zadejte jméno.").max(100),
    lastName: z.string().min(1, "Zadejte příjmení.").max(100),
    // "Nakupuji na firmu" — companyName+ico become required together (see
    // superRefine below) once this is checked. dic stays optional since a
    // non-VAT-payer company legitimately has none.
    isCompany: z.boolean().optional().default(false),
    companyName: z.string().trim().max(200).optional(),
    ico: z.string().trim().max(20).optional(),
    dic: z.string().trim().max(20).optional(),
    shippingMethod: z.enum([
      "ZASILKOVNA",
      "PPL",
      "DPD",
      "BALIKOVNA",
      "OSOBNI_ODBER",
      "GLS",
      "GLS_MISTO",
      "ZASILKOVNA_HD",
    ]),
    shippingCountry: z.enum(["CZ", "SK"]).optional().default("CZ"),
    paymentMethod: z.enum(["CARD", "BANK_TRANSFER", "CASH_ON_DELIVERY"]),
    pickupPointId: z.string().max(50).optional(),
    // Display name of the chosen pickup point — only actually required for
    // GLS_MISTO (see Order.pickupPointName in schema.prisma), optional here
    // so ZASILKOVNA/BALIKOVNA checkouts (which don't send it) still pass.
    pickupPointName: z.string().max(200).optional(),
    shippingStreet: z.string().trim().max(200).optional(),
    shippingCity: z.string().trim().max(100).optional(),
    shippingPostalCode: z.string().trim().max(20).optional(),
    marketingConsent: z.boolean().optional().default(false),
    newsletterOptIn: z.boolean().optional().default(false),
    couponCode: z.string().trim().max(50).optional(),
    giftProductId: z.string().max(200).optional(),
    // Re-validated server-side against the real ledger balance and
    // Settings' cap/minimum in src/lib/loyalty.ts — never trusted as-is.
    pointsToRedeem: z.number().int().min(0).max(1_000_000).optional().default(0),
    customerNote: z.string().trim().max(1000).optional(),
    giftSticker: z.boolean().optional().default(false),
    items: z
      .array(
        z.object({
          productId: z.string().min(1).max(200),
          qty: z.number().int().positive().max(999),
        }),
      )
      .min(1, "Košík je prázdný.")
      .max(200),
  })
  .superRefine((data, ctx) => {
    if (!normalizePhone(data.phone, data.shippingCountry)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["phone"], message: "Zadejte platné telefonní číslo (např. +420 602 123 456 nebo +421 905 123 456)." });
    }
    const glsProblem = glsPhoneProblem(data.phone, data.shippingMethod, data.shippingCountry);
    if (glsProblem) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["phone"], message: glsProblem });
    }
    if (data.isCompany) {
      if (!data.companyName?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["companyName"],
          message: "Zadejte název firmy.",
        });
      }
      if (!data.ico?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ico"],
          message: "Zadejte IČO.",
        });
      }
    }
    const usesPickupPoint =
      data.shippingMethod === "ZASILKOVNA" ||
      data.shippingMethod === "BALIKOVNA" ||
      data.shippingMethod === "GLS_MISTO";
    const usesAddress =
      data.shippingMethod === "PPL" ||
      data.shippingMethod === "DPD" ||
      data.shippingMethod === "GLS" ||
      data.shippingMethod === "ZASILKOVNA_HD";
    if (usesPickupPoint && !data.pickupPointId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pickupPointId"],
        message: "Vyberte výdejní místo.",
      });
    }
    // Unlike Zásilkovna/Balíkovna (resolved against their own network from
    // pickupPointId alone), GLS's PSD service needs the point's own name and
    // address supplied explicitly at label-creation time — see gls.ts. The
    // picker fills these in automatically, so a missing value here means a
    // direct API call skipped the real flow, not a legitimate order.
    if (data.shippingMethod === "GLS_MISTO") {
      if (
        !data.pickupPointName ||
        !data.shippingStreet ||
        !data.shippingCity ||
        !data.shippingPostalCode
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pickupPointId"],
          message: "Vyberte výdejní místo GLS.",
        });
      }
    }
    if (usesAddress) {
      if (!data.shippingStreet || !data.shippingCity || !data.shippingPostalCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shippingStreet"],
          message: "Vyplňte doručovací adresu.",
        });
      }
    }
    // Zásilkovna (pickup point or home delivery) and, since 2026-10-05 (new
    // MyGLS account), GLS (courier or ParcelShop) reach Slovensko — enforced
    // here, not just hidden in the UI, so a direct API call can't smuggle in
    // a combination we can't actually fulfil.
    if (
      data.shippingCountry === "SK" &&
      data.shippingMethod !== "ZASILKOVNA" &&
      data.shippingMethod !== "ZASILKOVNA_HD" &&
      data.shippingMethod !== "GLS" &&
      data.shippingMethod !== "GLS_MISTO"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingMethod"],
        message: "Na Slovensko lze doručit pouze přes Zásilkovnu nebo GLS.",
      });
    }
    // Osobní odběr is prepaid only — no cash/COD settlement at the pickup shop.
    if (data.shippingMethod === "OSOBNI_ODBER" && data.paymentMethod === "CASH_ON_DELIVERY") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Osobní odběr je možný jen s platbou předem (kartou nebo převodem), zvolte prosím jiný způsob platby.",
      });
    }
    // GLS's COD agreement is CZK-only, so no dobírka for a GLS parcel to Slovensko.
    if (
      data.shippingCountry === "SK" &&
      data.paymentMethod === "CASH_ON_DELIVERY" &&
      (data.shippingMethod === "GLS" || data.shippingMethod === "GLS_MISTO")
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Dobírka není u GLS na Slovensko dostupná, zvolte prosím jiný způsob platby.",
      });
    }
    // ZASILKOVNA_HD only has a confirmed SK price so far (no CZ number yet)
    // — reject it for CZ the same defensive way, rather than silently
    // charging whatever shippingPrices.ZASILKOVNA_HD happens to default to.
    if (data.shippingMethod === "ZASILKOVNA_HD" && data.shippingCountry !== "SK") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingMethod"],
        message: "Zásilkovna na adresu je zatím dostupná jen pro Slovensko.",
      });
    }
    // DPD retired 2026-09-04 (no API integration; GLS now covers the same
    // courier-to-address case) — still a valid ShippingMethod value for
    // historical orders, but rejected here so a direct API call can't pick
    // it for a new one, not just hidden from the checkout UI.
    if (data.shippingMethod === "DPD") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingMethod"],
        message: "Doprava DPD již není dostupná, zvolte prosím jiný způsob dopravy.",
      });
    }
    // PPL temporarily paused 2026-09-04 — no signed contract with PPL yet.
    // Remove this block (and the matching filter in checkout-form.tsx) once
    // the contract is in place; still a valid ShippingMethod value so
    // historical PPL orders are unaffected.
    if (data.shippingMethod === "PPL") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingMethod"],
        message: "Doprava PPL je dočasně nedostupná, zvolte prosím jiný způsob dopravy.",
      });
    }
    // Balíkovna retired 2026-09-08 — consolidating onto fewer carriers
    // (Zásilkovna + GLS) to build volume for better negotiated rates,
    // Balíkovna's standard (non-negotiated, unresponsive-to-negotiate)
    // price already exceeds what's charged at checkout, and Zásilkovna's
    // výdejní místo network already covers the same "pickup point" case.
    // Still a valid ShippingMethod value so historical Balíkovna orders
    // are unaffected.
    if (data.shippingMethod === "BALIKOVNA") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingMethod"],
        message: "Doprava Balíkovna již není dostupná, zvolte prosím jiný způsob dopravy.",
      });
    }
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;
