import { Redirect } from "expo-router";
import { useSession } from "@/state/session";

/** Single entry point: decides where the person belongs right now. */
export default function Index() {
  const status = useSession((s) => s.status);
  const me = useSession((s) => s.me);
  const roleChosen = useSession((s) => s.roleChosen);

  if (status === "signedOut" || status === "booting" || !me) return <Redirect href="/guest-book" />;
  if (!me.consentAcceptedAt) return <Redirect href="/consent" />;
  if (!roleChosen) return <Redirect href="/choose-role" />;
  return <Redirect href={me.activeRole === "doctor" ? "/schedule" : "/home"} />;
}
