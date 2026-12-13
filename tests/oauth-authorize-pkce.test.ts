import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  openAuthorizationRequest,
  pkceTokenFields,
  sealAuthorizationRequest,
} from "../app/api/oauth/authorize/security";

const SECRET = "x".repeat(40);
const base = {
  clientId: "of_test",
  redirectUri: "https://openship.example/callback",
  scopes: ["read_products"],
  state: "s1",
  ownerId: "user_1",
  expiresAt: Date.now() + 60_000,
};

test("confidential client without PKCE: no null challenge reaches OAuthToken (was a 500)", () => {
  const ticket = sealAuthorizationRequest({ ...base, codeChallenge: null, codeChallengeMethod: null }, SECRET);
  const fields = pkceTokenFields(openAuthorizationRequest(ticket, { secret: SECRET }));
  assert.deepEqual(fields, {});
  assert.ok(!("codeChallenge" in fields) && !("codeChallengeMethod" in fields));
});

test("PKCE S256 challenge is stored with its method", () => {
  const ticket = sealAuthorizationRequest({ ...base, codeChallenge: "abc", codeChallengeMethod: "S256" }, SECRET);
  assert.deepEqual(pkceTokenFields(openAuthorizationRequest(ticket, { secret: SECRET })), {
    codeChallenge: "abc",
    codeChallengeMethod: "S256",
  });
});

test("challenge without method is stored as plain (RFC 7636 default), never dropped", () => {
  assert.deepEqual(pkceTokenFields({ codeChallenge: "abc", codeChallengeMethod: null }), {
    codeChallenge: "abc",
    codeChallengeMethod: "plain",
  });
});

test("authorize POST uses pkceTokenFields; GET + token route keep PKCE validation", () => {
  const root = process.cwd();
  const authorize = fs.readFileSync(path.join(root, "app/api/oauth/authorize/route.ts"), "utf8");
  assert.match(authorize, /\.\.\.pkceTokenFields\(authorizationRequest\)/);
  assert.doesNotMatch(authorize, /codeChallenge: authorizationRequest\.codeChallenge/);
  assert.match(authorize, /requestedChallengeMethod !== "plain" &&\s*requestedChallengeMethod !== "S256"/);
  assert.match(authorize, /requestedChallengeMethod && !codeChallenge/);
  const token = fs.readFileSync(path.join(root, "app/api/oauth/token/route.ts"), "utf8");
  assert.match(token, /if \(authCode\.codeChallenge\) \{\s*if \(!codeVerifier\)/);
  assert.match(token, /computedChallenge !== authCode\.codeChallenge/);
  assert.match(token, /!clientId \|\| !clientSecret/); // this flow stays confidential-only
});
