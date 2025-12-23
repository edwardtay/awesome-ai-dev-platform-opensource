# [BUG BOUNTY] IDOR in MCP Token Update (Blind Write)

## Title
Authorization bypass allows updating other projects' MCP tokens via unsoped update query

## Description
**What:** The MCP update endpoint updates by `id` only, not scoped by `projectId`. Auth check runs in `preSerialization` (after DB write).  
**Where:** 
- `workflow/packages/backend/api/src/app/mcp/mcp-service.ts` - Update query
- `workflow/packages/backend/api/src/app/mcp/mcp-server-controller.ts` - Controller

## Steps to Reproduce
1. User A owns Project A with MCP ID `mcp-aaa`
2. User B owns Project B with MCP ID `mcp-bbb`
3. As User A, send:
   ```
   PATCH /api/v1/mcp/mcp-bbb
   { "token": "attacker-controlled-token" }
   ```
4. Response may be 403 (blocked by preSerialization)
5. **Result:** Check database - User B's MCP token is now "attacker-controlled-token"

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| Update fails if MCP not owned by caller | DB updated before authorization check runs |

## Impact Assessment
- **Security Impact:** Insecure Direct Object Reference (IDOR)
- **Data Exposure:** Can rotate/overwrite other projects' MCP tokens
- **Privilege Escalation:** If token is predictable, attacker gains MCP access

## Evidence
*Vulnerable code:*
```typescript
// mcp-service.ts (pre-fix)
async update({ mcpId, token }) {
    await repo().update({ id: mcpId }, { token })  // Not scoped by projectId!
}
```

## Suggested Fix
Scope update query by both `id` AND `projectId`, fail closed if 0 rows affected.

## Environment
- **Endpoint:** `/api/v1/mcp/:id`
- **Component:** `workflow/packages/backend/api/src/app/mcp/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
