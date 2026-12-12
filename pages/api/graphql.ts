import { keystoneContext } from '../../features/keystone/context'
import { createYoga } from "graphql-yoga";
import processRequest from "graphql-upload/processRequest.js";
import { type NextApiRequest, type NextApiResponse } from 'next'
import { useMcpScopeGuard } from '../../features/keystone/mcp-oauth/guard'

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Card payments whose shopper closed the tab become orders here: at most once a minute, never awaited.
  void import("../../features/keystone/checkout/reconcile-card-payments")
    .then(({ reconcileOpenCardPayments }) => reconcileOpenCardPayments(keystoneContext.sudo()))
    .catch(() => undefined);
  const contentType = req.headers["content-type"];
  if (contentType?.startsWith("multipart/form-data")) {
    req.body = await processRequest(req, res);
  }

  return createYoga<{ req: NextApiRequest; res: NextApiResponse }>({
    graphiql: false,
    graphqlEndpoint: "/api/graphql",
    schema: keystoneContext.graphql.schema,
    context: ({ req, res }) => {
      return keystoneContext.withRequest(req, res);
    },
    multipart: false,
    // MCP OAuth scopes only narrow: read-only tokens can't mutate, no token can manage credentials.
    plugins: [useMcpScopeGuard()],
  })(req, res);
}