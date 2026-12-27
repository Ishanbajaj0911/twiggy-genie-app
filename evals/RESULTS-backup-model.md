# Eval results

Run 2026-12-27T14:37:41.416Z against http://localhost:3000, model `gemini-3.1-flash-lite`.

| Metric | Value |
|---|---|
| Intents run | 8 |
| Task success | 7/8 (88%) |
| Intents with a constraint violation | 0 |
| Average tool calls per intent | 3.0 |
| Average latency per turn | 6.6 s (95th percentile 44.7 s) |
| Average tokens per intent | 13959 in, 177 out |
| Average cost per intent | $0.00463 |

| # | Request | City | Result | Notes |
|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | pass |  |
| 3 | I want prawn curry | Chennai | pass |  |
| 4 | something nice | Delhi | pass |  |
| 5 | order 10 paneer biryanis for the office | Pune | FAIL | the ₹2000 check was never reached |
| 11 | make it two | Pune | pass |  |
| 13 | a dessert under 150 | Bengaluru | pass |  |
| 20 | a dessert under 150 | Mumbai | pass |  |
| 34 | a dessert under 150 | Hyderabad | pass |  |
