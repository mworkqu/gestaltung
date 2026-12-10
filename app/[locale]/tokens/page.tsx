import { redirect } from "next/navigation";

// The token shop is gone from customer screens (owner, Dec 2026: no credits,
// tokens or coins). Old links land on /pricing. The billing API and the
// allowance logic behind it (app/api/billing, lib/billing) are unchanged.

export default async function TokensPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/pricing`);
}
