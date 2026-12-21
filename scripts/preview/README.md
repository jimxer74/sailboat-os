# SailboatOS Voyage Preview

Windows 10/11 with Microsoft Edge and Node.js 22+ installed in Program Files. Keep the existing SailboatOS service untouched.

1. Extract the entire approved Voyage-Preview ZIP to a new folder named for its revision. Double-click **Launch Preview.cmd**. Keep the small console open.
2. Check the amber experimental banner and compare its revision with the approved build. This local planner has no instruments, operational alarms or chart packs. The local coastline is limited to the Ionian example area. Never use for navigation.
3. Choose **Load Ionian example**, set a future UTC departure within the forecast, then Next. Choose weather, currents, ensemble and your normal limits. Leave the download box clear for offline use. Timing-only planning needs no provider.
4. Only with separate permission for real data and confirmed quota, select the download box and calculate once. This sends 21 public positions to Open-Meteo. The maximum observed cost with all layers is 231 units. One attempt per dedicated profile, including failures. No paid credentials. Do not retry by clearing storage. Check source, retrieval time, layer availability and warnings. Try switching routes if available. A rejected route is a valid result. No gust forecasts.
5. Close the Preview window and console. Relaunch the same folder and example with unchanged layers and the box clear. Matching saved weather is eligible for six hours. Old or unmatched data must stay unavailable.

## Update or roll back

Close the Preview window and console. Extract the new approved ZIP alongside the previous folder. Launch the desired folder and check its banner. To roll back, close both windows and launch the earlier approved folder. A busy port stops launch. Never stop another service to free it. Keep the same dedicated Edge profile under %LOCALAPPDATA%\SailboatOS-Preview-49. It holds Preview data only. No installation, admin privileges, service or firewall changes.

## Reproduce

From a clean checkout with Node 22+, run npm ci, npm run typecheck, npx tsc -p apps/web/preview and node scripts/preview/build.mjs. The package is under apps/web/dist/Voyage-Preview-<revision>. Use a dedicated checkout because the standard web build cleans dist. Check the exact CI run and manifest before distributing. No release to onboard equipment.
