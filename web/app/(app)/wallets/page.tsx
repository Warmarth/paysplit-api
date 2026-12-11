import { redirect } from "next/navigation";

export default function Wallets() {
  redirect("/destinations?tab=wallets");
}
