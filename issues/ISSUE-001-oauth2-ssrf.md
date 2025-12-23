# [BUG BOUNTY] SSRF via OAuth2 tokenUrl in HTTP OAuth2 Block

## Title
SSRF via user-controlled `tokenUrl` in OAuth2 token exchange allows internal network access

## Description
**What:** The OAuth2 token exchange performs a server-side POST to a URL derived from user input without validation.  
**Where:** 
- `workflow/packages/blocks/community/http-oauth2/src/index.ts` - Block exposes `tokenUrl` prop
- `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/oauth2-util.ts` - URL resolution
- `workflow/packages/backend/api/src/app/app-connection/app-connection-service/oauth2/services/credentials-oauth2-service.ts` - Server-side request

## Steps to Reproduce
1. Login to `app.aixblock.io`
2. Create new app connection using `HTTP (OAuth2)` piece
3. Set `tokenUrl` to: `http://127.0.0.1:8080/internal` or `http://169.254.169.254/latest/meta-data/`
4. Complete OAuth flow / trigger token exchange
5. **Result:** Backend makes outbound HTTP POST to attacker-controlled internal URL

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| Backend rejects private IPs, localhost, metadata endpoints | Backend attempts request to any URL provided |

## Impact Assessment
- **Security Impact:** Server-Side Request Forgery (SSRF)
- **Data Exposure:** Cloud metadata credentials (AWS/GCP IAM tokens), internal service responses
- **Funds Risk:** If internal billing/payment APIs are reachable
- **Privilege Escalation:** Access to internal admin APIs

## Evidence
*Code snippet showing vulnerable path:*
```typescript
// oauth2-util.ts - No validation before use
const tokenUrl = resolveProps(props.tokenUrl)
// credentials-oauth2-service.ts - Direct fetch
await fetch(tokenUrl, { method: 'POST', ... })
```

## Suggested Fix
Add URL validation helper that blocks:
- Localhost (`127.0.0.1`, `::1`, `localhost`)
- Private ranges (`10.x`, `172.16-31.x`, `192.168.x`)
- Cloud metadata (`169.254.x.x`)
- Non-HTTP protocols

## Environment
- **Endpoint:** OAuth2 app connection flow
- **Component:** `workflow/packages/backend/api/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
