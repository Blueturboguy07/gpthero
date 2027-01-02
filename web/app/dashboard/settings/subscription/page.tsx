import { SubscriptionSettings } from "@/components/dashboard/settings-subscription";
import { isHosted } from "@/lib/publik/hosted";

export const metadata = { title: isHosted() ? "Balance and plan" : "Free and open source" };

export default function Page() {
  return <SubscriptionSettings />;
}
