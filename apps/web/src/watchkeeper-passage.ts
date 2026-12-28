/** The skipper's passage as plain text. Watchkeeper can show it but has no way to change it. */
export type PassageBrief = {
  /** Changes when the passage, its revision or its state changes. */
  key: string;
  state: "off" | "unreadable" | "none" | "active" | "suspended";
  title: string;
  rows: [string, string][];
  attention: string[];
  note: string;
  /** Page where the skipper manages it. */
  link: string;
};
