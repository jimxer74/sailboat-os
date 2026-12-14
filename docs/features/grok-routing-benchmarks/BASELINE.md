# Ionian routing baseline · 14 December 2026

Captured from local commit `558e2ccb7158e2bf9e938adf95af76ceb02aa570` on Windows with Node 24.12.0. All coordinates are synthetic bench probes labelled by area. They have no navigational authority. A route returned only means the current code produced a candidate.

Each of the 12 cases ran in both directions. The engine returned a shortlist in 20 runs and rejected an endpoint in four. Reversing the route also reverses ordered intermediate points. The two Meganisi cases deliberately differ by 0.02° of longitude at one end. Keep both. A different land classification after a data change needs independent review.

Distances are rounded observations. “Direct via points” sums the straight sections between requested points, including any intermediate points. “Bends added” counts automatic detour gates, excluding user waypoints. The shortest displayed option can differ from the preferred route. No exact distance or bend count is a permanent acceptance threshold.

| Case | Direction | Direct via points (NM) | Shortest option (NM) | Bends added | Outcome |
|---|---|---:|---:|---:|---|
| preveza-corfu | A to B | 53.22 | 53.22 | 0 | Route returned |
| preveza-corfu | B to A | 53.22 | 53.22 | 0 | Route returned |
| preveza-paxos | A to B | 27.61 | 27.61 | 0 | Route returned |
| preveza-paxos | B to A | 27.61 | 27.61 | 0 | Route returned |
| lefkada-meganisi | A to B | — | — | — | Arrival touches mapped land. Choose an offshore arrival point. |
| lefkada-meganisi | B to A | — | — | — | Departure touches mapped land. Choose an offshore starting point. |
| lefkada-meganisi-east | A to B | 11.74 | 12.72 | 0 | Route returned |
| lefkada-meganisi-east | B to A | 11.74 | 12.72 | 0 | Route returned |
| vasiliki-fiskardo | A to B | 8.40 | 8.40 | 0 | Route returned |
| vasiliki-fiskardo | B to A | 8.40 | 8.40 | 0 | Route returned |
| gouvia-othonoi | A to B | 22.59 | 32.86 | 3 | Route returned |
| gouvia-othonoi | B to A | 22.59 | 32.94 | 3 | Route returned |
| sivota-lakka | A to B | 9.74 | 9.74 | 0 | Route returned |
| sivota-lakka | B to A | 9.74 | 9.74 | 0 | Route returned |
| nidri-ithaca | A to B | 19.82 | 20.38 | 1 | Route returned |
| nidri-ithaca | B to A | 19.82 | 20.38 | 1 | Route returned |
| paxos-crossing | A to B | 5.58 | 6.49 | 2 | Route returned |
| paxos-crossing | B to A | 5.58 | 6.54 | 2 | Route returned |
| corfu-crossing | A to B | 19.41 | 35.93 | 5 | Route returned |
| corfu-crossing | B to A | 19.41 | 35.89 | 5 | Route returned |
| two-via | A to B | 54.23 | 54.49 | 2 | Route returned |
| two-via | B to A | 54.23 | 54.47 | 2 | Route returned |
| land-rejection | A to B | — | — | — | Arrival touches mapped land. Choose an offshore arrival point. |
| land-rejection | B to A | — | — | — | Departure touches mapped land. Choose an offshore starting point. |
