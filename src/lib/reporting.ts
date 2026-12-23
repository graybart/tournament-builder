import type { ReportingMode, ReportingSettings } from "@/engine/types";

export interface Reporting {
  mode: ReportingMode;
  scorerApproval: boolean;
  passwordApproval: boolean;
  linkApproval: boolean;
  linkPassword: boolean;
}

/** A tournament's score-reporting setup, reading settings saved before there were modes. */
export function reportingOf(r: ReportingSettings | undefined): Reporting {
  const legacy = !r?.mode;
  const mode: ReportingMode = r?.mode ?? (r?.links ? "links" : r?.password ? "password" : "scorers");
  const old = legacy && !!r?.approval;
  return {
    mode,
    scorerApproval: r?.scorerApproval ?? old,
    passwordApproval: r?.passwordApproval ?? old,
    linkApproval: r?.linkApproval ?? old,
    linkPassword: !!r?.linkPassword,
  };
}

export const MODE_LABEL: Record<ReportingMode, string> = {
  scorers: "Admins and scorer accounts",
  password: "Anyone with the scoring password",
  links: "Per-match QR links",
};
