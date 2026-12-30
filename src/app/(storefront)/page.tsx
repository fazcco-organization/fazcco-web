import HomeSectionsRenderer from "@/features/cms/components/home-sections-renderer";
import { getHomeSections } from "@/features/cms/site-config-service";
import { getFeaturedProducts } from "@/features/products/queries";

export default async function HomePage() {
  const homeConfig = await getHomeSections();
  const recommended = homeConfig.sections.find((s) => s.type === "recommended");
  const maxItems = recommended?.type === "recommended" ? recommended.maxItems : 8;
  const featured = await getFeaturedProducts(maxItems);

  return <HomeSectionsRenderer sections={homeConfig.sections} featured={featured} />;
}
