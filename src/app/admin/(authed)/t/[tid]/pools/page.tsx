import { redirect } from "next/navigation";

/** Pools and brackets are set up inside each stage of the Tournament Builder now. */
export default async function Moved({ params }: { params: Promise<{ tid: string }> }) {
  redirect(`/admin/t/${(await params).tid}/format`);
}
