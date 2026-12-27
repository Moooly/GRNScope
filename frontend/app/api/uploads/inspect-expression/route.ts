import { forwardUpload } from "../../_lib/forwardUpload";

export function POST(request: Request) {
  return forwardUpload(request, "/api/uploads/inspect-expression");
}
