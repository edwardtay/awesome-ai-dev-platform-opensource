# AIxBlock Bug Bounty Report (Draft)

This report is written to match the “public issue + PR” workflow described in `BugBounty.md`.

## Finding 1 — SSRF via user-controlled OAuth2 `tokenUrl` (HTTP OAuth2 community block)

**Severity:** High (SSRF can reach internal services; impact depends on egress/network access and reachable metadata services)

**Affected area:**
- Workflow backend API
- OAuth2 claim/refresh paths

**Root cause:**
OAuth2 token exchange performs a server-side `POST` to a token URL that can be derived from user-controlled “props”. The community block `HTTP (OAuth2)` exposes `tokenUrl` as a user-provided property, and the backend resolves `{tokenUrl}` and uses it directly.

**Code references (pre-fix behavior):**
- Block defines user-controlled `tokenUrl`: `workflow/packages/blocks/community/http-oauth2/src/index.ts`
- URL resolution (no safety validation): `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/oauth2-util.ts`
- Server-side request to token URL: `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/services/credentials-oauth2-service.ts`

**Impact:**
An authenticated user can coerce the backend into making HTTP(S) requests to arbitrary hosts (including internal IPs/localhost), enabling:
- Blind SSRF to internal services
- Potential access to cloud metadata endpoints (if reachable)
- Port scanning / internal service discovery (timing-based)

**Steps to reproduce (high level):**
1. Create/choose a project.
2. Create an app connection using the `HTTP (OAuth2)` piece.
3. Set `tokenUrl` to an internal target (examples: `http://127.0.0.1:...`, `http://169.254.169.254/...`, `http://10.0.0.1/...`).
4. Trigger the “claim”/exchange flow for that connection.
5. Observe the backend attempts the outbound request to the supplied `tokenUrl`.

**Expected:**
Backend rejects unsafe token URLs (localhost/private IPs, non-HTTP(S), etc.).

**Actual (pre-fix):**
Backend attempts the request.

## Finding 2 — SSRF via absolute URL override in AI provider proxy

**Severity:** High (SSRF with user-controlled target if attacker can influence the `*` path)

**Affected area:**
- `proxyController` route that forwards requests to configured AI providers

**Root cause:**
`new URL(path, baseUrl)` allows `path` to be an absolute URL, which overrides `baseUrl`. If the route parameter `*` can be set to an absolute URL, the proxy can be used to fetch arbitrary HTTP(S) targets.

**Code reference (pre-fix behavior):**
- `workflow/packages/backend/api/src/app/ai/ai-provider-proxy.ts`

**Impact:**
An attacker can coerce the backend into making HTTP(S) requests to arbitrary hosts (internal IPs/localhost), potentially:
- Accessing internal services
- Exfiltrating data via response relay (if response is returned)

**Steps to reproduce (high level):**
1. Identify the proxy route for a provider: `/:provider/*`.
2. Call it with `*` set to an absolute URL (example: `http://127.0.0.1:...`).
3. Observe the backend fetches the absolute target rather than the configured provider base URL.

## Patch / Fix

Implemented URL safety validation and hardened URL construction:

- Added `assertSafeHttpUrl` helper:
  - `workflow/packages/backend/api/src/app/helper/url-security.ts`
- Enforced validation for OAuth2 token URLs:
  - `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/oauth2-util.ts`
  - `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/services/credentials-oauth2-service.ts`
- Prevented absolute URL override + enforced origin match for the AI provider proxy:
  - `workflow/packages/backend/api/src/app/ai/ai-provider-proxy.ts`

## Finding 3 — Host header injection in SAML ACS redirect (open redirect / token leakage)

**Severity:** High (can redirect authentication response data to attacker-controlled domain if Host header is not strictly validated by upstream)

**Affected area:**
- SAML `/acs` handler redirect construction

**Root cause:**
The redirect URL is built using `${req.protocol}://${req.hostname}`. `req.hostname` ultimately comes from the `Host` header (and/or proxy headers depending on deployment). If an attacker can influence `Host`, the server will redirect the victim to an attacker-controlled domain while embedding the authentication response in the query string.

**Code reference (pre-fix behavior):**
- `workflow/packages/backend/api/src/app/ee/authentication/saml-authn/authn-sso-saml-controller.ts`

**Impact:**
- Open redirect
- Potential leakage of authentication response data (user id / tokens depending on `authnSsoSamlService(...).acs` response contents) to attacker-controlled infrastructure via query string.

**Fix:**
Build the redirect URL from the configured public URL/custom domain instead of request host headers:
- `workflow/packages/backend/api/src/app/ee/authentication/saml-authn/authn-sso-saml-controller.ts`

## Finding 4 — SSRF via Todo `resolveUrl` callback

**Severity:** High (server-side request to user-controlled URL; can target internal services)

**Affected area:**
- Todos module

**Root cause:**
`resolveUrl` can be set when creating a Todo, and later the backend performs a server-side `fetch()` to that URL when the Todo is resolved/updated.

**Code reference (pre-fix behavior):**
- `workflow/packages/backend/api/src/app/todos/todo.service.ts`

**Impact:**
An authenticated user (or any component allowed to create Todos) can coerce the backend into making HTTP requests to arbitrary targets (including internal IPs/localhost), enabling blind SSRF.

**Fix:**
Validate `resolveUrl` with the same URL safety checks used elsewhere before making the request:
- `workflow/packages/backend/api/src/app/todos/todo.service.ts`

## Finding 5 — Authorization bypass (blind IDOR) updating other projects’ MCP tokens

**Severity:** High (lets an attacker rotate/overwrite another project’s MCP token, breaking integrations and potentially taking over MCP access if the token can be set predictably)

**Affected area:**
- MCP server controller/service

**Root cause:**
The controller relies on `entitiesMustBeOwnedByCurrentProject` (a `preSerialization` hook) which runs *after* the handler. `mcpService.update` updated records by `id` only, without scoping by `projectId`. An attacker could update another project’s MCP record; the response may be blocked, but the DB update already occurred.

**Code references (pre-fix behavior):**
- Controller hook is response-only: `workflow/packages/backend/api/src/app/mcp/mcp-server-controller.ts`
- Update is not scoped by project: `workflow/packages/backend/api/src/app/mcp/mcp-service.ts`
- Response-only authz hook: `workflow/packages/backend/api/src/app/authentication/authorization.ts`

**Impact:**
- Unauthorized token rotation/overwrite for other projects (availability + integrity impact)

**Fix:**
Scope the update query by both `id` and the caller’s `projectId` and fail closed if no rows were affected:
- `workflow/packages/backend/api/src/app/mcp/mcp-service.ts`
- `workflow/packages/backend/api/src/app/mcp/mcp-server-controller.ts`

## Finding 6 — Authorization bypass (blind IDOR) modifying other projects’ MCP blocks

**Severity:** High (lets an attacker add/update/delete MCP blocks for other projects by guessing/obtaining `mcpId` or block IDs)

**Root cause:**
The MCP block endpoints accept IDs (`mcpId` in body, block `id` in path) and perform writes before any ownership validation; the only ownership protection was response-time `preSerialization`.

**Code references (pre-fix behavior):**
- `workflow/packages/backend/api/src/app/mcp/mcp-block-controller.ts`
- `workflow/packages/backend/api/src/app/mcp/mcp-block-service.ts`
- Response-only authz hook: `workflow/packages/backend/api/src/app/authentication/authorization.ts`

**Fix:**
Check that the referenced MCP record belongs to `req.principal.projectId` before performing add/update/delete:
- `workflow/packages/backend/api/src/app/mcp/mcp-block-controller.ts`

## Notes

- This is a draft report for creating a public GitHub Issue in `https://github.com/AIxBlock-2023/aixblock-ai-dev-platform-public`.
- Please test only with accounts you own / explicit permission, and avoid DoS/flooding per `BugBounty.md`.
