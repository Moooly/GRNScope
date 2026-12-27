import { forwardUpload } from "../../../_lib/forwardUpload";

export async function POST(request: Request, { params }: RouteContext<"/api/projects/[projectId]/upload-and-start">) {
  const { projectId } = await params;
  return forwardUpload(request, `/api/projects/${encodeURIComponent(projectId)}/upload-and-start`);
}
