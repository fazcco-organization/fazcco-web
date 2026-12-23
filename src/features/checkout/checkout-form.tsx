"use client";

import Link from "next/link";
import PendingForm from "@/components/shared/pending-form";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField, TextAreaField } from "@/components/ui/fields";
import Icon from "@/components/ui/icon";
import { INDIA_STATES } from "@/config/india-states";
import { useBag } from "@/features/cart/bag-context";
import { BagLines, BagPending, EmptyBag, OrderSummary } from "@/features/cart/bag-parts";

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-ink/20 pt-6">
      <legend className="float-left mb-5 flex w-full items-center gap-3 font-display text-2xl"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-olive text-sm text-white" aria-hidden="true">{n}</span>{title}</legend>
      <div className="clear-both grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export default function CheckoutForm() {
  const bag = useBag();
  if (!bag.hydrated) return <BagPending />;
  if (bag.lines.length === 0) return <EmptyBag />;

  return (
    <div className="mt-8 grid items-start gap-10 lg:grid-cols-[1.4fr_1fr] lg:gap-14">
      <PendingForm id="checkout-form" className="grid gap-8" notice="Online ordering isn't open yet, so no order was placed and nothing was charged.">
        <p className="text-sm">Checking out as a guest. Already have an account? <Link href="/login" className="font-semibold underline">Sign in</Link></p>

        <Section n={1} title="Contact">
          <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required hint="We'll send your order confirmation here." className="sm:col-span-2" />
          <TextField id="phone" label="Mobile number" type="tel" autoComplete="tel-national" inputMode="tel" required pattern="[0-9+\s\-]{10,15}" title="Enter a 10-digit mobile number" hint="For delivery updates." className="sm:col-span-2" />
        </Section>

        <Section n={2} title="Delivery address">
          <TextField id="fullName" label="Full name" autoComplete="name" required className="sm:col-span-2" />
          <TextField id="address1" label="Address line 1" autoComplete="address-line1" required className="sm:col-span-2" />
          <TextField id="address2" label="Address line 2" autoComplete="address-line2" className="sm:col-span-2" />
          <TextField id="city" label="City / town" autoComplete="address-level2" required />
          <TextField id="pincode" label="PIN code" autoComplete="postal-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} title="6-digit PIN code" />
          <SelectField id="state" label="State" autoComplete="address-level1" required defaultValue="" hint="Your state determines the shipping charge.">
            <option value="" disabled>Select state</option>
            {INDIA_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </SelectField>
          <TextField id="district" label="District" required autoComplete="off" />
          <TextAreaField id="notes" label="Delivery notes" rows={3} maxLength={300} className="sm:col-span-2" />
        </Section>

        <Section n={3} title="Discount code">
          <div className="flex gap-2 sm:col-span-2">
            <div className="min-w-0 flex-1"><TextField id="coupon" label="Coupon code" autoCapitalize="characters" autoComplete="off" /></div>
            <Button variant="outline" className="mt-[1.65rem]" type="button" disabled>Apply</Button>
          </div>
          <p className="text-sm sm:col-span-2">Coupons are checked on our server when you place your order.</p>
        </Section>

        <Section n={4} title="Payment">
          <label className="flex min-h-14 items-start gap-3 border border-olive bg-white/50 p-4 sm:col-span-2">
            <input type="radio" name="payment" value="razorpay" defaultChecked className="mt-1 size-5 accent-olive" />
            <span><span className="block font-semibold">Pay online</span><span className="block text-sm">UPI, cards and net banking, processed securely by Razorpay. You&apos;ll be redirected only after your order total is confirmed.</span></span>
          </label>
        </Section>

        <Button type="submit" className="w-full">Place order and pay <Icon name="arrow" /></Button>
        <p className="text-sm">By placing your order you agree to our <Link href="/terms" className="underline">terms</Link>, <Link href="/returns-refunds" className="underline">returns policy</Link> and <Link href="/privacy-policy" className="underline">privacy policy</Link>.</p>
      </PendingForm>

      <aside aria-label="Order summary" className="lg:sticky lg:top-6">
        <OrderSummary>
          <div className="mt-5 border-t border-ink/15 pt-5"><BagLines editable={false} /></div>
          <LinkButton href="/cart" variant="outline" className="mt-2 w-full">Edit bag</LinkButton>
        </OrderSummary>
      </aside>
    </div>
  );
}
