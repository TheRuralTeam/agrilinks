import { handleCors, jsonResponse } from "../_shared/http.ts";

Deno.serve((request: Request) => {
  const cors = handleCors(request);
  if (cors) return cors;

  return jsonResponse({
    error: "Automatic marketplace payments are disabled; use an authorized recipient and manual bank reconciliation",
  }, 409);
});
