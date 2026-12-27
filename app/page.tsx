import { AuthForm } from "@/components/auth-form";
import { Genie } from "@/components/genie";
import { AREAS } from "@/lib/geo";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await currentUser();
  const areas = Object.fromEntries(Object.entries(AREAS).map(([city, a]) => [city, Object.keys(a)]));
  if (!user) return <AuthForm areas={areas} />;
  const { diet, allergens, budget, city, address, email } = user;
  return <Genie areas={areas} user={{ diet, allergens, budget, city, address, email }} />;
}
