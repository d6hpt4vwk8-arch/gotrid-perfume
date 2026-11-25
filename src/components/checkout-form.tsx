"use client";

import { Link } from "@/i18n/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCart } from "@/lib/cart-context";
import { useConsent } from "@/lib/consent-context";
import { formatEur, formatPrice } from "@/lib/format";
import { useCurrency } from "@/lib/currency-context";
import { useTr } from "@/i18n/use-tr";
import {
  PAYMENT_LABELS,
  PERSONAL_PICKUP_ADDRESS,
  SHIPPING_LABELS,
  canUseCod,
  getCodSurcharge,
  getShippingPrice,
} from "@/lib/shipping";
import type { ShopSettings } from "@/lib/settings.server";
import { ZasilkovnaPicker } from "@/components/zasilkovna-picker";
import { BalikovnaPicker } from "@/components/balikovna-picker";
import { GlsPickupPointPicker } from "@/components/gls-pickup-point-picker";
import { CustomerLogoutButton } from "@/components/customer/logout-button";
import { TrustBadges } from "@/components/trust-badges";
import { PaymentIcons } from "@/components/payment-icons";
import { ShippingIcon } from "@/components/shipping-icons";
import { CheckoutSteps } from "@/components/checkout-steps";
import { CouponField, type AppliedCoupon } from "@/components/coupon-field";
import { GiftPicker } from "@/components/gift-picker";
import type { Customer } from "@prisma/client";
import { glsPhoneProblem } from "@/lib/phone";

type ShippingMethod = keyof typeof SHIPPING_LABELS;
type PaymentMethod = keyof typeof PAYMENT_LABELS;

// Paused 2026-09-19 (owner's call): earn/redeem rates are still flat and
// undifferentiated by product, and the program hasn't been announced to any
// real audience yet — hidden from checkout and the account page until the
// rules are actually worked out. Existing balances are left untouched in
// the ledger; Settings.loyaltyEarnPercent/loyaltyRedeemCapPercent are also
// zeroed as a backend guardrail so nothing can be earned or redeemed even
// through a stale client. Flip this back on once the rules are set.
const LOYALTY_PROGRAM_ENABLED = false;

export function CheckoutForm({
  settings,
  customer,
}: {
  settings: ShopSettings;
  customer: Customer | null;
}) {
  const { items, hydrated, total: itemsTotal, clear, giftProductId } = useCart();
  const { consent } = useConsent();
  // Seeds the checkout with the country that matches whatever currency the
  // visitor was already browsing in (the header's country switcher) — still
  // freely changeable below, but avoids the jarring "browsed in EUR, then
  // checkout suddenly shows CZK" experience of always defaulting to CZ.
  const { currency: browsingCurrency } = useCurrency();
  const tr = useTr();

  const [email, setEmail] = useState(customer?.email ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [firstName, setFirstName] = useState(customer?.firstName ?? "");
  const [lastName, setLastName] = useState(customer?.lastName ?? "");
  const [shippingCountry, setShippingCountry] = useState<"CZ" | "SK">(
    browsingCurrency === "EUR" ? "SK" : "CZ",
  );
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>("GLS_MISTO");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  // `street`/`city`/`zip` are only ever set by GlsPickupPointPicker
  // (GLS_MISTO) — Zásilkovna/Balíkovna resolve the point's address from
  // `id` alone against their own network, so their pickers only give
  // {id, name}.
  const [pickupPoint, setPickupPoint] = useState<{
    id: string;
    name: string;
    street?: string;
    city?: string;
    zip?: string;
  } | null>(null);
  const [street, setStreet] = useState(customer?.addressStreet ?? "");
  const [city, setCity] = useState(customer?.addressCity ?? "");
  const [postalCode, setPostalCode] = useState(customer?.addressPostalCode ?? "");
  const [newsletterOptIn, setNewsletterOptIn] = useState(customer?.marketingOptIn ?? false);
  const [isCompany, setIsCompany] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [ico, setIco] = useState("");
  const [dic, setDic] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  // Free greeting sticker on the parcel — only offered when the cart holds a perfume.
  const [giftSticker, setGiftSticker] = useState(false);
  const [giftEligible, setGiftEligible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);

  const [loyalty, setLoyalty] = useState<{ balance: number; maxRedeemable: number } | null>(null);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(true);

  const shippingPrice = useMemo(
    () => getShippingPrice(shippingMethod, itemsTotal, settings, shippingCountry),
    [shippingMethod, itemsTotal, settings, shippingCountry],
  );
  // GLS to Slovensko has no COD (CZK-only COD agreement) — see gls.ts / checkout-schema.ts.
  const glsToSk = shippingCountry === "SK" && (shippingMethod === "GLS" || shippingMethod === "GLS_MISTO");
  // Osobní odběr is prepaid only (card / bank transfer): handing over goods and settling cash with a third party at the pickup shop was a hassle — see checkout-schema.ts.
  const pickupNoCod = shippingMethod === "OSOBNI_ODBER";
  const codAvailable = useMemo(
    () => canUseCod(itemsTotal, settings) && !glsToSk && !pickupNoCod,
    [itemsTotal, settings, glsToSk, pickupNoCod],
  );
  const codSurcharge = useMemo(
    () => getCodSurcharge(paymentMethod, settings),
    [paymentMethod, settings],
  );
  const pointsToRedeem = LOYALTY_PROGRAM_ENABLED && useLoyaltyPoints ? (loyalty?.maxRedeemable ?? 0) : 0;
  // A free-shipping coupon (loyalty reward) zeroes the shipping price — re-checked server-side in createOrder().
  const shippingCharged = coupon?.freeShipping ? 0 : shippingPrice;
  const total = itemsTotal + shippingCharged + codSurcharge - (coupon?.discountAmount ?? 0) - pointsToRedeem;

  // Every DB price is CZK — a Slovak card charged in CZK eats the bank's own
  // conversion fee on top of ours, so once Slovensko is picked, everything
  // shown here (and the actual Stripe charge — see src/app/api/orders/route.ts)
  // switches to EUR at the admin-configured rate instead.
  const price = (czk: number) =>
    shippingCountry === "SK" ? formatEur(czk, settings.czkToEurRate) : formatPrice(czk);

  // Above the free-shipping threshold COD stops being offered — if the cart
  // grows past it while COD is already selected (e.g. visitor goes back and
  // adds more), fall back to bank transfer rather than leave a now-invalid
  // choice selected.
  const cartProductKey = items.map((i) => i.productId).sort().join(",");
  useEffect(() => {
    if (!cartProductKey) {
      setGiftEligible(false);
      return;
    }
    let cancelled = false;
    fetch("/api/checkout/gift-sticker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds: cartProductKey.split(",") }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        setGiftEligible(Boolean(d.eligible));
        if (!d.eligible) setGiftSticker(false);
      })
      .catch(() => {
        if (!cancelled) setGiftEligible(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cartProductKey]);

  useEffect(() => {
    if (paymentMethod === "CASH_ON_DELIVERY" && !codAvailable) {
      setPaymentMethod("BANK_TRANSFER");
    }
  }, [paymentMethod, codAvailable]);

  // Zásilkovna (pickup point or home delivery) and GLS (courier or ParcelShop)
  // reach Slovensko — switching to Slovensko forces one of those methods,
  // mirroring the COD fallback above. Only resets away from a method that
  // isn't offered there (e.g. osobní odběr, left over from a Česko
  // selection); picking any allowed SK method must not be reverted.
  useEffect(() => {
    if (
      shippingCountry === "SK" &&
      shippingMethod !== "ZASILKOVNA" &&
      shippingMethod !== "ZASILKOVNA_HD" &&
      shippingMethod !== "GLS" &&
      shippingMethod !== "GLS_MISTO"
    ) {
      setShippingMethod("GLS_MISTO");
      setPickupPoint(null);
    }
  }, [shippingCountry, shippingMethod]);

  // Mirror image of the effect above: ZASILKOVNA_HD only exists for
  // Slovensko (see checkout-schema.ts), so leaving SK with it still selected
  // must fall back to a real Česko method instead of leaving shippingMethod
  // on a value none of the visible radios matches (no option shown as
  // checked, yet the stale method's SK price kept being charged underneath).
  useEffect(() => {
    if (shippingCountry === "CZ" && shippingMethod === "ZASILKOVNA_HD") {
      setShippingMethod("GLS_MISTO");
      setPickupPoint(null);
    }
  }, [shippingCountry, shippingMethod]);

  const usesPickupPoint =
    shippingMethod === "ZASILKOVNA" || shippingMethod === "BALIKOVNA" || shippingMethod === "GLS_MISTO";
  const isPersonalPickup = shippingMethod === "OSOBNI_ODBER";

  // GLS (box / ParcelShop) refuses a non-CZ/SK recipient phone, so stop it here rather than at label time (see lib/phone.ts).
  const glsPhoneIssue = glsPhoneProblem(phone, shippingMethod, shippingCountry);

  const contactDone = Boolean(
    email.trim() &&
      phone.trim() &&
      firstName.trim() &&
      lastName.trim() &&
      (!isCompany || (companyName.trim() && ico.trim())),
  );

  // Once contact details are filled in but before the order is actually
  // submitted, debounce-capture a snapshot so a daily job can send one
  // polite "did you forget something?" reminder if they never come back
  // (src/lib/marketing/abandoned-checkout.ts). Also fires via sendBeacon on
  // pagehide so closing the tab right after typing still gets captured
  // without waiting out the debounce.
  const abandonedPayloadRef = useRef<{
    email: string;
    firstName: string;
    phone: string;
    cartSnapshot: typeof items;
  } | null>(null);
  // Set true the moment an order actually goes through (handleSubmit,
  // below) — window.location.href on success still fires pagehide, so
  // without this the sendBeacon fallback captured a "still checking out"
  // snapshot for an order that had, half a second earlier, already been
  // placed. A real customer got a "did you forget your order?" email for an
  // order she'd already received (capturedAt trailed order.createdAt by
  // 0.6s) — this stops the false capture at the source; the server-side
  // buffer in runAbandonedCheckoutRecovery is the backstop if this is ever
  // bypassed some other way.
  const orderPlacedRef = useRef(false);
  useEffect(() => {
    if (orderPlacedRef.current || !contactDone || items.length === 0) return;
    const payload = { email: email.trim(), firstName: firstName.trim(), phone: phone.trim(), cartSnapshot: items };
    abandonedPayloadRef.current = payload;
    const timer = setTimeout(() => {
      if (orderPlacedRef.current) return;
      fetch("/api/checkout/capture-abandoned", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {
        // Best-effort — a failed capture just means no reminder gets sent, nothing user-facing breaks.
      });
    }, 2000);
    return () => clearTimeout(timer);
  }, [contactDone, email, firstName, phone, items]);

  // Debounced points-balance lookup, keyed by email like the abandoned-cart
  // capture above — works for guests too (not just logged-in customers),
  // since the ledger in src/lib/loyalty.ts is keyed by email, not
  // customerId (same reasoning as the second-order discount email: most
  // checkouts here are guests, so an account-only lookup would reach almost
  // nobody). Re-fires when the coupon changes too, since the eligible total
  // (net of any coupon discount) affects the redemption cap.
  const eligibleTotal = itemsTotal - (coupon?.discountAmount ?? 0);
  useEffect(() => {
    if (!LOYALTY_PROGRAM_ENABLED || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      setLoyalty(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch("/api/loyalty/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), itemsTotal: eligibleTotal }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) setLoyalty(data);
        })
        .catch(() => {
          // Best-effort — a failed lookup just means no points offered this time.
        });
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email, eligibleTotal]);

  useEffect(() => {
    const onPageHide = () => {
      if (orderPlacedRef.current) return;
      const payload = abandonedPayloadRef.current;
      if (!payload) return;
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      navigator.sendBeacon("/api/checkout/capture-abandoned", blob);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);
  const shippingDone =
    contactDone &&
    (isPersonalPickup
      ? true
      : usesPickupPoint
        ? Boolean(pickupPoint)
        : Boolean(street.trim() && city.trim() && postalCode.trim()));
  // Payment always has a pre-selected default, so it only counts as "reached"
  // once the earlier steps are actually filled in — otherwise it'd show as
  // done before the visitor has typed anything.
  const steps = [
    { label: tr("Kontakt"), done: contactDone },
    { label: tr("Doprava"), done: shippingDone },
    { label: tr("Platba"), done: shippingDone },
    { label: tr("Hotovo"), done: false },
  ];

  // Stored cart not read yet (localStorage) — hold the space instead of flashing "empty cart" and shifting the footer.
  if (!hydrated) {
    return <main className="mx-auto min-h-[85svh] w-full max-w-4xl flex-1 px-4 py-10" aria-busy="true" />;
  }

  if (items.length === 0) {
    return (
      <main className="mx-auto flex min-h-[85svh] w-full max-w-3xl flex-1 flex-col items-center gap-4 px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-ink">{tr("Košík je prázdný")}</h1>
        <Link href="/" className="rounded-sm bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent">
          {tr("Zpět na výběr produktů")}
        </Link>
      </main>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (glsPhoneIssue) {
      setError(tr(glsPhoneIssue));
      return;
    }
    setSubmitting(true);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          phone,
          firstName,
          lastName,
          isCompany,
          companyName: isCompany ? companyName : undefined,
          ico: isCompany ? ico : undefined,
          dic: isCompany ? dic : undefined,
          shippingMethod,
          shippingCountry,
          paymentMethod,
          pickupPointId: usesPickupPoint ? pickupPoint?.id : undefined,
          pickupPointName: usesPickupPoint ? pickupPoint?.name : undefined,
          // GLS_MISTO's address fields come from the picked point (GLS's
          // PSD service needs the pickup point's own address, not the
          // customer's — see gls.ts), everyone else follows the usual rule.
          shippingStreet:
            shippingMethod === "GLS_MISTO"
              ? pickupPoint?.street
              : !usesPickupPoint && !isPersonalPickup
                ? street
                : undefined,
          shippingCity:
            shippingMethod === "GLS_MISTO"
              ? pickupPoint?.city
              : !usesPickupPoint && !isPersonalPickup
                ? city
                : undefined,
          shippingPostalCode:
            shippingMethod === "GLS_MISTO"
              ? pickupPoint?.zip
              : !usesPickupPoint && !isPersonalPickup
                ? postalCode
                : undefined,
          items: items.map((i) => ({ productId: i.productId, qty: i.qty })),
          marketingConsent: Boolean(consent?.marketing),
          newsletterOptIn,
          couponCode: coupon?.code,
          giftProductId: giftProductId ?? undefined,
          pointsToRedeem,
          customerNote: customerNote.trim() || undefined,
          giftSticker: giftEligible && giftSticker,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(tr(data.error ?? "Objednávku se nepodařilo odeslat."));
        setSubmitting(false);
        return;
      }

      orderPlacedRef.current = true;
      clear();
      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
      } else {
        // Full navigation (not router.push) so the browser actually hits the
        // Route Handler and picks up the HttpOnly access cookie it sets —
        // keeps the token out of the URL bar/history, see that route's comment.
        window.location.href = `/api/orders/${data.orderNumber}/access?token=${data.accessToken}`;
      }
    } catch {
      setError(tr("Objednávku se nepodařilo odeslat, zkuste to prosím znovu."));
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[85svh] w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-10 md:flex-row">
      <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink">{tr("Pokladna")}</h1>

        <CheckoutSteps steps={steps} />

        {customer && (
          <div className="flex items-center justify-between rounded-sm border border-line bg-line/20 px-3 py-2 text-sm text-ink">
            <span>
              {tr("Přihlášen jako")} <strong>{customer.email}</strong>
            </span>
            <CustomerLogoutButton />
          </div>
        )}

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold text-ink">{tr("Kontaktní údaje")}</legend>
          <input
            required
            type="email"
            name="email"
            autoComplete="email"
            placeholder={tr("E-mail")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-sm border border-line px-3 py-2 text-sm text-ink"
          />
          <input
            required
            type="tel"
            name="tel"
            autoComplete="tel"
            placeholder={`${tr("Telefon")} ${shippingCountry === "SK" ? "+421 900 000 000" : "+420 600 000 000"}`}
            aria-label={tr("Telefon")}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-sm border border-line px-3 py-2 text-sm text-ink"
          />
          {glsPhoneIssue ? (
            <p role="alert" className="-mt-1 text-xs text-red-700">
              {tr(glsPhoneIssue)}
            </p>
          ) : null}
          <div className="flex gap-3">
            <input
              required
              name="given-name"
              autoComplete="given-name"
              placeholder={tr("Jméno")}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
            />
            <input
              required
              name="family-name"
              autoComplete="family-name"
              placeholder={tr("Příjmení")}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
            />
          </div>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={newsletterOptIn}
              onChange={(e) => setNewsletterOptIn(e.target.checked)}
              className="mt-0.5 accent-accent"
            />
            {tr("Chci dostávat novinky a slevy e-mailem")}
          </label>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={isCompany}
              onChange={(e) => setIsCompany(e.target.checked)}
              className="mt-0.5 accent-accent"
            />
            {tr("Nakupuji na firmu")}
          </label>
          {isCompany && (
            <div className="flex flex-col gap-3 border-l-2 border-line pl-3">
              <input
                required
                name="organization"
                autoComplete="organization"
                placeholder={tr("Název firmy")}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="rounded-sm border border-line px-3 py-2 text-sm text-ink"
              />
              <div className="flex gap-3">
                <input
                  required
                  placeholder={tr("IČO")}
                  value={ico}
                  onChange={(e) => setIco(e.target.value)}
                  className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
                />
                <input
                  placeholder={tr("DIČ (nepovinné)")}
                  value={dic}
                  onChange={(e) => setDic(e.target.value)}
                  className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
                />
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">{tr("Doprava")}</legend>

          <div className="mb-1 flex gap-3 text-sm text-ink">
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="shippingCountry"
                checked={shippingCountry === "CZ"}
                onChange={() => setShippingCountry("CZ")}
                className="accent-accent"
              />
              {tr("Česko")}
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="shippingCountry"
                checked={shippingCountry === "SK"}
                onChange={() => setShippingCountry("SK")}
                className="accent-accent"
              />
              {tr("Slovensko")}
            </label>
          </div>

          {(Object.keys(SHIPPING_LABELS) as ShippingMethod[])
            // DPD retired 2026-09-04 — no API integration, and GLS now
            // covers the same "kurýr k adrese" use case with real label
            // creation + tracking, so DPD is dropped from checkout entirely
            // (existing DPD orders are untouched, only new ones can't pick it).
            .filter((method) => method !== "DPD")
            // PPL temporarily paused 2026-09-04 — no signed contract with
            // PPL yet. Remove this filter (and the matching one in
            // checkout-schema.ts) once the contract is in place.
            .filter((method) => method !== "PPL")
            // Balíkovna retired 2026-09-08 — consolidating onto fewer
            // carriers (Zásilkovna + GLS) to build volume for better
            // negotiated rates; see the matching block in checkout-schema.ts.
            .filter((method) => method !== "BALIKOVNA")
            // ZASILKOVNA_HD ("Zásilkovna — na adresu") only has a confirmed
            // SK price so far (see checkout-schema.ts) — hide it under Česko
            // instead of letting the customer pick it and then hit that
            // schema's rejection message at submit time.
            .filter((method) => shippingCountry === "SK" || method !== "ZASILKOVNA_HD")
            // Zásilkovna (both variants) and GLS (courier + ParcelShop, since
            // 2026-10-05) reach Slovensko — everything else (osobní odběr, …) is CZ-only.
            .filter(
              (method) =>
                shippingCountry !== "SK" ||
                method === "ZASILKOVNA" ||
                method === "ZASILKOVNA_HD" ||
                method === "GLS" ||
                method === "GLS_MISTO",
            )
            // Česko: Zásilkovna is listed first among the pickup-point carriers —
            // a condition of the Zásilkovna campaign price list (ID 964365, accepted
            // 2026-10-15: "první dopravce v nabídce doručení do boxů / výdejních
            // míst"). GLS ParcelShop stays preselected (it costs us less per parcel,
            // see shippingCost* in settings), so only the ORDER changes, not the
            // default. Slovensko keeps GLS ParcelShop first (the campaign is CZ-only).
            .sort((a, b) => {
              const first = shippingCountry === "SK" ? "GLS_MISTO" : "ZASILKOVNA";
              const second = shippingCountry === "SK" ? "ZASILKOVNA" : "GLS_MISTO";
              const rank = (m: ShippingMethod) => (m === first ? 0 : m === second ? 1 : 2);
              return rank(a) - rank(b);
            })
            .map((method) => (
              <label key={method} className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === method}
                  onChange={() => {
                    setShippingMethod(method);
                    // Point IDs are method-specific (Zásilkovna's widget ID vs.
                    // a Balíkovna address string) — carrying a stale selection
                    // across a method switch would submit it under the wrong method.
                    setPickupPoint(null);
                  }}
                  className="accent-accent"
                />
                <ShippingIcon method={method} />
                {tr(SHIPPING_LABELS[method])} —{" "}
                {method === "OSOBNI_ODBER" || itemsTotal >= settings.freeShippingThreshold
                  ? tr("zdarma")
                  : price(getShippingPrice(method, itemsTotal, settings, shippingCountry))}
              </label>
            ))}

          {shippingMethod === "ZASILKOVNA" ? (
            <div className="pt-2">
              <ZasilkovnaPicker
                selectedPointName={pickupPoint?.name ?? null}
                onSelect={setPickupPoint}
                country={shippingCountry === "SK" ? "sk" : "cz"}
              />
            </div>
          ) : shippingMethod === "BALIKOVNA" ? (
            <div className="pt-2">
              <BalikovnaPicker
                selectedPointName={pickupPoint?.name ?? null}
                onSelect={setPickupPoint}
              />
            </div>
          ) : shippingMethod === "GLS_MISTO" ? (
            <div className="pt-2">
              <GlsPickupPointPicker
                country={shippingCountry}
                selectedPointName={pickupPoint?.name ?? null}
                onSelect={setPickupPoint}
              />
            </div>
          ) : isPersonalPickup ? (
            <p className="rounded-sm bg-line/30 p-3 text-sm text-ink/80">
              {tr("Zboží si vyzvednete osobně na adrese")} <strong>{PERSONAL_PICKUP_ADDRESS}</strong> —{" "}
              {tr("po vyřízení objednávky vás budeme kontaktovat na dohodnutí termínu.")}
            </p>
          ) : (
            <div className="flex flex-col gap-2 pt-2">
              <input
                required
                name="street-address"
                autoComplete="street-address"
                placeholder={tr("Ulice a číslo popisné")}
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="rounded-sm border border-line px-3 py-2 text-sm text-ink"
              />
              <div className="flex gap-3">
                <input
                  required
                  name="address-level2"
                  autoComplete="address-level2"
                  placeholder={tr("Město")}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
                />
                <input
                  required
                  name="postal-code"
                  autoComplete="postal-code"
                  placeholder={tr("PSČ")}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full rounded-sm border border-line px-3 py-2 text-sm text-ink"
                />
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">{tr("Platba")}</legend>
          {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map((method) => {
            const disabled = method === "CASH_ON_DELIVERY" && !codAvailable;
            return (
              <label
                key={method}
                className={`flex items-center gap-2 text-sm ${disabled ? "text-accent-2" : "text-ink"}`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === method}
                  disabled={disabled}
                  onChange={() => setPaymentMethod(method)}
                  className="accent-accent"
                />
                {tr(PAYMENT_LABELS[method])}
                {method === "CASH_ON_DELIVERY" &&
                  (disabled
                    ? pickupNoCod
                      ? ` (${tr("není dostupná u osobního odběru")})`
                      : glsToSk
                      ? ` (${tr("není dostupná u GLS na Slovensko")})`
                      : ` (${tr("nedostupné nad")} ${price(settings.freeShippingThreshold)})`
                    : settings.codSurcharge > 0
                      ? ` (+${price(settings.codSurcharge)})`
                      : "")}
              </label>
            );
          })}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">{tr("Slevový kód")}</legend>
          <CouponField onApplied={setCoupon} />
        </fieldset>

        {LOYALTY_PROGRAM_ENABLED && loyalty && loyalty.balance > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-ink">Věrnostní body</legend>
            {loyalty.maxRedeemable > 0 ? (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={useLoyaltyPoints}
                  onChange={(e) => setUseLoyaltyPoints(e.target.checked)}
                  className="accent-accent"
                />
                Uplatnit {loyalty.maxRedeemable} bodů (−{price(loyalty.maxRedeemable)}) — máte celkem{" "}
                {loyalty.balance} bodů
              </label>
            ) : (
              <p className="text-sm text-accent-2">
                Máte {loyalty.balance} bodů, ale tuto objednávku jimi nelze uplatnit (minimální
                hodnota objednávky pro uplatnění je {price(settings.loyaltyMinOrderValue)}).
              </p>
            )}
          </fieldset>
        )}

        <GiftPicker unlocked={coupon?.grantsGift ?? false} onlyProductId={coupon?.giftProductId} />

        {giftEligible && (
          <label className="flex items-start gap-2 rounded-sm border border-line bg-line/20 px-3 py-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={giftSticker}
              onChange={(e) => setGiftSticker(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold">🎁 {tr("Kupuji jako dárek")}</span>
              <span className="mt-0.5 block text-accent-2">
                {tr("Na obal balíčku vám zdarma nalepíme štítek s vaším přáním. Text přání napište do poznámky níže, třeba „Všechno nejlepší! Od tety“.")}
              </span>
            </span>
          </label>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-semibold text-ink">
            {giftEligible && giftSticker ? tr("Poznámka a text přání na štítek") : tr("Poznámka k objednávce")}
          </legend>
          <textarea
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={
              giftEligible && giftSticker
                ? tr("Např. Všechno nejlepší! Od tety")
                : tr("Např. odešlete prosím později, poznámka k doručení…")
            }
            className="rounded-sm border border-line px-3 py-2 text-sm text-ink"
          />
        </fieldset>

        {error && <p className="text-sm text-red-600">{error}</p>}

        {/* The submit button below silently disables itself when a
            pickup-point delivery method is chosen but no point was ever
            picked — confirmed via a real Clarity session recording as a
            dead-click pattern: the customer reaches the bottom of checkout,
            clicks a plain greyed-out button with no explanation, and gives
            up. This makes the reason visible right next to the button. */}
        {usesPickupPoint && !pickupPoint && (
          <p className="text-sm text-red-600">
            {tr("Vyberte prosím výdejní místo výše, abyste mohli dokončit objednávku.")}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <TrustBadges />
          <PaymentIcons />
        </div>

        <button
          type="submit"
          disabled={submitting || (usesPickupPoint && !pickupPoint)}
          className="rounded-sm bg-ink px-5 py-3 text-sm font-semibold text-white hover:bg-accent disabled:cursor-not-allowed disabled:bg-line disabled:text-accent-2"
        >
          {submitting ? tr("Odesílám…") : `${tr("Závazně objednat")} — ${price(total)}`}
        </button>
      </form>

      <aside className="w-full shrink-0 md:w-72">
        <h2 className="mb-3 text-sm font-semibold text-ink">{tr("Souhrn objednávky")}</h2>
        <ul className="flex flex-col gap-2 text-sm text-ink">
          {items.map((item) => (
            <li key={item.productId} className="flex justify-between">
              <span>
                {item.name} × {item.qty}
              </span>
              <span>{price(item.price * item.qty)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-col gap-1 border-t border-line pt-3 text-sm text-ink">
          <div className="flex justify-between">
            <span>{tr("Zboží")}</span>
            <span>{price(itemsTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>{tr("Doprava")}</span>
            <span>{shippingCharged === 0 ? tr("zdarma") : price(shippingCharged)}</span>
          </div>
          {codSurcharge > 0 && (
            <div className="flex justify-between">
              <span>{tr("Příplatek za dobírku")}</span>
              <span>{price(codSurcharge)}</span>
            </div>
          )}
          {coupon && coupon.discountAmount > 0 && (
            <div className="flex justify-between text-ok">
              <span>{tr("Sleva")} ({coupon.code})</span>
              <span>−{price(coupon.discountAmount)}</span>
            </div>
          )}
          {pointsToRedeem > 0 && (
            <div className="flex justify-between text-ok">
              <span>Věrnostní body</span>
              <span>−{price(pointsToRedeem)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <span>{tr("Celkem")}</span>
            <span className="text-accent">{price(total)}</span>
          </div>
          {settings.loyaltyEarnPercent > 0 && (
            <p className="mt-1 rounded-sm bg-ok/10 px-3 py-2 text-xs text-ink">
              {customer
                ? tr("Za tuto objednávku získáte {n} bodů do věrnostního programu.", {
                    n: Math.max(0, Math.floor(((itemsTotal - (coupon?.discountAmount ?? 0)) * settings.loyaltyEarnPercent) / 100)),
                  })
                : tr("Se zákaznickým účtem byste za tuto objednávku získali {n} bodů na dárky. Účet si můžete vytvořit po objednávce.", {
                    n: Math.max(0, Math.floor(((itemsTotal - (coupon?.discountAmount ?? 0)) * settings.loyaltyEarnPercent) / 100)),
                  })}
            </p>
          )}
        </div>
      </aside>
    </main>
  );
}
