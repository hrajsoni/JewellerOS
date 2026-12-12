# JewelBill AI-Assisted Exploratory Testing Playbook (`Phase H`)

## Separation Policy
- **Exploratory findings are hypotheses, NOT deterministic test passes.**
- Every reproducible defect discovered during AI exploratory sessions must be converted into a deterministic Playwright spec under `qa/workflows/`, `qa/security/`, or `qa/database/`.
- Never alter production data; run exploratory sessions strictly against `QA_BASE_URL` using `qa_merchant_a` (`owner.a@jewelbill.qa`) or `sales.a@jewelbill.qa`.

## Playwright MCP Setup for Coding Agents
Add or invoke the Playwright MCP server pointed strictly at your isolated staging/local URL (`http://127.0.0.1:3005`):
```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest", "--isolated"]
    }
  }
}
```

## Exploratory Agent Checklist
1. Sign in as `owner.a@jewelbill.qa` or `sales.a@jewelbill.qa` using `.env.qa` credentials.
2. Traverse every visible sidebar route without relying on URL guesses.
3. Inject unusual boundary inputs into UI forms (zero weight, oversized decimals, duplicate phone/SKU, long CJK/Hindi strings, rapid double-click).
4. Record DOM hierarchy issues, missing feedback states, and console/network errors separately from deterministic CI results.
