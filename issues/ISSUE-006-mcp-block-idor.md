# [BUG BOUNTY] IDOR in MCP Block Operations (Add/Update/Delete)

## Title
Authorization bypass in MCP block endpoints allows modifying other projects' blocks

## Description
**What:** MCP block endpoints accept IDs in body/path and write to DB before ownership validation (preSerialization runs after handler).  
**Where:** 
- `workflow/packages/backend/api/src/app/mcp/mcp-block-controller.ts`
- `workflow/packages/backend/api/src/app/mcp/mcp-block-service.ts`

## Steps to Reproduce

### Add Block to Other Project
1. Obtain MCP ID of victim project: `mcp-bbb`
2. As attacker, send:
   ```
   POST /api/v1/mcp-blocks
   { "mcpId": "mcp-bbb", "blockName": "malicious-block", "status": "ENABLED" }
   ```
3. **Result:** Block added to victim's MCP configuration

### Update Other Project's Block
1. Obtain block ID: `block-xyz`
2. Send:
   ```
   POST /api/v1/mcp-blocks/block-xyz
   { "connectionId": "attacker-connection" }
   ```
3. **Result:** Block updated before auth check

## Expected vs Actual
| Expected | Actual |
|----------|--------|
| Ownership validated BEFORE database operations | DB written first, auth check on response only |

## Impact Assessment
- **Security Impact:** Insecure Direct Object Reference (IDOR)
- **Logic Flaw:** Can inject/modify/delete blocks in other projects
- **Privilege Escalation:** Inject malicious blocks that run in victim's context

## Evidence
*Vulnerable pattern:*
```typescript
// mcp-block-controller.ts (pre-fix)
app.post('/', async (req) => {
    await mcpBlockService.add({ mcpId, blockName })  // Write happens FIRST
    // entitiesMustBeOwnedByCurrentProject runs AFTER in preSerialization
})
```

## Suggested Fix
Check MCP ownership BEFORE calling service methods:
```typescript
const mcp = await mcpService.getOrThrow({ mcpId })
if (mcp.projectId !== req.principal.projectId) throw AuthError
```

## Environment
- **Endpoint:** `/api/v1/mcp-blocks`, `/api/v1/mcp-blocks/:id`
- **Component:** `workflow/packages/backend/api/src/app/mcp/`
- **Branch with fix:** `bugfix/security-ssrf-idor-fixes`
