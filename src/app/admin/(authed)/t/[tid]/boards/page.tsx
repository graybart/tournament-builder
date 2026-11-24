import { redirect } from "next/navigation";

/** The Boards tab moved into Advanced Features. */
export default async function BoardsPage({ params }: { params: Promise<{ tid: string }> }) {
  redirect(`/admin/t/${(await params).tid}/advanced`);
}
