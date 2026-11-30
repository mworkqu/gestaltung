/**
 * "Is this project's report paid?" — one read of the caller's own payments
 * (RLS: a customer sees only their rows, a super_admin all). Works in the
 * browser and on the server. Before migration 0117 no 'report' payment can
 * exist, so the answer is simply no.
 */

type Reader = {
  from: (table: "payments") => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          limit: (n: number) => PromiseLike<{ data: unknown; error: unknown }>;
        };
      };
    };
  };
};

/** payments.product for a project's report (also what payment_create_report writes). */
export const reportProduct = (projectId: string) => `report:${projectId}`;

export async function reportPaid(db: unknown, projectId: string | null | undefined): Promise<boolean> {
  if (!projectId) return false;
  try {
    const { data, error } = await (db as Reader).from("payments").select("id").eq("product", reportProduct(projectId)).eq("status", "approved").limit(1);
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}
