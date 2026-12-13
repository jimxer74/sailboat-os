const port = process.env.ALARM_PORT ?? "8787";
const url = `http://127.0.0.1:${port}/api/sensors`;

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const report = await response.json();
  const mode = report.simulated ? "SIMULATED" : "Simulation flag off";
  const link = report.signalkConnected ? "connected" : "disconnected";
  console.log(`${report.boatId} | ${mode} | Signal K ${link} | ${new Date(report.generatedAt).toISOString()}`);
  console.table(report.sensors.map(sensor => ({
    input: sensor.alias,
    source: sensor.source ?? "--",
    origin: sensor.origin ?? "--",
    value: sensor.valueStatus,
    freshness: sensor.freshness,
    ageMs: sensor.ageMs ?? "--",
    timestamp: sensor.timestampStatus,
    differenceMs: sensor.clockDifferenceMs ?? "--",
  })));
  console.log("Difference = local receipt time minus Signal K timestamp. Negative means the source was ahead.");
} catch (error) {
  console.error(`Cannot read ${url} (${error.message}). Check the alarm service and ALARM_PORT.`);
  process.exitCode = 1;
}
