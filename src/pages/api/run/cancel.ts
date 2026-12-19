import type { APIRoute } from "astro";
import { agentStub } from "../../../agent/scheduler";

export const POST: APIRoute = async ({ redirect, request }) => {
  await agentStub().cancel();
  return redirect(request.headers.get("referer") ?? "/runs", 303);
};
