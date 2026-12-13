// Cloudflare Pages Function: every request to /api/chain/* of the hosted app.
// The work is in server/chainProxy.ts, which says what is forwarded and why.
// The Demeter key is the project's secret DEMETER_API_KEY, which its owner
// sets with `wrangler pages secret put`: it is in no file of this repository
// and never reaches the page.

import { proxyChain } from "../../../server/chainProxy";

type Context = {
  request: Request;
  env: { DEMETER_API_KEY?: string };
};

export const onRequest = ({ request, env }: Context): Promise<Response> =>
  proxyChain(request, (env.DEMETER_API_KEY ?? "").trim(), (url, init) => fetch(url, init));
