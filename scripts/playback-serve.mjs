import { startPlaybackFeed } from "./playback-feed.mjs";

const port = Number(process.env.PLAYBACK_PORT ?? 10112);
const logPath = process.env.PLAYBACK_LOG;
if (!logPath) {
  console.error("PLAYBACK_LOG is not set.");
  process.exit(1);
}
const feed = await startPlaybackFeed({
  logPath,
  port,
  speed: process.env.PLAYBACK_SPEED,
});
console.log(`Playback feed listening on ${feed.port}`);
const stop = () => {
  feed.close().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
