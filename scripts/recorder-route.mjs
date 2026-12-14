/** History and recorder routes go to the recorder process, everything else under /api to the alarm engine. */
export function isRecorderApi(pathname) {
  return pathname === "/api/history" || pathname.startsWith("/api/history/") || pathname === "/api/recorder" || pathname.startsWith("/api/recorder/");
}
