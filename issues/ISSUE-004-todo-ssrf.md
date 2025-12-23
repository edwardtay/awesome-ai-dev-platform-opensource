# [BUG BOUNTY] SSRF via Todo resolveUrl Callback

## Title
SSRF via unvalidated `resolveUrl` in Todo resolution allows internal network access

## Description
**What:** When creating a Todo, `resolveUrl` can be set to any URL. On resolution, the backend fetches this URL server-side without validation.  
**Where:** 
- `workflow/packages/backend/api/src/app/todos/todo.service.ts`
- Function: `sendResolveRequest()`

## Steps to Reproduce
1. Create a Todo via API with malicious resolveUrl:
   ```json
   {
     "title": "Test Todo",
     "resolveUrl": "http://127.0.0.1:8080/internal-admin",
     "statusOptions": [{"name": "Done", "continueFlow": true}]
   }
   ```
2. Update the Todo status to "Done"
3. **Result:** Backend makes POST request to `http://127.0.0.1:8080/internal-admin`

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| resolveUrl validated before fetch | Any URL accepted and fetched server-side |

## Impact Assessment
- **Security Impact:** Server-Side Request Forgery (SSRF)
- **Data Exposure:** Blind SSRF (response not returned, but request made)
- **Logic Flaw:** Can trigger internal webhooks/APIs

## Evidence
*Vulnerable code:*
```typescript
// todo.service.ts (pre-fix)
async function sendResolveRequest(resolveUrl: string, status: StatusOption) {
    await fetch(resolveUrl, { method: 'POST' })  // No validation!
}
```

## Suggested Fix
Add `assertSafeHttpUrl()` validation before the fetch call.

## Environment
- **Endpoint:** Todo update/resolve API
- **Component:** `workflow/packages/backend/api/src/app/todos/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
