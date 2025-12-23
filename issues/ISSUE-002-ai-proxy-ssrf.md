# [BUG BOUNTY] SSRF via Absolute URL Override in AI Provider Proxy

## Title
SSRF via absolute URL in path parameter bypasses baseUrl in AI provider proxy

## Description
**What:** The AI provider proxy constructs URLs using `new URL(path, baseUrl)`. If `path` is an absolute URL, it overrides `baseUrl` entirely.  
**Where:** 
- `workflow/packages/backend/api/src/app/ai/ai-provider-proxy.ts`
- Route: `/:provider/*`

## Steps to Reproduce
1. Authenticate with ENGINE principal
2. Call proxy endpoint with absolute URL as path:
   ```
   GET /api/v1/ai/openai/http://127.0.0.1:8080/admin
   ```
3. **Result:** Backend fetches `http://127.0.0.1:8080/admin` instead of configured provider URL

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| Path is validated as relative, absolute URLs rejected | Absolute URL in path overrides baseUrl completely |

## Impact Assessment
- **Security Impact:** Server-Side Request Forgery (SSRF)
- **Data Exposure:** Internal service responses returned to attacker
- **Privilege Escalation:** Access to internal APIs through authenticated proxy

## Evidence
*Vulnerable code pattern:*
```typescript
// ai-provider-proxy.ts
const url = new URL(path, baseUrl)  // path can be absolute!
const response = await fetch(url, ...)
```

## Suggested Fix
1. Normalize path to ensure relative (prepend `/` if needed)
2. Check for `://` or `//` to detect absolute URLs
3. Verify `url.origin === base.origin` after construction
4. Apply `assertSafeHttpUrl()` validation

## Environment
- **Endpoint:** `/api/v1/ai/:provider/*`
- **Component:** `workflow/packages/backend/api/src/app/ai/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
