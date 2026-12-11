import { redirect } from "next/navigation";

export default function Beneficiaries() {
  redirect("/destinations?tab=beneficiaries");
}
