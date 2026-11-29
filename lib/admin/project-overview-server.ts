// Reads for the admin's one-page project view (/dashboard/projects/<id>).
// Server-only; the page has already proved the caller is a super_admin. The
// service client is preferred because several of these tables (idea_sessions,
// cad_generations, project_events) have owner-only policies with no admin
// clause; without the key the admin's own session reads what RLS allows.
// Every statement here is a select: nothing in this module writes.

import type { DbClient } from "@/lib/supabase/db";
import { CAD_BUCKET } from "@/lib/design/constants";
import type { Locale } from "@/lib/locale";
import { PROJECT_IMAGE_BUCKET } from "@/lib/projects/constants";
import { previewUrls } from "@/lib/studio/server/preview-url";

import { buildProjectOverview, type OverviewCadRun, type OverviewInquiry, type OverviewProject, type ProjectOverview } from "./project-overview";

const PROJECT_COLUMNS =
  "id,user_id,name,notes,brief,stage,status,build_route,is_test,contact_email,created_at,updated_at,studio,bom,netlist,firmware";

type ProjectRow = OverviewProject & {
  id: string;
  user_id: string;
  name: string | null;
  is_test: boolean | null;
  contact_email: string | null;
  created_at: string;
  updated_at: string;
};

export type ProjectOverviewPage = {
  project: { id: string; name: string; isTest: boolean; createdAt: string; updatedAt: string; lastActivity: string };
  owner: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    anonymous: boolean;
    lastSignInAt: string | null;
    otherProjects: number;
  };
  overview: ProjectOverview;
  /** previewPath → signed picture URL (one hour). */
  pictures: Map<string, string>;
  /** What the client attached: pictures and sketches, then design files. `url` is a one-hour link (null when it could not be made). */
  attachments: ProjectAttachment[];
  /** Short notes the client typed beside their pictures. */
  clientNotes: string[];
  chatTurns: number;
  events: { type: string; at: string }[];
  aiRuns: { feature: string; outcome: string; error: string | null; at: string }[];
};

export type ProjectAttachment = { name: string; kind: "image" | "file"; url: string | null; at: string | null };

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

async function signed(read: DbClient, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  try {
    const { data } = await read.storage.from(bucket).createSignedUrls(paths, 3600);
    for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  } catch {
    // No link: the card still lists the file by name.
  }
  return out;
}

/** Everything the client attached to the project (project_blocks pictures, project_files design files). */
async function loadAttachments(read: DbClient, projectId: string) {
  const [blocks, files] = await Promise.all([
    read.from("project_blocks").select("type,content,storage_path,created_at").eq("project_id", projectId).order("position").limit(40),
    read.from("project_files").select("file_name,storage_path,uploaded_at").eq("project_id", projectId).order("uploaded_at").limit(40),
  ]);
  const blockRows = (blocks.data ?? []) as { type: string; content: string | null; storage_path: string | null; created_at: string }[];
  const fileRows = (files.data ?? []) as { file_name: string; storage_path: string; uploaded_at: string }[];
  const pictures = blockRows.filter((b) => b.storage_path);
  const [imageUrls, fileUrls] = await Promise.all([
    signed(read, PROJECT_IMAGE_BUCKET, pictures.map((b) => b.storage_path as string)),
    signed(read, CAD_BUCKET, fileRows.map((f) => f.storage_path)),
  ]);
  const attachments: ProjectAttachment[] = [
    ...pictures.map((b) => {
      const path = b.storage_path as string;
      return {
        name: path.split("/").pop() ?? path,
        kind: IMAGE_EXT.test(path) ? ("image" as const) : ("file" as const),
        url: imageUrls.get(path) ?? null,
        at: b.created_at,
      };
    }),
    ...fileRows.map((f) => ({ name: f.file_name, kind: "file" as const, url: fileUrls.get(f.storage_path) ?? null, at: f.uploaded_at })),
  ];
  const clientNotes = blockRows.map((b) => b.content?.trim() ?? "").filter((c) => c.length > 0);
  return { attachments, clientNotes };
}

/** The sign-in email lives in auth.users: only the service key reads it. */
async function authIdentity(service: DbClient | null, userId: string, fallbackEmail: string | null) {
  const none = { email: fallbackEmail, anonymous: false, lastSignInAt: null as string | null };
  if (!service) return none;
  const { data } = await service.auth.admin.getUserById(userId);
  if (!data?.user) return none;
  return {
    email: data.user.email ?? fallbackEmail,
    anonymous: Boolean((data.user as { is_anonymous?: boolean }).is_anonymous),
    lastSignInAt: data.user.last_sign_in_at ?? null,
  };
}

export async function loadProjectOverview(
  db: DbClient,
  service: DbClient | null,
  projectId: string,
  locale: Locale
): Promise<ProjectOverviewPage | null> {
  const read = service ?? db;
  const { data } = await read.from("projects").select<string, ProjectRow>(PROJECT_COLUMNS).eq("id", projectId).maybeSingle();
  if (!data) return null;
  const row = data;

  const [inquiries, cadRuns, session, events, runs, profile, siblings] = await Promise.all([
    read
      .from("inquiries")
      .select("id,name,phone,status,final_quote_qar,created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(10),
    read
      .from("cad_generations")
      .select("status,request,error,created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(10),
    read.from("idea_sessions").select("edit_turns").eq("project_id", projectId).maybeSingle(),
    read.from("project_events").select("type,created_at").eq("project_id", projectId).order("created_at", { ascending: false }).limit(40),
    read
      .from("analysis_runs")
      .select("feature,outcome,error,created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(20),
    read.from("profiles").select("id,full_name,phone").eq("id", row.user_id).maybeSingle(),
    read.from("projects").select("id", { count: "exact", head: true }).eq("user_id", row.user_id),
  ]);

  const [{ email, anonymous, lastSignInAt }, attached] = await Promise.all([
    authIdentity(service, row.user_id, row.contact_email ?? null),
    loadAttachments(read, projectId),
  ]);

  const inquiryRows = (inquiries.data ?? []) as OverviewInquiry[];
  const overview = buildProjectOverview(row, {
    inquiries: inquiryRows,
    cadRuns: (cadRuns.data ?? []) as OverviewCadRun[],
    locale,
  });
  const pictures = await previewUrls(read, overview.enclosure.designs.map((d) => d.previewPath));

  const eventRows = ((events.data ?? []) as { type: string; created_at: string }[]).map((e) => ({ type: e.type, at: e.created_at }));
  const lastActivity = [row.updated_at, eventRows[0]?.at].filter((v): v is string => !!v).sort().pop() ?? row.updated_at;
  const prof = profile.data as { full_name: string | null; phone: string | null } | null;

  return {
    project: {
      id: row.id,
      name: row.name?.trim() || "",
      isTest: row.is_test === true,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastActivity,
    },
    owner: {
      id: row.user_id,
      // A guest has no profile name: the name they left on a request is the next best.
      name: prof?.full_name?.trim() || inquiryRows.find((i) => i.name)?.name || null,
      email,
      phone: prof?.phone || inquiryRows.find((i) => i.phone)?.phone || null,
      anonymous,
      lastSignInAt,
      otherProjects: Math.max(0, (siblings.count ?? 1) - 1),
    },
    overview,
    pictures,
    attachments: attached.attachments,
    clientNotes: attached.clientNotes,
    chatTurns: (session.data as { edit_turns: number | null } | null)?.edit_turns ?? 0,
    events: eventRows,
    aiRuns: ((runs.data ?? []) as { feature: string; outcome: string; error: string | null; created_at: string }[]).map((r) => ({
      feature: r.feature,
      outcome: r.outcome,
      error: r.error,
      at: r.created_at,
    })),
  };
}
