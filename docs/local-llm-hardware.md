# Local LLM hardware for Sailboat OS

Date: 2026-12-10. Status: research only. Nothing has been bought.

## Principle

Run the LLM on a separate small computer. The Pi 4 runs only Signal K, the alarm engine, and the app, so the LLM can crash, overheat, or be powered off without affecting safety. Onboard alarms never depend on an LLM, the cloud, or Starlink.

## Options

Power and prices are approximate as of December 2026 and are not verified against suppliers.

| Option | Power | Approx. price | Models | Notes |
| --- | --- | --- | --- | --- |
| Raspberry Pi 5 16 GB | ~5–8 W | lowest | 1–3B (Llama 3.2 3B, Qwen 2.5 3B, Phi), a few tokens/s | Fine for short watch summaries, slow for chat |
| Nvidia Jetson Orin Nano Super 8 GB | ~7–25 W, 12 V | ~EUR 250–300 | 3–4B fast, 7–8B usable | Recommended for the boat: best quality per watt, runs from the house bank |
| Mac mini M4 16 GB | ~4 W idle, 30–65 W load | ~EUR 700 | 7–8B smooth, 14B possible | Most capable; needs 230 V through an inverter, less suited to a damp boat |

Raspberry Pi also has newer AI add-on boards aimed at running small LLMs on a Pi 5. Treat them as unproven until they are benchmarked.

## Role split

A local 3–8B model is for offline questions over boat data, checklists, and loaded manuals (retrieval-augmented generation). Weather routing and heavier reasoning use cloud LLMs over Starlink when the boat is online, with the local model as the offline fallback.

## How to evaluate before buying

Install Ollama on the development PC and test `llama3.2:3b` and `qwen2.5:7b` against the fake boat feed. That picks the smallest model that is still acceptable, and the hardware choice follows from that size.
