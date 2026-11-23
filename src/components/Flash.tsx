import { CircleAlert, CircleCheck } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";

/** Result of the last action, carried in the URL (?ok= / ?error=) after a redirect. */
export function Flash({ ok, error }: { ok?: string | string[]; error?: string | string[] }) {
  const okMsg = Array.isArray(ok) ? ok[0] : ok;
  const errMsg = Array.isArray(error) ? error[0] : error;
  if (!okMsg && !errMsg) return null;
  return (
    <Alert variant={errMsg ? "destructive" : "success"} role={errMsg ? "alert" : "status"} className="mb-4">
      {errMsg ? <CircleAlert /> : <CircleCheck />}
      <AlertTitle className="font-medium">{errMsg ?? okMsg}</AlertTitle>
    </Alert>
  );
}

export type FlashParams = Promise<{ ok?: string | string[]; error?: string | string[] }>;
