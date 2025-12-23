# [BUG BOUNTY] Host Header Injection in SAML ACS Redirect

## Title
Host header injection in SAML ACS allows open redirect and token leakage

## Description
**What:** The SAML ACS redirect URL is built using `req.hostname` from the Host header, allowing attacker control.  
**Where:** 
- `workflow/packages/backend/api/src/app/ee/authentication/saml-authn/authn-sso-saml-controller.ts`
- Endpoint: `/acs` (POST)

## Steps to Reproduce
1. Configure SAML SSO for a platform
2. Initiate SAML login flow
3. Intercept the SAML ACS callback request
4. Modify Host header: `Host: evil.attacker.com`
5. Forward request
6. **Result:** Redirect to `https://evil.attacker.com/authenticate?response=...`

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| Redirect uses configured domain from database/env | Redirect uses untrusted Host header from request |

## Impact Assessment
- **Security Impact:** Open Redirect, Token Leakage
- **Data Exposure:** Auth response (user ID, tokens) leaked via query string to attacker
- **Privilege Escalation:** Session hijack if tokens are embedded in redirect

## Evidence
*Vulnerable code pattern:*
```typescript
// authn-sso-saml-controller.ts (pre-fix)
const url = new URL(`${req.protocol}://${req.hostname}/authenticate`)
// req.hostname comes from Host header!
```

## Suggested Fix
Use `domainHelper.getPublicUrl()` which reads from:
- System configuration (public URL setting)
- Platform's custom domain from database
- NOT from request headers

## Environment
- **Endpoint:** `/api/v1/authn/saml/acs`
- **Component:** `workflow/packages/backend/api/src/app/ee/authentication/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
