export function Flash({ ok, error }: { ok?: string | string[]; error?: string | string[] }) {
  const okMsg = Array.isArray(ok) ? ok[0] : ok;
  const errMsg = Array.isArray(error) ? error[0] : error;
  if (!okMsg && !errMsg) return null;
  return (
    <div
      role={errMsg ? "alert" : "status"}
      className={
        "mb-4 rounded-md border-2 px-4 py-3 font-medium " +
        (errMsg ? "border-azalea bg-azalea/5 text-azalea" : "border-lawn bg-lawn/5 text-lawn")
      }
    >
      {errMsg ?? okMsg}
    </div>
  );
}

export type FlashParams = Promise<{ ok?: string | string[]; error?: string | string[] }>;
