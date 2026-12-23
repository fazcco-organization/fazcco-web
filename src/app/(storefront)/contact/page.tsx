import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import PendingForm from "@/components/shared/pending-form";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/fields";

export const metadata: Metadata = { title: "Contact us", description: "Questions about FAZCCO products or your order? Send us a message.", alternates: { canonical: "/contact" } };

export default function ContactPage() {
  return (
    <PageFrame eyebrow="Contact" title="We'd love to hear from you" narrow intro={<p>Questions about a product, your routine or an order? Send us a message and we&apos;ll reply by email.</p>}>
      <PendingForm className="mt-8 grid gap-4" notice="Messages can't be sent from this form yet. Nothing was sent.">
        <TextField id="name" label="Name" autoComplete="name" required />
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" required />
        <TextField id="orderNumber" label="Order number" autoComplete="off" hint="Include this if your message is about an order." />
        <TextAreaField id="message" label="Message" required minLength={10} maxLength={2000} />
        <Button type="submit" className="w-full sm:w-auto sm:justify-self-start">Send message</Button>
      </PendingForm>
    </PageFrame>
  );
}
