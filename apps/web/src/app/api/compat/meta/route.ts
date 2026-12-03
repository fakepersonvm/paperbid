// Graph root (POST https://graph.facebook.com with batch=...): Graph batch requests sent without a
// version in the path. Same handler as /api/compat/meta/{version}/... OWNER: api-compat.
import { preflight } from "../../v1/_lib/local";
import { GET as versionedGet, POST as versionedPost } from "./[version]/[[...path]]/route";

const root = { params: Promise.resolve({ version: "", path: [] as string[] }) };

export const GET = (req: Request) => versionedGet(req, root);
export const POST = (req: Request) => versionedPost(req, root);
export const OPTIONS = preflight;
