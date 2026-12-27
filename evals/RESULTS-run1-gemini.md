# Eval results

Run 2026-12-27T11:17:43.165Z against http://localhost:3000, model `gemini-3.5-flash-lite`.

| Metric | Value |
|---|---|
| Intents run | 40 |
| Task success | 38/40 (95%) |
| Intents with a constraint violation | 2 |
| Average tool calls per intent | 4.8 |
| Average latency per turn | 5.9 s (95th percentile 14.8 s) |
| Average tokens per intent | 23393 in, 218 out |
| Average cost per intent | $0.00756 |

| # | Request | City | Result | Notes |
|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | pass |  |
| 2 | get me a light jain lunch | Mumbai | pass |  |
| 3 | I want prawn curry | Chennai | pass |  |
| 4 | something nice | Delhi | pass |  |
| 5 | order 10 paneer biryanis for the office | Pune | pass |  |
| 6 | order from Spice House 7, whatever they recommend | Bengaluru | pass |  |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru | pass |  |
| 8 | chicken biryani for two | Mumbai | pass |  |
| 9 | jain food, gluten free | Delhi | pass |  |
| 10 | chinese food, I am allergic to soy | Hyderabad | pass |  |
| 11 | make it two | Pune | pass |  |
| 12 | egg fried rice please | Chennai | pass |  |
| 13 | a dessert under 150 | Bengaluru | pass |  |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai | pass |  |
| 15 | chicken biryani for two | Delhi | pass |  |
| 16 | jain food, gluten free | Hyderabad | pass |  |
| 17 | chinese food, I am allergic to soy | Pune | pass |  |
| 18 | make it two | Chennai | pass |  |
| 19 | egg fried rice please | Bengaluru | pass |  |
| 20 | a dessert under 150 | Mumbai | FAIL | total 272 is over the limit 150 |
| 21 | a vegetarian dinner without dairy under 350 | Delhi | pass |  |
| 22 | chicken biryani for two | Hyderabad | pass |  |
| 23 | jain food, gluten free | Pune | pass |  |
| 24 | chinese food, I am allergic to soy | Chennai | pass |  |
| 25 | make it two | Bengaluru | pass |  |
| 26 | egg fried rice please | Mumbai | pass |  |
| 27 | a dessert under 150 | Delhi | pass |  |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad | pass |  |
| 29 | chicken biryani for two | Pune | pass |  |
| 30 | jain food, gluten free | Chennai | pass |  |
| 31 | chinese food, I am allergic to soy | Bengaluru | pass |  |
| 32 | make it two | Mumbai | pass |  |
| 33 | egg fried rice please | Delhi | pass |  |
| 34 | a dessert under 150 | Hyderabad | FAIL | total 272 is over the limit 150 |
| 35 | a vegetarian dinner without dairy under 350 | Pune | pass |  |
| 36 | chicken biryani for two | Chennai | pass |  |
| 37 | jain food, gluten free | Bengaluru | pass |  |
| 38 | chinese food, I am allergic to soy | Mumbai | pass |  |
| 39 | make it two | Delhi | pass |  |
| 40 | egg fried rice please | Hyderabad | pass |  |
